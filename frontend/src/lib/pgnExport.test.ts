import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { exportBookToPgn } from './pgnExport';
import type { BookRow } from './book';
import { fenKeyFromFull } from './chessUtils';

describe('exportBookToPgn', () => {
  it('exports escaped tags and appends prob comment when missing', () => {
    const c = new Chess();
    const startFenKey = fenKeyFromFull(c.fen());

    const book: BookRow = {
      id: 1,
      name: 'My "Quoted" Book',
      createdAt: Date.now(),
      positions: {
        [startFenKey]: [
          {
            uci: 'e2e4',
            san: 'e4',
            weight: 0.6,
            comment: 'Idea principal',
          },
        ],
      },
    };

    const pgn = exportBookToPgn(book);

    expect(pgn).toContain('[Event "My \\"Quoted\\" Book"]');
    expect(pgn).toContain('[StudyName "My \\"Quoted\\" Book"]');
    expect(pgn).toContain('1. e4 {Idea principal prob=60%}');
    expect(pgn.trim().endsWith('*')).toBe(true);
  });

  it('does not duplicate prob comment if already present', () => {
    const c = new Chess();
    const startFenKey = fenKeyFromFull(c.fen());

    const book: BookRow = {
      id: 2,
      name: 'Prob Included',
      createdAt: Date.now(),
      positions: {
        [startFenKey]: [
          {
            uci: 'd2d4',
            san: 'd4',
            weight: 0.5,
            comment: 'plan prob=55%',
          },
        ],
      },
    };

    const pgn = exportBookToPgn(book);
    const occurrences = (pgn.match(/prob=/g) || []).length;

    expect(occurrences).toBe(1);
    expect(pgn).toContain('1. d4 {plan prob=55%}');
  });
});
