export type EngineEval =
  | { type: 'cp'; value: number; depth?: number }
  | { type: 'mate'; value: number; depth?: number };

function parseEngineEval(json: any): EngineEval | null {
  if (!json || typeof json !== 'object') return null;
  const pick = (obj: any, depthFromParent?: number): EngineEval | null => {
    if (!obj || typeof obj !== 'object') return null;
    if (typeof obj.cp === 'number') return { type: 'cp', value: obj.cp, depth: obj.depth ?? depthFromParent };
    if (typeof obj.mate === 'number') return { type: 'mate', value: obj.mate, depth: obj.depth ?? depthFromParent };
    if (typeof obj.value === 'number' && (obj.type === 'cp' || obj.type === 'mate')) return { type: obj.type, value: obj.value, depth: obj.depth ?? depthFromParent } as EngineEval;
    return null;
  };
  // Try common shapes
  let ev: EngineEval | null = null;
  if ('eval' in json) ev = pick(json.eval, json.depth);
  if (!ev && 'score' in json) ev = pick(json.score, json.depth);
  if (!ev) ev = pick(json);
  return ev;
}

export async function getStockfishEval(
  fen: string,
  opts: { timeoutMs?: number; urlBase?: string } = {}
): Promise<EngineEval | null> {
  const envAny: any = (import.meta as any)?.env ?? {};
  const base = (opts.urlBase
    || envAny.VITE_STOCKFISH_URL
    || (envAny.DEV ? '/engine' : 'http://localhost:9000')) as string;
  const url = `${String(base).replace(/\/$/, '')}/eval?fen=${encodeURIComponent(fen)}`;
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timeoutMs = opts.timeoutMs ?? 6000;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : undefined as any;
  try {
    const res = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' }, signal: ac?.signal });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const ev = parseEngineEval(json);
    return ev;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
