export interface MoveOption {
  uci: string; // e.g., e2e4, e7e8q
  san: string; // e.g., e4, Nf3, O-O
  weight: number; // 0..1 normalized
  comment?: string; // optional: comments associated with this move from PGN
  nags?: number[]; // optional: NAG codes (e.g., [1] for '!', [3] for '!!', etc.)
}

export type BookPositions = Record<string, MoveOption[]>; // key = FEN (first 4 fields)

export interface BookRow {
  id?: number;
  name: string;
  positions: BookPositions;
  createdAt: number; // epoch ms
}
