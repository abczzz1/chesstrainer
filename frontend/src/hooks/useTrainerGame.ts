import { useRef, useState } from 'react';
import { Chess, Move } from 'chess.js';
import { parseUci } from '../lib/chessUtils';
import { playMoveSound } from '../lib/sound';

export type SideMove = {
  san: string;
  pct?: number;
  comment?: string;
  fenKey?: string;
  uci?: string;
};

export type LogLine = {
  moveNumber: number;
  white?: SideMove;
  black?: SideMove;
};

export function useTrainerGame() {
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [status, setStatus] = useState<string>('Elige color y empieza.');
  const [started, setStarted] = useState<boolean>(false);
  const chessRef = useRef(new Chess());
  const [invalidSquare, setInvalidSquare] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<LogLine[]>([]);
  const [failCount, setFailCount] = useState<number>(0);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);

  const fullmoveFromFen = (fen: string): number => {
    const parts = fen.split(' ');
    const n = parseInt(parts[5] || '1', 10);
    return Number.isNaN(n) ? 1 : n;
  };

  const applyMoveUci = (uci: string): Move | null => {
    const m = parseUci(uci);
    if (!m) return null;

    try {
      const mv = chessRef.current.move(m);
      if (mv) {
        try {
          playMoveSound();
        } catch {
          // no-op
        }
      }
      return mv;
    } catch {
      return null;
    }
  };

  const isUsersTurnNow = (): boolean => {
    const t = chessRef.current.turn();
    return (t === 'w' && orientation === 'white') || (t === 'b' && orientation === 'black');
  };

  const getHistoryVerbose = (): Move[] => {
    try {
      return chessRef.current.history({ verbose: true });
    } catch {
      return [];
    }
  };

  const undoLastMove = (): Move | null => {
    try {
      return chessRef.current.undo();
    } catch {
      return null;
    }
  };

  const updateLog = (
    color: 'w' | 'b',
    san: string,
    moveNumber: number,
    pct?: number,
    comment?: string,
    meta?: { fenKey?: string; uci?: string }
  ) => {
    setLogLines((prev) => {
      const next = [...prev];
      const idx = next.findIndex((l) => l.moveNumber === moveNumber);

      if (idx === -1) {
        const line: LogLine = { moveNumber };
        if (color === 'w') line.white = { san, pct, comment, fenKey: meta?.fenKey, uci: meta?.uci };
        else line.black = { san, pct, comment, fenKey: meta?.fenKey, uci: meta?.uci };
        next.push(line);
      } else {
        const line = { ...next[idx] };
        if (color === 'w') line.white = { san, pct, comment, fenKey: meta?.fenKey, uci: meta?.uci };
        else line.black = { san, pct, comment, fenKey: meta?.fenKey, uci: meta?.uci };
        next[idx] = line;
      }

      return next;
    });
  };

  const removeLastFromLog = (color: 'w' | 'b') => {
    setLogLines((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i--) {
        const line = { ...next[i] } as LogLine;

        if (color === 'w' && line.white) {
          delete line.white;
          if (!line.black) next.splice(i, 1);
          else next[i] = line;
          break;
        }

        if (color === 'b' && line.black) {
          delete line.black;
          if (!line.white) next.splice(i, 1);
          else next[i] = line;
          break;
        }
      }
      return next;
    });
  };

  return {
    chessRef,
    orientation,
    setOrientation,
    status,
    setStatus,
    started,
    setStarted,
    invalidSquare,
    setInvalidSquare,
    logLines,
    setLogLines,
    failCount,
    setFailCount,
    isUndoing,
    setIsUndoing,
    fullmoveFromFen,
    applyMoveUci,
    isUsersTurnNow,
    getHistoryVerbose,
    undoLastMove,
    updateLog,
    removeLastFromLog,
  };
}
