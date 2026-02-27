import { useEffect, useState } from 'react';
import { EngineEval, getStockfishEval } from '../lib/stockfishClient';

export function useEngineEval(fen: string): {
  engineEval: EngineEval | null;
  evalTooltip: string;
} {
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);
  const [evalTooltip, setEvalTooltip] = useState<string>('No Response from Stockfish');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ev = await getStockfishEval(fen).catch(() => null);
      if (cancelled) return;

      if (!ev) {
        setEngineEval(null);
        setEvalTooltip('No Response from Stockfish');
        return;
      }

      setEngineEval(ev);
      if (ev.type === 'cp') {
        setEvalTooltip(ev.depth != null ? `cp ${ev.value} (depth ${ev.depth})` : `cp ${ev.value}`);
        return;
      }

      setEvalTooltip(ev.depth != null ? `mate ${ev.value} (depth ${ev.depth})` : `mate ${ev.value}`);
    })();

    return () => {
      cancelled = true;
    };
  }, [fen]);

  return { engineEval, evalTooltip };
}
