import { describe, expect, it } from 'vitest';
import { mergeWeightsFromApi } from './lichessExplorer';
import type { MoveOption } from './book';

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
