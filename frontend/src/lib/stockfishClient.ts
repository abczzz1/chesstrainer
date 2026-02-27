export type EngineEval =
  | { type: 'cp'; value: number; depth?: number }
  | { type: 'mate'; value: number; depth?: number };

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object';
}

function parseEngineEval(json: unknown): EngineEval | null {
  if (!isRecord(json)) return null;

  const pick = (obj: unknown, depthFromParent?: number): EngineEval | null => {
    if (!isRecord(obj)) return null;

    const depth = typeof obj.depth === 'number' ? obj.depth : depthFromParent;
    if (typeof obj.cp === 'number') return { type: 'cp', value: obj.cp, depth };
    if (typeof obj.mate === 'number') return { type: 'mate', value: obj.mate, depth };
    if (typeof obj.value === 'number' && (obj.type === 'cp' || obj.type === 'mate')) {
      return { type: obj.type, value: obj.value, depth };
    }
    return null;
  };

  // Try common shapes
  let ev: EngineEval | null = null;
  const rootDepth = typeof json.depth === 'number' ? json.depth : undefined;
  if ('eval' in json) ev = pick(json.eval, rootDepth);
  if (!ev && 'score' in json) ev = pick(json.score, rootDepth);
  if (!ev) ev = pick(json);
  return ev;
}

export async function getStockfishEval(
  fen: string,
  opts: { timeoutMs?: number; urlBase?: string } = {}
): Promise<EngineEval | null> {
  const env = import.meta.env;
  const base = (opts.urlBase
    || env.VITE_STOCKFISH_URL
    || (env.DEV ? '/engine' : 'http://localhost:9000')) as string;
  const url = `${String(base).replace(/\/$/, '')}/eval?fen=${encodeURIComponent(fen)}`;
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timeoutMs = opts.timeoutMs ?? 6000;
  const timer: ReturnType<typeof setTimeout> | undefined = ac ? setTimeout(() => ac.abort(), timeoutMs) : undefined;
  try {
    const res = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' }, signal: ac?.signal });
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    const ev = parseEngineEval(json);
    return ev;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
