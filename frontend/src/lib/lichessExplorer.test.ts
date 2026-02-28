import { afterEach, describe, expect, it, vi } from 'vitest';
import { getExplorerMovesByFen, mergeWeightsFromApi } from './lichessExplorer';
import type { MoveOption } from './book';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('mergeWeightsFromApi', () => {
  it('reweights current book moves using API totals over full API move set', () => {
    const current: MoveOption[] = [
      { uci: 'e2e4', san: 'e4', weight: 0.5 },
      { uci: 'd2d4', san: 'd4', weight: 0.5 },
    ];

    const api = [
      { uci: 'e2e4', san: 'e4', white: 10, draws: 0, black: 0 },
      { uci: 'd2d4', san: 'd4', white: 20, draws: 0, black: 10 },
      { uci: 'g1f3', san: 'Nf3', white: 60, draws: 0, black: 0 },
    ];

    const merged = mergeWeightsFromApi(current, api, true);

    const e4 = merged.find((m) => m.uci === 'e2e4');
    const d4 = merged.find((m) => m.uci === 'd2d4');

    expect(e4?.weight).toBeCloseTo(0.1, 6);
    expect(d4?.weight).toBeCloseTo(0.3, 6);
    expect(merged[0].uci).toBe('d2d4');
  });

  it('keeps current moves unchanged when api has no positive totals', () => {
    const current: MoveOption[] = [
      { uci: 'e2e4', san: 'e4', weight: 0.7 },
      { uci: 'd2d4', san: 'd4', weight: 0.3 },
    ];

    const api = [{ uci: 'e2e4', san: 'e4', white: 0, draws: 0, black: 0 }];

    const merged = mergeWeightsFromApi(current, api, false);

    expect(merged).toEqual(current);
  });

  it('preserves unmatched book move weights only when preserveUnknown is true (regression)', () => {
    const current: MoveOption[] = [
      { uci: 'e2e4', san: 'e4', weight: 0.5 },
      { uci: 'g1f3', san: 'Nf3', weight: 0.3 },
      { uci: 'c2c4', san: 'c4', weight: 0.2 },
    ];

    const api = [
      { uci: 'e2e4', san: 'e4', white: 80, draws: 10, black: 10 },
    ];

    const preserved = mergeWeightsFromApi(current, api, true);
    const dropped = mergeWeightsFromApi(current, api, false);

    expect(preserved.find((m) => m.uci === 'e2e4')?.weight).toBeCloseTo(1, 6);
    expect(preserved.find((m) => m.uci === 'g1f3')?.weight).toBeCloseTo(0.3, 6);
    expect(preserved.find((m) => m.uci === 'c2c4')?.weight).toBeCloseTo(0.2, 6);

    expect(dropped.find((m) => m.uci === 'e2e4')?.weight).toBeCloseTo(1, 6);
    expect(dropped.find((m) => m.uci === 'g1f3')?.weight).toBe(0);
    expect(dropped.find((m) => m.uci === 'c2c4')?.weight).toBe(0);
  });
});

describe('getExplorerMovesByFen retries', () => {
  it('retries transient 429 and returns data when a later attempt succeeds', async () => {
    const payload = {
      moves: [{ uci: 'e2e4', san: 'e4', white: 10, draws: 2, black: 8 }],
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => payload });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await getExplorerMovesByFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', {
      retryCount: 2,
      retryBaseDelayMs: 0,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.moves).toHaveLength(1);
    expect(result.moves[0].uci).toBe('e2e4');
    expect(result.moves[0].p).toBeCloseTo(1, 6);
  });

  it('returns no moves after exhausting retries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 503 });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await getExplorerMovesByFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', {
      retryCount: 2,
      retryBaseDelayMs: 0,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.moves).toHaveLength(0);
  });
});
