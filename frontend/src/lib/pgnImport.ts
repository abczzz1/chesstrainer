import { Chess, Move } from 'chess.js';
import { BookRow, BookPositions, MoveOption } from './book';
import { fenKeyFromFull } from './chessUtils';

// Tokenizer for PGN with comments { .. } and variations ( ... )

type Tok =
  | { t: 'SAN'; x: string }
  | { t: 'MOVE_NUM'; x: string }
  | { t: 'LPAREN' }
  | { t: 'RPAREN' }
  | { t: 'COMMENT'; x: string }
  | { t: 'RESULT'; x: string }
  | { t: 'NAG'; x: string }; // e.g., $1

function stripTags(pgn: string): string {
  return pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, '').trim();
}

function tokenize(pgn: string): Tok[] {
  const s = stripTags(pgn);
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') {
      const j = s.indexOf('}', i + 1);
      const txt = j === -1 ? s.slice(i + 1) : s.slice(i + 1, j);
      out.push({ t: 'COMMENT', x: txt });
      i = j === -1 ? s.length : j + 1;
      continue;
    }
    if (c === '(') { out.push({ t: 'LPAREN' }); i++; continue; }
    if (c === ')') { out.push({ t: 'RPAREN' }); i++; continue; }
    // read token until whitespace or brace/paren
    let j = i;
    while (j < s.length && !/\s|[{}()]/.test(s[j])) j++;
    const tok = s.slice(i, j);
    i = j;
    if (!tok) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) { out.push({ t: 'RESULT', x: tok }); continue; }
    if (/^\d+\.(\.{1,3})?$/.test(tok)) { out.push({ t: 'MOVE_NUM', x: tok }); continue; }
    if (/^\$\d+$/.test(tok)) { out.push({ t: 'NAG', x: tok }); continue; }
    // Otherwise treat as SAN (or LAN like e2e4)
    out.push({ t: 'SAN', x: tok });
  }
  return out;
}

function parseProb(text?: string): number | undefined {
  if (!text) return undefined;
  const m = /prob\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*%?/i.exec(text);
  if (!m) return undefined;
  const v = parseFloat(m[1]);
  if (isNaN(v)) return undefined;
  if (/\%/.test(text)) return Math.min(1, Math.max(0, v / 100));
  // if not percent: treat <=1 as fraction, >1 as percent
  return v <= 1 ? Math.min(1, Math.max(0, v)) : Math.min(1, Math.max(0, v / 100));
}

interface RawMoveOption extends Omit<MoveOption, 'weight'> { rawWeight?: number }

function addOption(positions: BookPositions & Record<string, RawMoveOption[]>, fenKey: string, mv: Move, comment?: string) {
  const uci = `${mv.from}${mv.to}${(mv as any).promotion ?? ''}`;
  const san = mv.san;
  const w = parseProb(comment);
  if (!positions[fenKey]) positions[fenKey] = [] as any;
  const arr = positions[fenKey] as RawMoveOption[];
  const existing = arr.find(o => o.uci === uci);
  if (existing) {
    // merge weight if provided
    if (w !== undefined) existing.rawWeight = w;
    if (comment) existing.comment = comment;
    return;
  }
  arr.push({ uci, san, rawWeight: w, comment } as any);
}

function normalize(positions: Record<string, RawMoveOption[]>): BookPositions {
  const out: BookPositions = {};
  for (const [fen, arr] of Object.entries(positions)) {
    if (!arr.length) continue;
    const specified = arr.filter(a => a.rawWeight !== undefined);
    const sumSpec = specified.reduce((s, a) => s + (a.rawWeight || 0), 0);
    const unspecified = arr.filter(a => a.rawWeight === undefined);
    let result: MoveOption[] = [];
    if (sumSpec > 0) {
      const remaining = Math.max(0, 1 - sumSpec);
      const eq = unspecified.length ? remaining / unspecified.length : 0;
      const all = arr.map(a => ({
        uci: a.uci,
        san: a.san,
        weight: a.rawWeight !== undefined ? a.rawWeight! : eq,
        comment: a.comment,
      }));
      // if overweight, renormalize all to sum=1
      const total = all.reduce((s, a) => s + a.weight, 0) || 1;
      result = all.map(a => ({ ...a, weight: a.weight / total }));
    } else {
      const eq = 1 / arr.length;
      result = arr.map(a => ({ uci: a.uci, san: a.san, weight: eq, comment: a.comment }));
    }
    // sort by weight desc for stability
    result.sort((a, b) => b.weight - a.weight);
    out[fen] = result;
  }
  return out;
}

export function parsePgnToBook(pgn: string, name: string): Omit<BookRow, 'id'> {
  const tokens = tokenize(pgn);
  const positions: Record<string, RawMoveOption[]> = {};

  const idx = { i: 0 };

  function parseSequence(chess: Chess, baseFenBeforeMove?: string) {
    let pendingComment: string | undefined = undefined;
    while (idx.i < tokens.length) {
      const tok = tokens[idx.i];
      if (tok.t === 'MOVE_NUM' || tok.t === 'NAG') { idx.i++; continue; }
      if (tok.t === 'COMMENT') { pendingComment = (pendingComment ? pendingComment + ' ' : '') + tok.x; idx.i++; continue; }
      if (tok.t === 'RESULT') { idx.i++; return; }
      if (tok.t === 'RPAREN') { idx.i++; return; }
      if (tok.t === 'LPAREN') {
        // Variation starting from CURRENT position
        idx.i++; // consume '('
        const clone = new Chess(chess.fen());
        parseSequence(clone);
        continue;
      }
      if (tok.t === 'SAN') {
        const fenBeforeFull = chess.fen();
        const fenKey = fenKeyFromFull(fenBeforeFull);
        // Apply SAN (allow sloppy to accept LAN like e2e4)
        const mv = (chess as any).move(tok.x, { sloppy: true }) as Move | null;
        idx.i++;
        if (!mv) { continue; }
        // Attach comments directly after move
        let moveComment = pendingComment; pendingComment = undefined;
        while (idx.i < tokens.length && tokens[idx.i].t === 'COMMENT') {
          moveComment = (moveComment ? moveComment + ' ' : '') + (tokens[idx.i] as any).x;
          idx.i++;
        }
        addOption(positions as any, fenKey, mv, moveComment);
        // Variations immediately after this move are alternatives to the SAME previous position
        while (idx.i < tokens.length && tokens[idx.i].t === 'LPAREN') {
          idx.i++; // consume '('
          const altStart = new Chess(fenBeforeFull);
          parseSequence(altStart);
        }
        continue;
      }
      // safety
      idx.i++;
    }
  }

  // Start from initial position
  parseSequence(new Chess());

  const normalized = normalize(positions);
  return {
    name: name || 'Libro sin nombre',
    positions: normalized,
    createdAt: Date.now(),
  };
}
