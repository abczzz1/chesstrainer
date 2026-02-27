import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { parsePgnToBook } from './pgnImport';
import { fenKeyFromFull } from './chessUtils';

describe('parsePgnToBook', () => {
  it('parses probabilities from comments and variations from the same starting position', () => {
    const pgn = `
[Event "Test"]
1. e4 {prob=70%} (1. d4 {prob=30%}) 1... c5 *
`.trim();

    const book = parsePgnToBook(pgn, 'My Book');
    const startFenKey = fenKeyFromFull(new Chess().fen());
    const options = book.positions[startFenKey];

    expect(options).toBeDefined();
    expect(options).toHaveLength(2);

    const e4 = options.find((m) => m.uci === 'e2e4');
    const d4 = options.find((m) => m.uci === 'd2d4');

    expect(e4).toBeDefined();
    expect(d4).toBeDefined();
    expect(e4!.weight).toBeCloseTo(0.7, 6);
    expect(d4!.weight).toBeCloseTo(0.3, 6);
    expect(options[0].uci).toBe('e2e4');
  });

  it('captures SAN punctuation and NAG tokens', () => {
    const pgn = '1. e4! e5?! 2. Nf3 $1 *';
    const book = parsePgnToBook(pgn, 'NAG Book');

    const c = new Chess();
    const startFenKey = fenKeyFromFull(c.fen());
    const whiteFirst = book.positions[startFenKey].find((m) => m.uci === 'e2e4');
    expect(whiteFirst?.nags).toContain(1);

    c.move('e4');
    const afterE4 = fenKeyFromFull(c.fen());
    const blackReply = book.positions[afterE4].find((m) => m.uci === 'e7e5');
    expect(blackReply?.nags).toContain(6);

    c.move('e5');
    const afterE4E5 = fenKeyFromFull(c.fen());
    const whiteSecond = book.positions[afterE4E5].find((m) => m.uci === 'g1f3');
    expect(whiteSecond?.nags).toContain(1);
  });
});
