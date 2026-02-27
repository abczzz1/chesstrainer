import { useCallback, useEffect, useRef, useState } from 'react';
import { getExplorerMovesByFen, LichessEnrichOptions } from '../lib/lichessExplorer';
import { fenKeyFromFull } from '../lib/chessUtils';

type MassMove = { uci: string; p: number; san: string };

export type MassPanel = {
  fenKey: string;
  items: { san: string; uci: string; pct: number }[];
  rInfo?: string;
  sourceInfo?: string;
  fromSan?: string;
};

export function useMassMode() {
  const [massMode, setMassMode] = useState<boolean>(false);
  const [massOpts, setMassOpts] = useState<LichessEnrichOptions>({
    dataset: 'lichess',
    speeds: ['rapid', 'classical'],
  });

  const massCacheRef = useRef<Record<string, { ts: number; moves: MassMove[] }>>({});
  const [massPanel, setMassPanel] = useState<MassPanel | null>(null);
  const [massEnded, setMassEnded] = useState<boolean>(false);
  const [massError, setMassError] = useState<string | null>(null);
  const [massRetrying, setMassRetrying] = useState<boolean>(false);
  const massLoadStartRef = useRef<number | null>(null);

  const [trainerMassRef, setTrainerMassRef] = useState<null | {
    fenKey: string;
    items: { san: string; uci: string; p?: number; pct: number }[];
    sourceInfo?: string;
  }>(null);
  const [trainerRollInfo, setTrainerRollInfo] = useState<string | null>(null);

  useEffect(() => {
    massCacheRef.current = {};
    setMassError(null);
  }, [massOpts.dataset, (massOpts.speeds || []).join(','), (massOpts.ratings || []).join(',')]);

  useEffect(() => {
    if (!massMode) {
      setMassPanel(null);
      setMassEnded(false);
      setMassError(null);
    }
  }, [massMode]);

  const getMassSourceInfo = useCallback(() => {
    const dbLabel = massOpts.dataset === 'master' ? 'Masters' : 'Lichess';
    const speedsLabel =
      massOpts.dataset === 'lichess'
        ? ` | speeds: ${massOpts.speeds && massOpts.speeds.length ? massOpts.speeds.join(',') : 'todas'}`
        : '';
    const ratingsLabel =
      massOpts.dataset === 'lichess'
        ? ` | Elo: ${massOpts.ratings && massOpts.ratings.length ? massOpts.ratings.join(',') : 'todos'}`
        : '';

    return `Explorer ${dbLabel}${speedsLabel}${ratingsLabel}`;
  }, [massOpts.dataset, (massOpts.speeds || []).join(','), (massOpts.ratings || []).join(',')]);

  const getMassDistribution = useCallback(
    async (fenFull: string): Promise<{ moves: MassMove[]; error: boolean }> => {
      const key = fenKeyFromFull(fenFull);
      const cached = massCacheRef.current[key];
      const ttlMs = 5 * 60 * 1000;

      if (cached && cached.moves && cached.moves.length && Date.now() - cached.ts < ttlMs) {
        return { moves: cached.moves, error: false };
      }

      const withTimeout = async <T,>(p: Promise<T>, ms: number): Promise<T | undefined> =>
        await new Promise<T | undefined>((resolve) => {
          let done = false;
          const t = setTimeout(() => {
            if (!done) resolve(undefined);
          }, ms);

          p.then((v) => {
            if (!done) {
              done = true;
              clearTimeout(t);
              resolve(v);
            }
          }).catch(() => {
            if (!done) {
              done = true;
              clearTimeout(t);
              resolve(undefined);
            }
          });
        });

      const res = await withTimeout(getExplorerMovesByFen(fenFull, massOpts), 6000);
      const hasApiError = !res;
      const moves = res && Array.isArray((res as { moves?: unknown }).moves)
        ? ((res as { moves: MassMove[] }).moves || [])
        : [];

      if (!moves.length) {
        if (cached && cached.moves && cached.moves.length) {
          return { moves: cached.moves, error: false };
        }

        if (hasApiError) return { moves: [], error: true };
        return { moves: [], error: false };
      }

      const mapped = moves.map((m) => ({ uci: m.uci, p: m.p, san: m.san }));
      massCacheRef.current[key] = { ts: Date.now(), moves: mapped };
      return { moves: mapped, error: false };
    },
    [massOpts]
  );

  return {
    massMode,
    setMassMode,
    massOpts,
    setMassOpts,
    massPanel,
    setMassPanel,
    massEnded,
    setMassEnded,
    massError,
    setMassError,
    massRetrying,
    setMassRetrying,
    massLoadStartRef,
    trainerMassRef,
    setTrainerMassRef,
    trainerRollInfo,
    setTrainerRollInfo,
    getMassDistribution,
    getMassSourceInfo,
  };
}
