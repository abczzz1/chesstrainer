import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import type { Arrow, Square } from 'react-chessboard/dist/chessboard/types';
import { Chess } from 'chess.js';
import { fenKeyFromFull, parseUci } from '../lib/chessUtils';
import { BookRow, MoveOption, BookPositions } from '../lib/book';
import { updateBook } from '../lib/db';
import { getStockfishEval, EngineEval } from '../lib/stockfishClient';

export function ChessTrainerBoard({ book }: { book: BookRow }) {
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [status, setStatus] = useState<string>('Elige color y empieza.');
  const [started, setStarted] = useState<boolean>(false);
  const chessRef = useRef(new Chess());
  const [, force] = useState(0);
  const [invalidSquare, setInvalidSquare] = useState<string | null>(null);
  type SideMove = { san: string; pct?: number; comment?: string; fenKey?: string; uci?: string };
  type LogLine = { moveNumber: number; white?: SideMove; black?: SideMove };
  const [logLines, setLogLines] = useState<LogLine[]>([]);
  const [failCount, setFailCount] = useState<number>(0);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
  const leftRef = useRef<HTMLDivElement | null>(null);
  const [boardWidth, setBoardWidth] = useState<number>(480);
  const [showArrows, setShowArrows] = useState<boolean>(false);
  // Mapa de movimientos rechazados por FEN clave (posición antes de mover negras)
  const rejectedRef = useRef<Record<string, Set<string>>>({});
  // Evaluación de Stockfish para el FEN actual
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);
  const [evalDisplay, setEvalDisplay] = useState<React.ReactNode>('N/R');
  const [evalTooltip, setEvalTooltip] = useState<string>('No Response from Stockfish');

  const positions = book.positions;

  // Oculta códigos especiales como [%csl ...] y [%cal ...] de los comentarios del PGN
  const sanitizeComment = (s?: string): string => {
    if (!s) return '';
    // Eliminar bloques [ %xxx ... ] repetidos
    let out = s.replace(/\[%[\s\S]*?\]/g, '');
    // Eliminar bloques { ... } que sean símbolos auxiliares
    out = out.replace(/\{[^}]*\}/g, '');
    // Colapsar espacios
    out = out.replace(/\s+/g, ' ').trim();
    return out;
  };

  // Extrae flechas (cal) y casillas coloreadas (csl) de un comentario
  type ParsedArrow = { from: string; to: string; colorKey: 'G' | 'Y' | 'R' | 'B' };
  type ParsedSquare = { sq: string; colorKey: 'G' | 'Y' | 'R' | 'B' };
  const parseCalCsl = (s?: string): { arrows: ParsedArrow[]; squares: ParsedSquare[] } => {
    const result: { arrows: ParsedArrow[]; squares: ParsedSquare[] } = { arrows: [], squares: [] };
    if (!s) return result;
    try {
      // [%cal ...] => flechas
      const calRegex = /\[%cal\s+([^\]]+)\]/gi;
      const cslRegex = /\[%csl\s+([^\]]+)\]/gi;
      let m: RegExpExecArray | null;
      while ((m = calRegex.exec(s)) != null) {
        const list = (m[1] || '').split(/[\s,;]+/).filter(Boolean);
        for (const tokRaw of list) {
          const tok = tokRaw.trim();
          if (tok.length < 5) continue;
          const colorKey = (tok[0].toUpperCase() as 'G' | 'Y' | 'R' | 'B');
          const from = tok.slice(1, 3).toLowerCase();
          const to = tok.slice(3, 5).toLowerCase();
          if (/^[a-h][1-8]$/.test(from) && /^[a-h][1-8]$/.test(to) && ['G','Y','R','B'].includes(colorKey)) {
            result.arrows.push({ from, to, colorKey });
          }
        }
      }
      // [%csl ...] => casillas coloreadas
      while ((m = cslRegex.exec(s)) != null) {
        const list = (m[1] || '').split(/[\s,;]+/).filter(Boolean);
        for (const tokRaw of list) {
          const tok = tokRaw.trim();
          if (tok.length < 3) continue;
          const colorKey = (tok[0].toUpperCase() as 'G' | 'Y' | 'R' | 'B');
          const sq = tok.slice(1, 3).toLowerCase();
          if (/^[a-h][1-8]$/.test(sq) && ['G','Y','R','B'].includes(colorKey)) {
            result.squares.push({ sq, colorKey });
          }
        }
      }
    } catch {
      // Ignorar parseos problemáticos
    }
    return result;
  };

  const fullmoveFromFen = (fen: string): number => {
    const parts = fen.split(' ');
    const n = parseInt(parts[5] || '1', 10);
    return isNaN(n) ? 1 : n;
  };

  const undoBlackReplayVariant = () => {
    if (!started || isUndoing) return;
    const hist = chessRef.current.history({ verbose: true } as any) as any[];
    if (!hist || hist.length === 0) {
      setStatus('No hay jugada del ordenador para deshacer.');
      return;
    }
    const last = hist[hist.length - 1];
    const engineColor: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
    if (last.color !== engineColor) {
      setStatus('No hay jugada del ordenador para deshacer.');
      return;
    }
    setIsUndoing(true);
    const undone = chessRef.current.undo() as any;
    if (!undone) { setIsUndoing(false); return; }
    removeLastFromLog(engineColor);
    setStatus('Deshaciendo jugada del ordenador...');
    force(x => x + 1);
    const prevUci = `${undone.from}${undone.to}${undone.promotion || ''}`;
    const fenAfterUndo = chessRef.current.fen();
    const fenKey = fenKeyFromFull(fenAfterUndo);
    // Registrar esta jugada como rechazada para esta posición
    addRejectedForFen(fenKey, prevUci);
    setTimeout(() => {
      const fenNow = chessRef.current.fen();
      const optsRaw = inBookOptions(fenNow) || [];
      // Excluir todas las que ya han sido desechadas en esta posición
      const opts = filterRejectedForFen(fenKey, optsRaw);
      let choice: MoveOption | undefined;
      if (opts.length === 0) {
        choice = undefined;
      } else if (opts.length === 1) {
        choice = opts[0];
      } else {
        choice = pickWeightedBySum(opts);
      }
      if (!choice) {
        // Si no hay opciones de libro, rehacer la misma si es posible
        const reapplied = applyMoveUci(prevUci);
        if (reapplied) {
          const moveNum = fullmoveFromFen(fenNow);
          const prevOpt = (optsRaw || []).find(o => o.uci === prevUci);
          updateLog(engineColor, toSpanishSAN(reapplied.san), moveNum, undefined, prevOpt?.comment, { fenKey: fenKeyFromFull(fenNow), uci: prevUci });
        }
        setIsUndoing(false);
        setStatus('No quedan variantes nuevas en esta posición.');
        force(x => x + 1);
        return;
      }
      const mv = applyMoveUci(choice.uci);
      if (mv) {
        const moveNum = fullmoveFromFen(fenNow);
        const pct = (optsRaw.length > 1) ? choice.weight * 100 : undefined;
        updateLog(engineColor, toSpanishSAN(mv.san), moveNum, pct, choice.comment, { fenKey: fenKeyFromFull(fenNow), uci: choice.uci });
      }
      setIsUndoing(false);
      setStatus('Listo.');
      force(x => x + 1);
    }, 500);
  };

  const undoPair = () => {
    if (!started || isUndoing) return;
    const histLen = (chessRef.current.history({ verbose: true } as any) || []).length;
    if (histLen === 0) return;
    setIsUndoing(true);
    // Paso 1: deshacer última jugada (visible)
    const m1 = chessRef.current.undo() as any;
    if (m1) {
      removeLastFromLog(m1.color as 'w' | 'b');
      setStatus('Deshaciendo (1/2)...');
      force(x => x + 1);
    }
    // Paso 2: deshacer la anterior tras 500ms
    setTimeout(() => {
      const m2 = chessRef.current.undo() as any;
      if (m2) {
        removeLastFromLog(m2.color as 'w' | 'b');
      }
      setStatus('Deshecho.');
      setIsUndoing(false);
      force(x => x + 1);
    }, 500);
  };

  const toSpanishSAN = (san: string): string => {
    // Mantener enroques tal cual
    if (san.startsWith('O-O')) return san;
    const map: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' };
    // Reemplazar letra inicial de pieza
    let out = san.replace(/^[KQRBN]/, (m) => map[m] || m);
    // Reemplazar pieza en promoción
    out = out.replace(/=([KQRBN])/, (_m, p1) => '=' + (map[p1] || p1));
    return out;
  };

  const updateLog = (color: 'w' | 'b', san: string, moveNumber: number, pct?: number, comment?: string, meta?: { fenKey?: string; uci?: string }) => {
    setLogLines(prev => {
      const next = [...prev];
      const idx = next.findIndex(l => l.moveNumber === moveNumber);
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
    setLogLines(prev => {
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

  useEffect(() => {
    const measure = () => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
      // Ocupa ~35% del ancho de la ventana, con límites razonables
      const target = Math.floor(Math.max(320, Math.min(560, vw * 0.35)));
      setBoardWidth(target);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Derivar los últimos comentarios por color y ordenarlos (más reciente primero)
  const commentsPanelItems = useMemo(() => {
    let order = 0;
    let lastW: { text: string; order: number; moveNumber: number; san: string; fenKey?: string; uci?: string } | null = null;
    let lastB: { text: string; order: number; moveNumber: number; san: string; fenKey?: string; uci?: string } | null = null;
    for (const line of logLines) {
      if (line.white?.comment && line.white.comment.trim()) {
        lastW = { text: sanitizeComment(line.white.comment), order: order++, moveNumber: line.moveNumber, san: line.white.san, fenKey: line.white.fenKey, uci: line.white.uci };
      } else if (line.white) {
        // sin comentario: no cambia el último de blancas
        order++; // conservar orden relativo (blancas antes que negras en la misma jugada)
      }
      if (line.black?.comment && line.black.comment.trim()) {
        lastB = { text: sanitizeComment(line.black.comment), order: order++, moveNumber: line.moveNumber, san: line.black.san, fenKey: line.black.fenKey, uci: line.black.uci };
      } else if (line.black) {
        order++;
      }
    }
    const items: { label: string; text: string; order: number; moveNumber: number; san: string; fenKey?: string; uci?: string }[] = [];
    if (lastW) items.push({ label: 'BLANCAS', text: lastW.text, order: lastW.order, moveNumber: lastW.moveNumber, san: lastW.san, fenKey: lastW.fenKey, uci: lastW.uci });
    if (lastB) items.push({ label: 'NEGRAS', text: lastB.text, order: lastB.order, moveNumber: lastB.moveNumber, san: lastB.san, fenKey: lastB.fenKey, uci: lastB.uci });
    items.sort((a, b) => b.order - a.order);
    return items;
  }, [logLines]);

  // Persistir cambios en posiciones y forzar re-render
  const persistPositions = async (newPos: BookPositions) => {
    try {
      book.positions = newPos; // mutación controlada del prop para re-uso local
      if (book.id != null) await updateBook(book);
      setStatus('Guardado.');
      force(x => x + 1);
    } catch (e) {
      console.error(e);
      setStatus('Error guardando libro.');
    }
  };

  const editComment = async (item: { fenKey?: string; uci?: string; text?: string }) => {
    if (!item.fenKey || !item.uci) { setStatus('No se puede editar el comentario (falta referencia).'); return; }
    const current = item.text ?? '';
    const next = window.prompt('Editar comentario', current);
    if (next == null) return; // cancelado
    const opts = book.positions[item.fenKey] || [];
    const newOpts: MoveOption[] = opts.map(o => o.uci === item.uci ? { ...o, comment: next } : o);
    const newPos: BookPositions = { ...book.positions, [item.fenKey]: newOpts };
    await persistPositions(newPos);
    // Actualiza comentarios en el log que apunten a la misma jugada
    setLogLines(prev => prev.map(line => {
      const out = { ...line } as LogLine;
      const w = out.white;
      if (w && w.fenKey === item.fenKey && w.uci === item.uci) {
        out.white = { ...w, comment: next };
      }
      const b = out.black;
      if (b && b.fenKey === item.fenKey && b.uci === item.uci) {
        out.black = { ...b, comment: next };
      }
      return out;
    }));
  };

  // Editar porcentaje de una variante desde el panel de Variantes
  const editVariantPct = async (fenKey: string, uci: string) => {
    const opts = book.positions[fenKey] || [];
    const target = opts.find(o => o.uci === uci);
    const curr = target?.weight ?? 0;
    const input = window.prompt('Nuevo porcentaje (0-100)', String(Math.round(curr * 100)));
    if (input == null) return; // cancelado
    let newPct = Number(input);
    if (!isFinite(newPct)) { setStatus('Valor inválido.'); return; }
    newPct = Math.max(0, Math.min(100, Math.round(newPct)));
    const newWeight = newPct / 100;
    const sumOthers = opts.reduce((s, o) => s + (o.uci === uci ? 0 : o.weight), 0);
    if (sumOthers + newWeight > 1 + 1e-9) {
      setStatus('La suma de variantes no puede superar 100%.');
      return;
    }
    const newOpts: MoveOption[] = opts.map(o => o.uci === uci ? { ...o, weight: newWeight } : o);
    const newPos: BookPositions = { ...book.positions, [fenKey]: newOpts };
    await persistPositions(newPos);
    // Actualizar porcentajes en el log para cualquier línea que apunte a la misma jugada
    setLogLines(prev => prev.map(line => {
      const out = { ...line } as LogLine;
      if (out.white && out.white.fenKey === fenKey && out.white.uci === uci) {
        out.white = { ...out.white, pct: newPct };
      }
      if (out.black && out.black.fenKey === fenKey && out.black.uci === uci) {
        out.black = { ...out.black, pct: newPct };
      }
      return out;
    }));
    setStatus('Porcentaje actualizado.');
  };

  const editPct = async (side: 'w' | 'b', line: LogLine) => {
    const mv = side === 'w' ? line.white : line.black;
    if (!mv?.fenKey || !mv.uci) { setStatus('No se puede editar el porcentaje (falta referencia).'); return; }
    const opts = book.positions[mv.fenKey] || [];
    const curr = opts.find(o => o.uci === mv.uci)?.weight ?? (mv.pct != null ? mv.pct / 100 : 0);
    const input = window.prompt('Nuevo porcentaje (0-100)', String(Math.round(curr * 100)));
    if (input == null) return; // cancelado
    let newPct = Number(input);
    if (!isFinite(newPct)) { setStatus('Valor inválido.'); return; }
    newPct = Math.max(0, Math.min(100, Math.round(newPct)));
    const newWeight = newPct / 100;
    const sumOthers = opts.reduce((s, o) => s + (o.uci === mv.uci ? 0 : o.weight), 0);
    if (sumOthers + newWeight > 1 + 1e-9) {
      setStatus('La suma de variantes no puede superar 100%.');
      return;
    }
    const newOpts: MoveOption[] = opts.map(o => o.uci === mv.uci ? { ...o, weight: newWeight } : o);
    const newPos: BookPositions = { ...book.positions, [mv.fenKey]: newOpts };
    await persistPositions(newPos);
    // Actualizar el porcentaje mostrado en el log para esa línea y lado
    setLogLines(prev => prev.map(l => {
      if (l.moveNumber !== line.moveNumber) return l;
      const out = { ...l } as LogLine;
      if (side === 'w' && out.white) out.white = { ...out.white, pct: newPct };
      if (side === 'b' && out.black) out.black = { ...out.black, pct: newPct };
      return out;
    }));
    setStatus('Porcentaje actualizado.');
  };

  const reset = (color: 'white' | 'black') => {
    chessRef.current = new Chess();
    setOrientation(color);
    setStatus('');
    setStarted(true);
    setLogLines([]);
    setFailCount(0);
    rejectedRef.current = {};
    force(x => x + 1);
    if (color === 'black') {
      // Si el usuario juega con negras, la máquina (blancas) mueve primero
      setTimeout(() => computerMove(), 100);
    }
  };

  const inBookOptions = (fenFull: string): MoveOption[] | undefined => {
    const key = fenKeyFromFull(fenFull);
    return positions[key];
  };

  const pickWeighted = (opts: MoveOption[]): MoveOption => {
    const r = Math.random();
    let acc = 0;
    for (const o of opts) {
      acc += o.weight;
      if (r <= acc) return o;
    }
    return opts[opts.length - 1];
  };

  const pickWeightedBySum = (opts: MoveOption[]): MoveOption => {
    const sum = opts.reduce((s, o) => s + o.weight, 0);
    const r = Math.random() * (sum || 1);
    let acc = 0;
    for (const o of opts) {
      acc += o.weight;
      if (r <= acc) return o;
    }
    return opts[opts.length - 1];
  };

  const addRejectedForFen = (fenKey: string, uci: string) => {
    const curr = rejectedRef.current[fenKey] ?? new Set<string>();
    curr.add(uci);
    rejectedRef.current[fenKey] = curr;
  };

  const filterRejectedForFen = (fenKey: string, opts: MoveOption[]): MoveOption[] => {
    const set = rejectedRef.current[fenKey];
    if (!set || set.size === 0) return opts;
    return opts.filter(o => !set.has(o.uci));
  };

  const applyMoveUci = (uci: string): any | null => {
    const m = parseUci(uci);
    if (!m) return null;
    try {
      return chessRef.current.move(m);
    } catch {
      return null;
    }
  };

  const isUsersTurnNow = (): boolean => {
    const t = chessRef.current.turn(); // 'w' | 'b'
    return (t === 'w' && orientation === 'white') || (t === 'b' && orientation === 'black');
  };

  const computerMove = () => {
    const fenBefore = chessRef.current.fen();
    const opts = inBookOptions(fenBefore);
    if (!opts || opts.length === 0) {
      setStatus('La máquina está fuera de libro. Reinicia o elige otro libro.');
      return;
    }
    const choice = pickWeightedBySum(opts);
    const mv = applyMoveUci(choice.uci);
    if (!mv) {
      setStatus('Error aplicando jugada de libro.');
      return;
    }
    setStatus(`Jugada del libro: ${toSpanishSAN(choice.san)}`);
    const moveNum = fullmoveFromFen(fenBefore);
    const pct = (opts.length > 1) ? choice.weight * 100 : undefined;
    updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, pct, choice.comment, { fenKey: fenKeyFromFull(fenBefore), uci: choice.uci });
    force(x => x + 1);
  };

  const helpMove = () => {
    if (!started) return;
    if (!isUsersTurnNow()) {
      setStatus('Ayuda: espera tu turno.');
      return;
    }
    const fen = chessRef.current.fen();
    const opts = inBookOptions(fen);
    if (!opts || opts.length === 0) {
      setStatus('Ayuda no disponible: fuera de libro.');
      return;
    }
    // Elegir la jugada más probable (determinista)
    const best = opts.reduce((a, b) => (b.weight > a.weight ? b : a), opts[0]);
    const mv = applyMoveUci(best.uci);
    if (!mv) {
      setStatus('No se pudo aplicar la ayuda.');
      return;
    }
    setFailCount(c => c + 1);
    setStatus(`Ayuda: ${toSpanishSAN(best.san)}`);
    force(x => x + 1);
    setTimeout(() => {
      chessRef.current.undo();
      force(x => x + 1);
      setStatus('Intenta tú ahora.');
    }, 600);
  };

  const onPieceDrop = (sourceSquare: string, targetSquare: string, _piece: string) => {
    if (!started) return false;
    const beforeFen = chessRef.current.fen();
    const keyBefore = fenKeyFromFull(beforeFen);
    const opts = positions[keyBefore] ?? [];
    // Construye UCI tentativa (promoción por defecto a dama)
    const tentativeUci = `${sourceSquare}${targetSquare}`;
    const candidates = [tentativeUci, `${tentativeUci}q`];
    const matched = opts.find(o => candidates.includes(o.uci));
    if (!matched) {
      setInvalidSquare(targetSquare);
      setStatus('Fuera de libro. Intenta otra jugada.');
      setFailCount(c => c + 1);
      // Snapback -> devolver false evita mover la pieza
      setTimeout(() => setInvalidSquare(null), 600);
      return false;
    }
    // Aplicar la jugada válida
    const mv = applyMoveUci(matched.uci);
    if (!mv) {
      setStatus('No se pudo aplicar la jugada.');
      return false;
    }
    const moveNum = fullmoveFromFen(beforeFen);
    updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, undefined, matched.comment, { fenKey: keyBefore, uci: matched.uci });
    setStatus('Tu jugada registrada.');
    force(x => x + 1);
    // Responder con la máquina si ahora es su turno
    setTimeout(() => {
      if (!isUsersTurnNow()) computerMove();
    }, 120);
    return true;
  };

  // Se omite la lista de opciones de libro en la posición actual para no revelar el próximo movimiento.

  // Columna de iconos a la izquierda del tablero
  const BTN_COL_W = 52;
  const iconBtnStyle: React.CSSProperties = {
    width: 44,
    height: 44,
    fontSize: 22,
    lineHeight: 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid #bbb',
    borderRadius: 6,
    background: '#fff',
    cursor: 'pointer',
    userSelect: 'none',
  };

  // Botón pequeño para editar elementos en listas (comentarios)
  const smallIconBtnStyle: React.CSSProperties = {
    width: 22,
    height: 22,
    fontSize: 14,
    lineHeight: 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid #bbb',
    borderRadius: 4,
    background: '#fff',
    cursor: 'pointer',
    marginRight: 6,
  };

  const pctClickableStyle: React.CSSProperties = {
    cursor: 'pointer',
    color: '#0366d6',
    textDecoration: 'underline dotted',
    marginLeft: 0,
  };

  const invalidSquareStyles = useMemo<Record<string, Record<string, string | number>>>(() => {
    if (!invalidSquare) return {};
    return { [invalidSquare]: { boxShadow: 'inset 0 0 0 4px rgba(255,0,0,0.7)' } };
  }, [invalidSquare]);

  // Utilidades para overlay SVG de flechas/casillas
  const colorMap = { G: '#2ecc71', Y: '#f1c40f', R: '#e74c3c', B: '#3498db' } as const;
  const rgbaOverlayMap = {
    G: 'rgba(46, 204, 113, 0.18)',
    Y: 'rgba(241, 196, 15, 0.18)',
    R: 'rgba(231, 76, 60, 0.18)',
    B: 'rgba(52, 152, 219, 0.18)',
  } as const;
  const squareCenter = (sq: string) => {
    const file = sq.charCodeAt(0) - 97; // a=0
    const rank = parseInt(sq[1], 10) - 1; // 1->0
    const S = boardWidth / 8;
    let fx = file, fy = 7 - rank;
    if (orientation === 'black') {
      fx = 7 - file;
      fy = rank;
    }
    return { x: fx * S + S / 2, y: fy * S + S / 2 };
  };
  const squareTopLeft = (sq: string) => {
    const file = sq.charCodeAt(0) - 97;
    const rank = parseInt(sq[1], 10) - 1;
    const S = boardWidth / 8;
    let fx = file, fy = 7 - rank;
    if (orientation === 'black') {
      fx = 7 - file;
      fy = rank;
    }
    return { x: fx * S, y: fy * S };
  };

  // Último movimiento con metadatos (fenKey, uci) para mostrar sus variantes
  const lastMoveMeta = useMemo(() => {
    for (let i = logLines.length - 1; i >= 0; i--) {
      const l = logLines[i];
      if (l.black?.fenKey && l.black?.uci) return { fenKey: l.black.fenKey!, uci: l.black.uci!, san: l.black.san };
      if (l.white?.fenKey && l.white?.uci) return { fenKey: l.white.fenKey!, uci: l.white.uci!, san: l.white.san };
    }
    return null as null | { fenKey: string; uci: string; san: string };
  }, [logLines]);

  // Variantes disponibles desde la posición del último movimiento
  const variantsPanel = useMemo(() => {
    if (!lastMoveMeta) return null as null | { fenKey: string; items: { san: string; uci: string; pct: number }[]; othersPct: number };
    const fenKey = lastMoveMeta.fenKey;
    const opts = (positions[fenKey] || []) as MoveOption[];
    const items = opts.map(o => ({ san: toSpanishSAN(o.san), uci: o.uci, pct: o.weight * 100 }));
    const sum = opts.reduce((s, o) => s + o.weight, 0);
    const othersPct = Math.max(0, 100 - Math.round(sum * 100));
    return { fenKey, items, othersPct };
  }, [lastMoveMeta, book.positions]);

  // Datos nativos para react-chessboard: flechas y estilos de casillas desde comentarios
  const { customArrows, overlaySquareStyles } = useMemo(() => {
    if (!showArrows) {
      return { customArrows: [] as Arrow[], overlaySquareStyles: {} as Record<string, Record<string, string | number>> };
    }
    const fenNow = chessRef.current.fen();
    const fenKey = fenKeyFromFull(fenNow);
    const opts = (positions[fenKey] || []) as MoveOption[];
    const arrows: Arrow[] = [];
    const sqStyles: Record<string, Record<string, string | number>> = {};
    for (const o of opts) {
      if (!o.comment) continue;
      const parsed = parseCalCsl(o.comment);
      if (parsed.arrows.length) {
        for (const a of parsed.arrows) {
          arrows.push([a.from as Square, a.to as Square, colorMap[a.colorKey]]);
        }
      }
      if (parsed.squares.length) {
        for (const s of parsed.squares) {
          const rgba = rgbaOverlayMap[s.colorKey];
          // aplicar capa semitransparente sobre la casilla
          sqStyles[s.sq] = { ...(sqStyles[s.sq] || {}), boxShadow: `inset 0 0 0 9999px ${rgba}` };
        }
      }
    }
    return { customArrows: arrows, overlaySquareStyles: sqStyles };
  }, [showArrows, book.positions, logLines]);

  const squareStyles = useMemo<Record<string, Record<string, string | number>>>(() => {
    return { ...invalidSquareStyles, ...overlaySquareStyles };
  }, [invalidSquareStyles, overlaySquareStyles]);

  // Pedir evaluación a Stockfish cuando cambie el FEN
  const fenNow = chessRef.current.fen();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ev = await getStockfishEval(fenNow).catch(() => null);
      if (cancelled) return;
      if (!ev) {
        setEngineEval(null);
        setEvalDisplay('N/R');
        setEvalTooltip('No Response from Stockfish');
        return;
      }
      setEngineEval(ev);
      if (ev.type === 'cp') {
        const pawns = ev.value / 100;
        const formatted = pawns.toFixed(2);
        if (ev.value > 0) {
          setEvalDisplay(<>+<strong>{formatted}</strong></>);
        } else if (ev.value < 0) {
          setEvalDisplay(<><strong>{formatted}</strong></>);
        } else {
          setEvalDisplay(<strong>0.00</strong>);
        }
        setEvalTooltip(ev.depth != null ? `cp ${ev.value} (depth ${ev.depth})` : `cp ${ev.value}`);
      } else if (ev.type === 'mate') {
        setEvalDisplay(<>M<strong>{Math.abs(ev.value)}</strong></>);
        setEvalTooltip(ev.depth != null ? `mate ${ev.value} (depth ${ev.depth})` : `mate ${ev.value}`);
      }
    })();
    return () => { cancelled = true; };
  }, [fenNow]);

  // ¿Podemos forzar ahora? (sólo si la última jugada fue del ordenador)
  const canForceNow = useMemo(() => {
    if (!started) return false;
    try {
      const hist = chessRef.current.history({ verbose: true } as any) as any[];
      if (!hist || hist.length === 0) return false;
      const last = hist[hist.length - 1];
      const engineColor: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
      return last.color === engineColor;
    } catch {
      return false;
    }
  }, [started, orientation, logLines]);

  // Forzar variante: deshacer 1 jugada del ordenador y aplicar la elegida
  const forceVariant = (fenKey: string, uci: string) => {
    if (!started || isUndoing) return;
    const hist = chessRef.current.history({ verbose: true } as any) as any[];
    if (!hist || hist.length === 0) {
      setStatus('No hay jugada del ordenador para deshacer.');
      return;
    }
    const last = hist[hist.length - 1];
    const engineColor: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
    if (last.color !== engineColor) {
      setStatus('No hay jugada del ordenador para deshacer.');
      return;
    }
    setIsUndoing(true);
    const undone = chessRef.current.undo() as any;
    if (!undone) { setIsUndoing(false); return; }
    removeLastFromLog(engineColor);
    setStatus('Forzando variante...');
    force(x => x + 1);
    setTimeout(() => {
      const fenNow = chessRef.current.fen();
      const currentKey = fenKeyFromFull(fenNow);
      // Buscar metadatos de la variante seleccionada
      const optsNow = inBookOptions(fenNow) || [];
      const meta = (optsNow.find(o => o.uci === uci) || (book.positions[fenKey] || []).find(o => o.uci === uci));
      const mv = applyMoveUci(uci);
      if (mv) {
        const moveNum = fullmoveFromFen(fenNow);
        const pct = (optsNow.length > 1 && meta) ? (meta.weight * 100) : undefined;
        updateLog(engineColor, toSpanishSAN(mv.san), moveNum, pct, meta?.comment, { fenKey: currentKey, uci });
      }
      setIsUndoing(false);
      setStatus('Variante aplicada.');
      force(x => x + 1);
    }, 500);
  };

  return (
    <div className="trainer" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', gap: 16, alignItems: 'flex-start', width: '100%', maxWidth: 'none' }}>
      <div ref={leftRef} style={{ flex: '0 0 auto', width: boardWidth + BTN_COL_W + 8 }}>
        <div style={{ display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <div className="controls-col" style={{ width: BTN_COL_W, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button style={iconBtnStyle} title="Jugar con Blancas" aria-label="Jugar con Blancas" onClick={() => reset('white')}>♔</button>
            <button style={iconBtnStyle} title="Jugar con Negras" aria-label="Jugar con Negras" onClick={() => reset('black')}>♚</button>
            <button style={iconBtnStyle} title="Ayuda" aria-label="Ayuda" onClick={helpMove} disabled={!started || !isUsersTurnNow() || isUndoing}>❓</button>
            <button
              style={{ ...iconBtnStyle, background: showArrows ? '#eef' : '#fff' }}
              title={showArrows ? 'Ocultar flechas/casillas de comentarios' : 'Mostrar flechas/casillas de comentarios'}
              aria-label="Toggle flechas"
              onClick={() => setShowArrows(s => !s)}
            >➤</button>
            <button style={iconBtnStyle} title="Atrás 1" aria-label="Atrás 1" onClick={undoBlackReplayVariant} disabled={!started || isUndoing}>⟵</button>
            <button style={iconBtnStyle} title="Atrás 2" aria-label="Atrás 2" onClick={undoPair} disabled={!started || isUndoing}>⟸</button>
            <button style={iconBtnStyle} title="Reiniciar" aria-label="Reiniciar" onClick={() => { chessRef.current = new Chess(); setStarted(false); setStatus(''); setLogLines([]); setFailCount(0); rejectedRef.current = {}; force(x => x + 1); }}>⟲</button>
          </div>
          <div className="board" style={{ position: 'relative', width: boardWidth, height: boardWidth }}>
            <Chessboard
              position={chessRef.current.fen()}
              boardOrientation={orientation}
              onPieceDrop={onPieceDrop}
              customSquareStyles={squareStyles}
              customArrows={customArrows}
              boardWidth={boardWidth}
              customBoardStyle={{ width: boardWidth, maxWidth: '100%' }}
            />
          </div>
        </div>
      </div>
      <aside className="debug" style={{ flex: '1 1 0', maxWidth: 'none' }}>
        <div style={{ marginBottom: 8 }}>
          <strong>Evaluación (Stockfish):</strong>{' '}
          {evalDisplay === 'N/R' ? (
            <span title={evalTooltip} style={{ textDecoration: 'underline dotted', cursor: 'help' }}>N/R</span>
          ) : (
            <span title={evalTooltip}>{evalDisplay}</span>
          )}
        </div>
        <div style={{ marginBottom: 8 }}>
          <strong>Fallos fuera de libro:</strong> {failCount}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
          <div style={{ flex: '0 0 auto', width: 'fit-content', maxWidth: '50%' }}>
            <div style={{ marginBottom: 4 }}>
              <strong>Registro de jugadas</strong>
            </div>
            <ul style={{ maxHeight: '60vh', overflowY: 'auto', display: 'flex', flexDirection: 'column-reverse', margin: 0, paddingLeft: 0, listStyle: 'none' as const }}>
              {logLines.map((l) => (
                <li key={l.moveNumber} style={{ display: 'grid', gridTemplateColumns: '3.5em 10.5em 10.5em', columnGap: 8, alignItems: 'baseline', fontFamily: 'inherit' }}>
                  <span style={{ opacity: 0.7 }}>{l.moveNumber}.</span>
                  <span style={{ display: 'grid', gridTemplateColumns: '1fr auto', columnGap: 6, alignItems: 'baseline' }}>
                    {l.white ? (
                      <>
                        <span>{l.white.san}</span>
                        {l.white.pct != null ? (
                          <span style={{ ...pctClickableStyle, textAlign: 'right' }} title="Editar porcentaje" onClick={() => editPct('w', l)}>
                            ({l.white.pct.toFixed(0)}%)
                          </span>
                        ) : null}
                      </>
                    ) : ''}
                  </span>
                  <span style={{ display: 'grid', gridTemplateColumns: '1fr auto', columnGap: 6, alignItems: 'baseline' }}>
                    {l.black ? (
                      <>
                        <span>{l.black.san}</span>
                        {l.black.pct != null ? (
                          <span style={{ ...pctClickableStyle, textAlign: 'right' }} title="Editar porcentaje" onClick={() => editPct('b', l)}>
                            ({l.black.pct.toFixed(0)}%)
                          </span>
                        ) : null}
                      </>
                    ) : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div style={{ flex: '1 1 0', minWidth: 0 }}>
            <div style={{ marginBottom: 4 }}>
              <strong>Variantes</strong>
              {lastMoveMeta ? <span style={{ opacity: 0.7 }}> — último: {lastMoveMeta.san}</span> : null}
            </div>
            <div style={{ marginBottom: 8, maxHeight: '30vh', overflowY: 'auto', background: '#fafafa', border: '1px solid #eee', borderRadius: 4, padding: 8 }}>
              {variantsPanel ? (
                <ul style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }}>
                  {variantsPanel.items.map((v) => (
                    <li key={v.uci} style={{ display: 'grid', gridTemplateColumns: '1fr 90px', alignItems: 'center', gap: 8, padding: '2px 0' }}>
                      <span>{v.san}</span>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                        {(v.pct > 0 && v.pct < 100) ? (
                          <button
                            style={smallIconBtnStyle}
                            title="Forzar variante (atrás 1 + aplicar)"
                            aria-label="Forzar variante"
                            onClick={() => forceVariant(variantsPanel.fenKey, v.uci)}
                            disabled={!started || isUndoing || !canForceNow}
                          >▶</button>
                        ) : null}
                        <button style={smallIconBtnStyle} title="Editar porcentaje" onClick={() => editVariantPct(variantsPanel.fenKey, v.uci)}>✎</button>
                        <strong style={{ display: 'inline-block', minWidth: '3ch', textAlign: 'right' }}>{Math.round(v.pct)}%</strong>
                      </span>
                    </li>
                  ))}
                  <li key="otros" style={{ display: 'grid', gridTemplateColumns: '1fr 90px', alignItems: 'center', gap: 8, padding: '2px 0', opacity: 0.85 }}>
                    <span>otros</span>
                    <strong style={{ display: 'inline-block', minWidth: '3ch', textAlign: 'right' }}>{variantsPanel.othersPct}%</strong>
                  </li>
                </ul>
              ) : '—'}
            </div>
            <div style={{ marginBottom: 4 }}>
              <strong>Comentarios del estudio</strong>
            </div>
            <div style={{ maxHeight: '60vh', overflowY: 'auto', whiteSpace: 'pre-wrap', background: '#fafafa', border: '1px solid #eee', borderRadius: 4, padding: 8 }}>
              {commentsPanelItems.length ? (
                <ul style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }}>
                  {commentsPanelItems.map((it, idx) => (
                    <li key={`${it.label}-${idx}`} style={{ marginBottom: 8, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                      <button style={smallIconBtnStyle} title="Editar comentario" onClick={() => editComment(it)}>✎</button>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong>{it.label}:</strong> {`${it.moveNumber}. ${it.san}`} — {it.text}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : '—'}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
