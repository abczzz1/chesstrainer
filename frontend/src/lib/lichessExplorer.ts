import { BookPositions, BookRow, MoveOption } from './book';
import { parsePgnToBook } from './pgnImport';

export type ImportProgressEvent =
  | { type: 'start'; total: number }
  | { type: 'fetch'; fenKey: string; url: string; index: number; total: number }
  | { type: 'api_ok'; fenKey: string; index: number; total: number; apiMoves: number }
  | { type: 'api_detail'; fenKey: string; index: number; total: number; moves: { uci: string; san: string; total: number; white: number; draws: number; black: number; pWhite: number; pDraws: number; pBlack: number }[] }
  | { type: 'api_skip'; fenKey: string; index: number; total: number; reason: 'api_error' | 'no_api_moves' | 'no_current_moves' | 'no_match' }
  | { type: 'merged'; fenKey: string; index: number; total: number; matched: number; unknown: number }
  | { type: 'summary'; total: number; enriched: number; unchanged: number; errors: number };

export type LichessEnrichOptions = {
  dataset?: 'lichess' | 'master';
  speeds?: ('bullet' | 'blitz' | 'rapid' | 'classical')[]; // sólo para 'lichess'
  ratings?: number[]; // sólo para 'lichess'
  concurrency?: number; // número de peticiones en paralelo
  preserveUnknown?: boolean; // mantener peso original de jugadas no devueltas por la API
  onProgress?: (e: ImportProgressEvent) => void; // eventos de progreso/debug
};

type ExplorerMove = {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
};

type ExplorerResponse = {
  moves: ExplorerMove[];
};

function ensureFullFen(fenKey: string): string {
  const parts = fenKey.trim().split(/\s+/);
  if (parts.length <= 4) return fenKey + ' 0 1';
  return fenKey;
}

function buildExplorerUrl(fenKey: string, opts: LichessEnrichOptions): string {
  const dataset = opts.dataset ?? 'lichess';
  const base = dataset === 'master'
    ? 'https://explorer.lichess.ovh/master'
    : 'https://explorer.lichess.ovh/lichess';
  const fen = ensureFullFen(fenKey);
  const params = new URLSearchParams();
  params.set('fen', fen);
  params.set('variant', 'standard');
  params.set('topGames', '0');
  if (dataset === 'lichess') {
    const speeds = (opts.speeds && opts.speeds.length) ? opts.speeds : ['rapid', 'classical'];
    params.set('speeds', speeds.join(','));
    if (opts.ratings && opts.ratings.length) params.set('ratings', opts.ratings.join(','));
  }
  return `${base}?${params.toString()}`;
}

async function fetchExplorerMoves(fenKey: string, opts: LichessEnrichOptions): Promise<{ moves: ExplorerMove[] | null, url: string }> {
  const url = buildExplorerUrl(fenKey, opts);
  try {
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) return { moves: null, url };
    const data = (await res.json()) as ExplorerResponse;
    if (!data || !Array.isArray(data.moves)) return { moves: null, url };
    return { moves: data.moves, url };
  } catch {
    return { moves: null, url };
  }
}

function renormalize(arr: MoveOption[]): MoveOption[] {
  const total = arr.reduce((s, a) => s + (a.weight || 0), 0) || 1;
  return arr.map(a => ({ ...a, weight: (a.weight || 0) / total }));
}

// Mezcla con porcentajes REALES sobre el total de jugadas devueltas por la API.
// Sólo se asigna peso API a jugadas definidas en el libro (match por UCI).
// Si preserveUnknown=true, jugadas del libro sin match conservan su peso original.
// Si preserveUnknown=false, jugadas sin match pasan a weight 0.
// No se renormaliza para conservar escala real respecto al total de API.
export function mergeWeightsFromApi(current: MoveOption[], api: ExplorerMove[], preserveUnknown: boolean): MoveOption[] {
  const countsByUci = new Map<string, number>();
  let totalAll = 0;
  for (const m of api) {
    const c = (m.white || 0) + (m.draws || 0) + (m.black || 0);
    if (c > 0) {
      countsByUci.set(m.uci, c);
      totalAll += c;
    }
  }
  if (totalAll <= 0) return current;

  const out: MoveOption[] = current.map(m => {
    const c = countsByUci.get(m.uci) || 0;
    const w = c > 0 ? c / totalAll : (preserveUnknown ? (m.weight || 0) : 0);
    return { ...m, weight: w };
  });
  out.sort((a, b) => b.weight - a.weight);
  return out;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length) as any;
  let index = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const i = index++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function enrichPositionsWithLichess(
  positions: BookPositions,
  opts: LichessEnrichOptions = {}
): Promise<BookPositions> {
  const preserveUnknown = opts.preserveUnknown ?? true;
  const concurrency = opts.concurrency ?? 4;
  const keys = Object.keys(positions);
  const newPositions: BookPositions = { ...positions };
  const onProgress = opts.onProgress;
  let enriched = 0, unchanged = 0, errors = 0;

  onProgress?.({ type: 'start', total: keys.length });

  await mapWithConcurrency(keys, concurrency, async (fenKey, i) => {
    const { moves, url } = await fetchExplorerMoves(fenKey, opts);
    onProgress?.({ type: 'fetch', fenKey, url, index: i, total: keys.length });
    if (!moves) { errors++; onProgress?.({ type: 'api_skip', fenKey, index: i, total: keys.length, reason: 'api_error' }); return; }
    const current = newPositions[fenKey];
    if (!current || !current.length) { unchanged++; onProgress?.({ type: 'api_skip', fenKey, index: i, total: keys.length, reason: 'no_current_moves' }); return; }
    onProgress?.({ type: 'api_ok', fenKey, index: i, total: keys.length, apiMoves: moves.length });
    // detalle de porcentajes por jugada devuelta por la API
    const detailed = moves.map(m => {
      const total = (m.white || 0) + (m.draws || 0) + (m.black || 0);
      const pWhite = total ? (m.white || 0) / total : 0;
      const pDraws = total ? (m.draws || 0) / total : 0;
      const pBlack = total ? (m.black || 0) / total : 0;
      return { uci: m.uci, san: m.san, total, white: m.white || 0, draws: m.draws || 0, black: m.black || 0, pWhite, pDraws, pBlack };
    });
    onProgress?.({ type: 'api_detail', fenKey, index: i, total: keys.length, moves: detailed });
    if (!moves.length) { unchanged++; onProgress?.({ type: 'api_skip', fenKey, index: i, total: keys.length, reason: 'no_api_moves' }); return; }
    const before = current;
    const merged = mergeWeightsFromApi(current, moves, preserveUnknown);
    // detectar si hubo match (alguna jugada actual tenía conteos)
    const countsByUci = new Map<string, number>();
    for (const m of moves) {
      const c = (m.white || 0) + (m.draws || 0) + (m.black || 0);
      if (c > 0) countsByUci.set(m.uci, c);
    }
    const matched = before.filter(m => countsByUci.has(m.uci)).length;
    const unknown = before.length - matched;
    if (matched === 0) { unchanged++; onProgress?.({ type: 'api_skip', fenKey, index: i, total: keys.length, reason: 'no_match' }); return; }
    newPositions[fenKey] = merged;
    enriched++;
    onProgress?.({ type: 'merged', fenKey, index: i, total: keys.length, matched, unknown });
  });

  onProgress?.({ type: 'summary', total: keys.length, enriched, unchanged, errors });
  return newPositions;
}

export async function parsePgnToBookWithLichess(
  pgn: string,
  name: string,
  opts: LichessEnrichOptions = {}
): Promise<Omit<BookRow, 'id'>> {
  const book = parsePgnToBook(pgn, name);
  const enriched = await enrichPositionsWithLichess(book.positions, opts);
  return { ...book, positions: enriched };
}

// Obtener distribución de jugadas para una sola posición (FEN) desde el Explorer,
// normalizada a probabilidades p en [0,1] sobre el total devuelto por la API.
export async function getExplorerMovesByFen(
  fen: string,
  opts: LichessEnrichOptions = {}
): Promise<{
  url: string;
  moves: { uci: string; san: string; total: number; white: number; draws: number; black: number; p: number }[];
}> {
  const { moves, url } = await fetchExplorerMoves(fen, opts);
  if (!moves) return { url, moves: [] };
  let totalAll = 0;
  const enriched = moves.map(m => {
    const total = (m.white || 0) + (m.draws || 0) + (m.black || 0);
    totalAll += total;
    return {
      uci: m.uci,
      san: m.san,
      total,
      white: m.white || 0,
      draws: m.draws || 0,
      black: m.black || 0,
      p: 0,
    };
  });
  if (totalAll > 0) {
    for (const it of enriched) {
      it.p = it.total / totalAll;
    }
  }
  enriched.sort((a, b) => b.p - a.p);
  return { url, moves: enriched };
}
