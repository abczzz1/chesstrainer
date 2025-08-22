import { Chess } from 'chess.js';
import { BookRow, MoveOption } from './book';
import { fenKeyFromFull, parseUci } from './chessUtils';

function pad(n: number): string { return String(n).padStart(2, '0'); }

function pgnDate(d: Date): string {
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function moveNumberPrefix(chess: Chess): string {
  const fen = chess.fen();
  const parts = fen.split(' ');
  const fullmove = parseInt(parts[5] || '1', 10) || 1;
  const turn = parts[1] as 'w' | 'b';
  return turn === 'w' ? `${fullmove}.` : `${fullmove}...`;
}

function hasProbText(c?: string): boolean {
  return !!c && /prob\s*=/.test(c);
}

function escapeTagValue(s: string): string {
  // PGN tag pair values are enclosed in double quotes; any embedded backslashes or quotes must be escaped
  return s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

export function exportBookToPgn(book: BookRow, options?: { maxDepthPlies?: number }): string {
  const maxDepth = options?.maxDepthPlies ?? 80;
  const tags: string[] = [
    `[Event "${escapeTagValue(book.name)}"]`,
    `[Site "https://lichess.org"]`,
    `[Date "${pgnDate(new Date())}"]`,
    `[Round "-"]`,
    `[White "ChessTrainer"]`,
    `[Black "ChessTrainer"]`,
    `[Result "*"]`,
    `[StudyName "${escapeTagValue(book.name)}"]`,
    `[Opening "${escapeTagValue(book.name)}"]`,
  ];

  const chess = new Chess();

  function emitFromPosition(c: Chess, depth: number, visited: Set<string>): string {
    if (depth >= maxDepth) return '';
    const fenKey = fenKeyFromFull(c.fen());
    if (visited.has(fenKey)) return '';
    visited.add(fenKey);
    const opts = book.positions[fenKey];
    if (!opts || opts.length === 0) return '';
    const sorted = [...opts].sort((a, b) => b.weight - a.weight);

    // Emit main move inline
    const main = sorted[0];
    let out = emitMoveAndContinue(c, main, depth, new Set(visited));

    // Emit others as variations from current position
    for (let i = 1; i < sorted.length; i++) {
      const alt = sorted[i];
      const clone = new Chess(c.fen());
      const varStr = emitMoveAndContinue(clone, alt, depth, new Set(visited));
      if (varStr.trim()) {
        out += ` (${varStr.trim()})`;
      }
    }
    return out;
  }

  function emitMoveAndContinue(c: Chess, opt: MoveOption, depth: number, visited: Set<string>): string {
    const prefix = moveNumberPrefix(c);
    const u = parseUci(opt.uci);
    if (!u) return '';
    const mv = c.move(u as any);
    if (!mv) return '';
    let s = `${prefix} ${mv.san}`;
    const pct = Math.round((opt.weight ?? 0) * 100);
    const rawComment = opt.comment?.trim();
    let comment = rawComment ?? '';
    if (!hasProbText(comment)) comment = (comment ? comment + ' ' : '') + `prob=${pct}%`;
    if (comment) s += ` {${comment}}`;
    const cont = emitFromPosition(c, depth + 1, visited);
    if (cont) s += ' ' + cont;
    return s;
  }

  const body = emitFromPosition(chess, 0, new Set<string>()).trim();
  const resultToken = '*';
  const pgn = `${tags.join('\n')}\n\n${body} ${resultToken}`.trim() + '\n';
  return pgn;
}
