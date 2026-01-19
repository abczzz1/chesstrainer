import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import type { Arrow, Square } from 'react-chessboard/dist/chessboard/types';
import { Chess } from 'chess.js';
import { fenKeyFromFull, parseUci } from '../lib/chessUtils';
import { BookRow, MoveOption, BookPositions } from '../lib/book';
import { updateBook } from '../lib/db';
import { getStockfishEval, EngineEval } from '../lib/stockfishClient';
import { getExplorerMovesByFen } from '../lib/lichessExplorer';
import type { LichessEnrichOptions } from '../lib/lichessExplorer';
import { playMoveSound, playEndMassSound } from '../lib/sound';

export function ChessTrainerBoard({ book, bookSelector }: { book: BookRow; bookSelector?: React.ReactNode }) {
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [status, setStatus] = useState<string>('Elige color y empieza.');
  const [started, setStarted] = useState<boolean>(false);
  const chessRef = useRef(new Chess());
  const [, force] = useState(0);
  const [invalidSquare, setInvalidSquare] = useState<string | null>(null);
  type SideMove = { san: string; pct?: number; comment?: string; fenKey?: string; uci?: string };
  type LogLine = { moveNumber: number; white?: SideMove; black?: SideMove };
  type BadgeRef = { fenKey: string; uci: string };
  const [logLines, setLogLines] = useState<LogLine[]>([]);
  const [failCount, setFailCount] = useState<number>(0);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
  const leftRef = useRef<HTMLDivElement | null>(null);
  const [boardWidth, setBoardWidth] = useState<number>(480);
  const [showArrows, setShowArrows] = useState<boolean>(false);
  const [helpArrows, setHelpArrows] = useState<Arrow[]>([]);
  // Selector de promoción (cuando hay varias opciones para el mismo from->to)
  const [promotionPrompt, setPromotionPrompt] = useState<null | { from: string; to: string; options: MoveOption[] }>(null);
  // Selector de promoción para modo MASA (basado en jugadas legales, no en libro)
  const [promotionPromptMass, setPromotionPromptMass] = useState<null | { from: string; to: string; promos: Array<'q'|'r'|'b'|'n'> }>(null);
  // Mapa de movimientos rechazados por FEN clave (posición antes de mover negras)
  const rejectedRef = useRef<Record<string, Set<string>>>({});
  // Evaluación de Stockfish para el FEN actual
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);
  const [evalDisplay, setEvalDisplay] = useState<React.ReactNode>('N/R');
  const [evalTooltip, setEvalTooltip] = useState<string>('No Response from Stockfish');

  // Modo "Jugar contra la masa" (Explorer de Lichess)
  const [massMode, setMassMode] = useState<boolean>(false);
  const [massOpts, setMassOpts] = useState<LichessEnrichOptions>({ dataset: 'lichess', speeds: ['rapid', 'classical'] });
  const massCacheRef = useRef<Record<string, { ts: number; moves: { uci: string; p: number; san: string }[] }>>({});
  // Panel de variantes para MASA: distribución + info de r y fuente
  const [massPanel, setMassPanel] = useState<null | { fenKey: string; items: { san: string; uci: string; pct: number }[]; rInfo?: string; sourceInfo?: string; fromSan?: string }>(null);
  const [massEnded, setMassEnded] = useState<boolean>(false);
  const [massError, setMassError] = useState<string | null>(null);
  const [massRetrying, setMassRetrying] = useState<boolean>(false);
  const massLoadStartRef = useRef<number | null>(null);
  // Referencia de distribución de la Masa en modo Entrenador (solo visual)
  const [trainerMassRef, setTrainerMassRef] = useState<null | { fenKey: string; items: { san: string; uci: string; p?: number; pct: number }[]; sourceInfo?: string }>(null);
  // Última tirada usada por el Entrenador (0..100)
  const [trainerRollInfo, setTrainerRollInfo] = useState<string | null>(null);

  const [stickyBadgeW, setStickyBadgeW] = useState<null | BadgeRef>(null);
  const [stickyBadgeB, setStickyBadgeB] = useState<null | BadgeRef>(null);

  const positions = book.positions;

  // Oculta códigos especiales como [%csl ...] y [%cal ...] de los comentarios del PGN
  const sanitizeComment = (s?: string): string => {
    if (!s) return '';
    // Eliminar bloques [ %xxx ... ] repetidos
    let out = s.replace(/\[%[\s\S]*?\]/g, '');
    // Eliminar bloques { ... } que sean símbolos auxiliares
    out = out.replace(/\{[^}]*\}/g, '');
    // Normalizar EOL y colapsar espacios por línea, preservando saltos de línea
    out = out.replace(/\r\n?/g, '\n');
    out = out.replace(/[ \t]+/g, ' ');
    out = out
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .join('\n');
    return out;
  };

  // Limpiar caché cuando cambian los filtros de Explorer
  useEffect(() => {
    massCacheRef.current = {};
    setMassError(null);
  }, [massOpts.dataset, (massOpts.speeds || []).join(','), (massOpts.ratings || []).join(',')]);
  // Salir de modo masa: limpiar panel y resetear fin de masa
  useEffect(() => {
    if (!massMode) { setMassPanel(null); setMassEnded(false); setMassError(null); }
  }, [massMode]);

  // En modo Entrenador, obtener referencia de Explorer (Masa) para la POSICIÓN DEL PANEL (última mov)
  useEffect(() => {
    if (massMode) { setTrainerMassRef(null); return; }
    // Hallar el fenKey objetivo como hace lastMoveMeta (pero sin depender de su const)
    let targetFenKey: string | null = null;
    for (let i = logLines.length - 1; i >= 0; i--) {
      const l = logLines[i];
      if (l.black?.fenKey && l.black?.uci) { targetFenKey = l.black.fenKey; break; }
      if (l.white?.fenKey && l.white?.uci) { targetFenKey = l.white.fenKey; break; }
    }
    if (!targetFenKey) targetFenKey = fenKeyFromFull(chessRef.current.fen());
    let canceled = false;
    (async () => {
      const distRes = await getMassDistribution(targetFenKey!);
      if (canceled) return;
      const items = (distRes.moves || []).map(m => ({ san: m.san ? toSpanishSAN(m.san) : m.uci, uci: m.uci, p: (m.p || 0), pct: (m.p || 0) * 100 }));
      const dbLabel = massOpts.dataset === 'master' ? 'Masters' : 'Lichess';
      const speedsLabel = (massOpts.dataset === 'lichess') ? ` | speeds: ${((massOpts.speeds && massOpts.speeds.length) ? massOpts.speeds.join(',') : 'todas')}` : '';
      const ratingsLabel = (massOpts.dataset === 'lichess') ? ` | Elo: ${((massOpts.ratings && massOpts.ratings.length) ? massOpts.ratings.join(',') : 'todos')}` : '';
      const sourceInfo = `Explorer ${dbLabel}${speedsLabel}${ratingsLabel}`;
      setTrainerMassRef({ fenKey: targetFenKey!, items, sourceInfo });
    })();
    return () => { canceled = true; };
  }, [massMode, logLines.length, massOpts.dataset, (massOpts.speeds || []).join(','), (massOpts.ratings || []).join(',')]);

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
    // Si el modo Masa había finalizado, al deshacer reactivamos el flujo normal (quitar overlay)
    if (massMode && massEnded) setMassEnded(false);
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
    // En modo MASA: volver a tirar evitando las ya rechazadas
    if (massMode) {
      setTimeout(async () => {
        await computerMoveMass();
        setIsUndoing(false);
      }, 500);
      return;
    }
    setTimeout(async () => {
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
        // Preferir distribución de Masa restringida a PGN (consulta directa)
        try {
          const distRes = await getMassDistribution(fenNow);
          const moves = (!distRes.error && distRes.moves) ? distRes.moves : [];
          const massMap: Record<string, number> = {};
          for (const it of moves) massMap[it.uci] = (typeof it.p === 'number') ? it.p : 0;
          const sumMass = opts.reduce((s, o) => s + (massMap[o.uci] || 0), 0);
          if (sumMass > 0) {
            const norm = Math.random();
            const roll100 = Math.max(1, Math.min(100, Math.round(norm * 100)));
            setTrainerRollInfo(`Tirada Entrenador: ${roll100}/100`);
            const r = norm * sumMass;
            let acc = 0;
            for (const o of opts) { acc += (massMap[o.uci] || 0); if (r <= acc) { choice = o; break; } }
            if (!choice) choice = opts[opts.length - 1];
          } else {
            choice = pickWeightedBySum(opts);
          }
        } catch {
          choice = pickWeightedBySum(opts);
        }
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
    // Al deshacer tras fin de Masa, quitar overlay y permitir continuar
    if (massMode && massEnded) setMassEnded(false);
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
      setMassPanel(null);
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
      if (vw <= 820) {
        // En una sola columna: ocupar casi todo el ancho menos un margen lateral
        const margin = 24; // coincide con padding lateral de .content
        const target = Math.floor(Math.max(280, vw - margin * 2));
        setBoardWidth(target);
      } else {
        const target = Math.floor(Math.max(320, Math.min(560, vw * 0.35)));
        setBoardWidth(target);
      }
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
    setStickyBadgeW(null);
    setStickyBadgeB(null);
    rejectedRef.current = {};
    setMassPanel(null);
    setMassEnded(false);
    setMassError(null);
    force(x => x + 1);
    if (color === 'black') {
      // Si el usuario juega con negras, la máquina (blancas) mueve primero
      setTimeout(() => { massMode ? computerMoveMass() : computerMove(); }, 100);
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

  // Elegir por pesos externos (mapa uci->peso no normalizado)
  const pickWeightedFromMap = (opts: MoveOption[], wmap: Record<string, number>): MoveOption => {
    const weights = opts.map(o => Math.max(0, Number(wmap[o.uci] || 0)));
    const sum = weights.reduce((s, w) => s + w, 0);
    if (!(sum > 0)) return pickWeightedBySum(opts);
    const r = Math.random() * sum;
    let acc = 0;
    for (let i = 0; i < opts.length; i++) {
      acc += weights[i];
      if (r <= acc) return opts[i];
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
      const mv = chessRef.current.move(m);
      if (mv) { try { playMoveSound(); } catch {} }
      return mv;
    } catch {
      return null;
    }
  };

  // Masa: distribución por FEN con caché simple
  // Devuelve también si hubo error de API (timeout/red) y NO hay caché utilizable
  const getMassDistribution = async (fenFull: string): Promise<{ moves: { uci: string; p: number; san: string }[]; error: boolean }> => {
    const key = fenKeyFromFull(fenFull);
    const cached = massCacheRef.current[key];
    // TTL de caché: 5 minutos
    const TTL_MS = 5 * 60 * 1000;
    if (cached && cached.moves && cached.moves.length && (Date.now() - cached.ts) < TTL_MS) {
      return { moves: cached.moves, error: false };
    }
    // Helper de timeout
    const withTimeout = async <T,>(p: Promise<T>, ms: number): Promise<T | undefined> => {
      return await new Promise<T | undefined>((resolve) => {
        let done = false;
        const t = setTimeout(() => { if (!done) resolve(undefined); }, ms);
        p.then(v => { if (!done) { done = true; clearTimeout(t); resolve(v); } }).catch(() => { if (!done) { done = true; clearTimeout(t); resolve(undefined); } });
      });
    };
    const res = await withTimeout(getExplorerMovesByFen(fenFull, massOpts), 6000);
    const hasApiError = !res; // timeout/error
    const moves = (res && (res as any).moves) ? (res as any).moves as Array<{ uci: string; p: number; san: string }> : [];
    if ((!moves || moves.length === 0)) {
      if (cached && cached.moves && cached.moves.length) {
        // Fallback a caché caducada si la API no responde o no hay datos
        return { moves: cached.moves, error: false };
      }
      if (hasApiError) return { moves: [], error: true };
      return { moves: [], error: false };
    }
    const mapped = moves.map(m => ({ uci: m.uci, p: m.p, san: m.san }));
    massCacheRef.current[key] = { ts: Date.now(), moves: mapped };
    return { moves: mapped, error: false };
  };

  const pickWeightedByP = (arr: { p: number }[]): number => {
    const sum = arr.reduce((s, a) => s + (a.p || 0), 0);
    if (sum <= 0) return Math.floor(Math.random() * arr.length);
    const r = Math.random() * sum;
    let acc = 0;
    for (let i = 0; i < arr.length; i++) {
      acc += arr[i].p || 0;
      if (r <= acc) return i;
    }
    return arr.length - 1;
  };

  const randomLegalMoveUci = (): string | null => {
    try {
      const moves = chessRef.current.moves({ verbose: true } as any) as any[];
      if (!moves || moves.length === 0) return null;
      const m = moves[Math.floor(Math.random() * moves.length)];
      return `${m.from}${m.to}${m.promotion || ''}`;
    } catch {
      return null;
    }
  };

  const isUsersTurnNow = (): boolean => {
    const t = chessRef.current.turn(); // 'w' | 'b'
    return (t === 'w' && orientation === 'white') || (t === 'b' && orientation === 'black');
  };

  const computerMove = async () => {
    const fenBefore = chessRef.current.fen();
    const opts = inBookOptions(fenBefore);
    if (!opts || opts.length === 0) {
      setStatus('La máquina está fuera de libro. Reinicia o elige otro libro.');
      return;
    }
    const fenKey = fenKeyFromFull(fenBefore);
    // Intentar usar distribución del Explorer (Lichess) restringida a las jugadas del estudio
    let choice: MoveOption | undefined;
    let usedMass = false;
    try {
      const distRes = await getMassDistribution(fenBefore);
      if (distRes && !distRes.error && distRes.moves && distRes.moves.length > 0) {
        const massMap: Record<string, number> = {};
        for (const it of distRes.moves) massMap[it.uci] = (typeof it.p === 'number') ? it.p : 0;
        const sumMass = opts.reduce((s, o) => s + (massMap[o.uci] || 0), 0);
        if (sumMass > 0) {
          const norm = Math.random();
          const roll100 = Math.max(1, Math.min(100, Math.round(norm * 100)));
          setTrainerRollInfo(`Tirada Entrenador: ${roll100}/100`);
          const r = norm * sumMass;
          let acc = 0;
          for (const o of opts) { acc += (massMap[o.uci] || 0); if (r <= acc) { choice = o; break; } }
          if (!choice) choice = opts[opts.length - 1];
          usedMass = true;
          // Actualizar referencia visual para esta posición
          const items = distRes.moves.map(m => ({ san: m.san ? toSpanishSAN(m.san) : m.uci, uci: m.uci, p: m.p, pct: (m.p || 0) * 100 }));
          const dbLabel = massOpts.dataset === 'master' ? 'Masters' : 'Lichess';
          const speedsLabel = (massOpts.dataset === 'lichess') ? ` | speeds: ${((massOpts.speeds && massOpts.speeds.length) ? massOpts.speeds.join(',') : 'todas')}` : '';
          const ratingsLabel = (massOpts.dataset === 'lichess') ? ` | Elo: ${((massOpts.ratings && massOpts.ratings.length) ? massOpts.ratings.join(',') : 'todos')}` : '';
          const sourceInfo = `Explorer ${dbLabel}${speedsLabel}${ratingsLabel}`;
          setTrainerMassRef({ fenKey, items, sourceInfo });
        }
      }
    } catch {}
    if (!usedMass) {
      // Fallback: usar pesos del libro
      const sum = opts.reduce((s, o) => s + o.weight, 0);
      const norm = Math.random();
      const roll100 = Math.max(1, Math.min(100, Math.round(norm * 100)));
      setTrainerRollInfo(`Tirada Entrenador: ${roll100}/100`);
      const r = norm * (sum || 1);
      let acc = 0; for (const o of opts) { acc += o.weight; if (r <= acc) { choice = o; break; } }
      if (!choice) choice = opts[opts.length - 1];
    }
    const mv = applyMoveUci(choice!.uci);
    if (!mv) {
      setStatus('Error aplicando jugada de libro.');
      return;
    }
    setStatus(`Jugada del libro: ${toSpanishSAN(choice!.san)}`);
    const moveNum = fullmoveFromFen(fenBefore);
    const pct = (opts.length > 1) ? choice!.weight * 100 : undefined;
    updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, pct, choice!.comment, { fenKey: fenKeyFromFull(fenBefore), uci: choice!.uci });
    force(x => x + 1);
  };

  const computerMoveMass = async () => {
    if (massRetrying) return;
    const fenBefore = chessRef.current.fen();
    setMassError(null);
    setStatus('Esperando la jugada de la masa…');
    setMassRetrying(true);
    massLoadStartRef.current = Date.now();
    try {
      const fenKey = fenKeyFromFull(fenBefore);
      const distRes = await getMassDistribution(fenBefore);
      if (distRes.error) {
        setMassPanel(null);
        setStatus('Error consultando a Lichess Explorer.');
        setMassError('No se pudo consultar al Explorer (timeout o red).');
        return;
      }
      const dist = distRes.moves;
      let choiceUci: string | null = null;
      let choicePct: number | undefined = undefined;
      if (dist && dist.length > 0) {
        // Mostrar siempre la distribución completa en el panel
        const dbLabel = massOpts.dataset === 'master' ? 'Masters' : 'Lichess';
        const speedsLabel = (massOpts.dataset === 'lichess') ? ` | speeds: ${((massOpts.speeds && massOpts.speeds.length) ? massOpts.speeds.join(',') : 'todas')}` : '';
        const ratingsLabel = (massOpts.dataset === 'lichess') ? ` | Elo: ${((massOpts.ratings && massOpts.ratings.length) ? massOpts.ratings.join(',') : 'todos')}` : '';
        const items = dist.map(m => ({ san: m.san ? toSpanishSAN(m.san) : m.uci, uci: m.uci, pct: (m.p || 0) * 100 }));
        const sourceInfo = `Explorer ${dbLabel}${speedsLabel}${ratingsLabel}`;
        const hist = chessRef.current.history({ verbose: true } as any) as any[];
        const fromSan = (hist && hist.length > 0) ? toSpanishSAN(hist[hist.length - 1].san) : undefined;
        // Filtrar candidatas según rechazadas
        const rej = rejectedRef.current[fenKey];
        const candidates = (!rej || rej.size === 0) ? dist : dist.filter(m => !rej.has(m.uci));
        if (!candidates.length) {
          setMassPanel({ fenKey, items, sourceInfo, fromSan });
          setStatus('No quedan variantes nuevas en esta posición.');
          return;
        }
        const sum = candidates.reduce((s, m) => s + (m.p || 0), 0);
        let chosenIdx = 0;
        let rInfo = '';
        if (sum > 0) {
          const r = Math.random() * sum;
          let acc = 0;
          chosenIdx = candidates.length - 1;
          for (let i = 0; i < candidates.length; i++) {
            acc += candidates[i].p || 0;
            if (r <= acc) { chosenIdx = i; break; }
          }
          rInfo = `r=${r.toFixed(6)} sobre suma=${sum.toFixed(6)}`;
        } else {
          const r = Math.random();
          chosenIdx = Math.min(candidates.length - 1, Math.floor(r * candidates.length));
          rInfo = `rIndex=${r.toFixed(6)} (uniforme en 0..${candidates.length - 1})`;
        }
        const choice = candidates[chosenIdx];
        choiceUci = choice.uci;
        choicePct = (choice.p || 0) * 100;
        setMassPanel({ fenKey, items, rInfo, sourceInfo, fromSan });
        setStatus(`Masa: ${rInfo} -> ${choice.san ? toSpanishSAN(choice.san) : choice.uci}`);
      } else {
        // Sin datos del Explorer: finalizar modo MASA (sin inventar jugadas)
        setMassPanel(null);
        setStatus('Modo Masa finalizado: Explorer sin datos para esta posición.');
        setMassEnded(true);
        try { playEndMassSound(); } catch {}
        return;
      }
      const mv = applyMoveUci(choiceUci);
      if (!mv) {
        setStatus('Error aplicando jugada de la masa.');
        setMassError('No se pudo aplicar la jugada de la masa.');
        return;
      }
      const moveNum = fullmoveFromFen(fenBefore);
      // No incluir la distribución en el comentario del log: sólo la jugada y su %
      updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, choicePct, undefined, undefined);
      force(x => x + 1);
    } catch {
      setStatus('Error consultando a Lichess Explorer.');
      setMassError('Error inesperado consultando al Explorer.');
    } finally {
      const start = massLoadStartRef.current ?? Date.now();
      const elapsed = Date.now() - start;
      const MIN_MS = 600;
      const remain = Math.max(0, MIN_MS - elapsed);
      window.setTimeout(() => { setMassRetrying(false); massLoadStartRef.current = null; }, remain);
    }
  };

  const helpMove = () => {
    if (!started) return;
    if (!isUsersTurnNow()) {
      setStatus('Ayuda: espera tu turno.');
      return;
    }
    if (massMode) {
      setStatus('Ayuda no disponible en modo masa.');
      return;
    }
    const fen = chessRef.current.fen();
    const opts = inBookOptions(fen);
    if (!opts || opts.length === 0) {
      setStatus('Ayuda no disponible: fuera de libro.');
      return;
    }
    // Mostrar flechas para todas las jugadas de libro disponibles
    const arrows: Arrow[] = [];
    for (const o of opts) {
      const p = parseUci(o.uci);
      if (!p) continue;
      arrows.push([p.from as Square, p.to as Square, '#3498db']);
    }
    setFailCount(c => c + 1);
    setHelpArrows(arrows);
    setStatus('Ayuda: flechas mostradas.');
  };

  // Mostrar la jugada "correcta" (de libro) haciendo el movimiento y deshaciéndolo
  const peekCorrectMove = () => {
    if (!started) return;
    if (!isUsersTurnNow()) {
      setStatus('Ayuda: espera tu turno.');
      return;
    }
    if (massMode) {
      setStatus('Ayuda no disponible en modo masa.');
      return;
    }
    const fen = chessRef.current.fen();
    const opts = inBookOptions(fen);
    if (!opts || opts.length === 0) {
      setStatus('Ayuda no disponible: fuera de libro.');
      return;
    }
    // Elegir la más probable por distribución de Masa si está disponible; si no, por peso
    let best = opts[0];
    const fenKey = fenKeyFromFull(fen);
    const massOk = trainerMassRef && trainerMassRef.fenKey === fenKey && (trainerMassRef.items || []).length > 0;
    if (massOk) {
      const massMap: Record<string, number> = {};
      for (const it of (trainerMassRef!.items || [])) massMap[it.uci] = (typeof it.p === 'number') ? it.p! : ((it.pct || 0) / 100);
      best = opts.slice().sort((a, b) => (massMap[b.uci] || 0) - (massMap[a.uci] || 0))[0];
    } else {
      best = opts.slice().sort((a, b) => (b.weight || 0) - (a.weight || 0))[0];
    }
    setIsUndoing(true);
    const mv = applyMoveUci(best.uci);
    if (!mv) { setIsUndoing(false); setStatus('No se pudo mostrar la jugada.'); return; }
    force(x => x + 1);
    // Deshacer tras un breve retardo para que se vea el movimiento
    window.setTimeout(() => {
      try { chessRef.current.undo(); } catch {}
      setIsUndoing(false);
      setStatus(`Jugada correcta: ${toSpanishSAN(mv.san)}`);
      force(x => x + 1);
    }, 600);
  };

  const onPieceDrop = (sourceSquare: string, targetSquare: string, _piece: string) => {
    if (!started) return false;
    const beforeFen = chessRef.current.fen();
    if (massMode) {
      if (massEnded) {
        setStatus('Modo Masa finalizado. Reinicia o desactiva el modo Masa.');
        return false;
      }
      // Modo masa: permitir cualquier jugada legal (no restringido al libro)
      try {
        const legal = chessRef.current.moves({ verbose: true } as any) as any[];
        const matching = legal.filter(m => m.from === sourceSquare && m.to === targetSquare);
        if (matching.length === 0) {
          setInvalidSquare(targetSquare);
          setStatus('Jugada ilegal. Intenta otra jugada.');
          setFailCount(c => c + 1);
          setTimeout(() => setInvalidSquare(null), 600);
          return false;
        }
        if (matching.length === 1 && !matching[0].promotion) {
          const uci = `${matching[0].from}${matching[0].to}`;
          const mv = applyMoveUci(uci);
          if (!mv) { setStatus('No se pudo aplicar la jugada.'); return false; }
          const moveNum = fullmoveFromFen(beforeFen);
          updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, undefined, undefined, undefined);
          setStatus('Tu jugada registrada.');
          // Nueva jugada del usuario: limpiar panel de masa previo
          setMassPanel(null);
          setMassError(null);
          force(x => x + 1);
          setTimeout(() => { if (!isUsersTurnNow()) computerMoveMass(); }, 120);
          return true;
        }
        // Varias opciones (promoción)
        const promos = Array.from(new Set(matching.map(m => m.promotion).filter(Boolean)));
        setPromotionPromptMass({ from: sourceSquare, to: targetSquare, promos });
        setStatus('Elige pieza de promoción.');
        return false;
      } catch {
        setStatus('Error determinando jugadas legales.');
        return false;
      }
    }
    // Modo entrenamiento (libro)
    const keyBefore = fenKeyFromFull(beforeFen);
    const opts = positions[keyBefore] ?? [];
    // Construye UCI tentativa y contempla todas las promociones
    const tentativeUci = `${sourceSquare}${targetSquare}`;
    const promoSuffixes = ['q', 'r', 'b', 'n'];
    const candidates = [tentativeUci, ...promoSuffixes.map(s => `${tentativeUci}${s}`)];
    const matching = opts.filter(o => candidates.includes(o.uci));
    if (matching.length === 0) {
      setInvalidSquare(targetSquare);
      setStatus('Fuera de libro. Intenta otra jugada.');
      setFailCount(c => c + 1);
      // Snapback -> devolver false evita mover la pieza
      setTimeout(() => setInvalidSquare(null), 600);
      return false;
    }
    if (matching.length === 1) {
      // Aplicar directamente si solo hay una opción válida
      const matched = matching[0];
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
    }
    // Varias opciones (típicamente promoción). Mostrar selector y esperar elección
    setPromotionPrompt({ from: sourceSquare, to: targetSquare, options: matching });
    setStatus('Elige pieza de promoción.');
    return false; // snapback, luego aplicamos por código según elección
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
    G: 'rgba(46, 204, 113, 0.9)',
    Y: 'rgba(241, 196, 15, 0.9)',
    R: 'rgba(231, 76, 60, 0.9)',
    B: 'rgba(52, 152, 219, 0.9)',
  } as const;
  // Mapear NAGs a símbolos visuales y tono (positivo/negativo/mixto)
  const nagSymbolOf = (nags?: number[]): { text: string; tone: 'pos' | 'neg' | 'mix' } | null => {
    if (!nags || nags.length === 0) return null;
    const set = new Set(nags);
    // Prioridad: blunder ?? (4), mistake ? (2), dubious ?! (6), interesting !? (5), brilliant !! (3), good ! (1)
    if (set.has(4)) return { text: '??', tone: 'neg' };
    if (set.has(2)) return { text: '?', tone: 'neg' };
    if (set.has(6)) return { text: '?!', tone: 'mix' };
    if (set.has(5)) return { text: '!?', tone: 'mix' };
    if (set.has(3)) return { text: '!!', tone: 'pos' };
    if (set.has(1)) return { text: '!', tone: 'pos' };
    return null;
  };
  // Fallback: intentar deducir NAG desde el comentario si no hay códigos numéricos
  const nagFromComment = (comment?: string): { text: string; tone: 'pos' | 'neg' | 'mix' } | null => {
    if (!comment) return null;
    // Buscar patrones en orden de prioridad
    if (/\?\?/.test(comment)) return { text: '??', tone: 'neg' };
    if (/\?\!/.test(comment)) return { text: '?!', tone: 'mix' };
    if (/\!\?/.test(comment)) return { text: '!?', tone: 'mix' };
    if (/\!\!/.test(comment)) return { text: '!!', tone: 'pos' };
    if (/\?/.test(comment)) return { text: '?', tone: 'neg' };
    if (/\!/.test(comment)) return { text: '!', tone: 'pos' };
    return null;
  };
  // Fallback adicional: deducir NAG desde el SAN (e.g., e4!, Qxd5??)
  const nagFromSan = (san?: string): { text: string; tone: 'pos' | 'neg' | 'mix' } | null => {
    if (!san) return null;
    // Mirar signos en cualquier parte (generalmente al final), manteniendo prioridad
    if (/\?\?/.test(san)) return { text: '??', tone: 'neg' };
    if (/\?\!/.test(san)) return { text: '?!', tone: 'mix' };
    if (/\!\?/.test(san)) return { text: '!?', tone: 'mix' };
    if (/\!\!/.test(san)) return { text: '!!', tone: 'pos' };
    if (/\?/.test(san)) return { text: '?', tone: 'neg' };
    if (/\!/.test(san)) return { text: '!', tone: 'pos' };
    return null;
  };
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
 
  // Control de persistencia de badges NAG por bando: cada badge persiste hasta el próximo movimiento del mismo bando
  useEffect(() => {
    // Limpiar badges que ya no existen en el log (por deshacer)
    if (stickyBadgeW) {
      let foundW = false;
      for (const l of logLines) {
        if (l.white?.fenKey === stickyBadgeW.fenKey && l.white?.uci === stickyBadgeW.uci) { foundW = true; break; }
      }
      if (!foundW) setStickyBadgeW(null);
    }
    if (stickyBadgeB) {
      let foundB = false;
      for (const l of logLines) {
        if (l.black?.fenKey === stickyBadgeB.fenKey && l.black?.uci === stickyBadgeB.uci) { foundB = true; break; }
      }
      if (!foundB) setStickyBadgeB(null);
    }

    // Encontrar la última jugada registrada con metadatos
    let last: null | { color: 'w' | 'b'; fenKey: string; uci: string } = null;
    for (let i = logLines.length - 1; i >= 0; i--) {
      const l = logLines[i];
      if (l.black?.fenKey && l.black?.uci) { last = { color: 'b', fenKey: l.black.fenKey!, uci: l.black.uci! }; break; }
      if (l.white?.fenKey && l.white?.uci) { last = { color: 'w', fenKey: l.white.fenKey!, uci: l.white.uci! }; break; }
    }
    if (!last) {
      if (stickyBadgeW) setStickyBadgeW(null);
      if (stickyBadgeB) setStickyBadgeB(null);
      return;
    }
    const opts = (positions[last.fenKey] || []) as MoveOption[];
    const meta = opts.find(o => o.uci === last.uci);
    const hasNag = !!(nagSymbolOf(meta?.nags) || nagFromComment(meta?.comment) || nagFromSan(meta?.san));
    if (hasNag) {
      // Mostrar/actualizar el badge del bando que acaba de mover con NAG
      if (last.color === 'w') {
        if (!stickyBadgeW || stickyBadgeW.fenKey !== last.fenKey || stickyBadgeW.uci !== last.uci) setStickyBadgeW({ fenKey: last.fenKey, uci: last.uci });
      } else {
        if (!stickyBadgeB || stickyBadgeB.fenKey !== last.fenKey || stickyBadgeB.uci !== last.uci) setStickyBadgeB({ fenKey: last.fenKey, uci: last.uci });
      }
      return;
    }
    // Última jugada sin NAG: si es del mismo bando que el badge correspondiente, terminar persistencia sólo para ese bando
    if (last.color === 'w') {
      if (stickyBadgeW) setStickyBadgeW(null);
      return;
    } else {
      if (stickyBadgeB) setStickyBadgeB(null);
      return;
    }
  }, [logLines, positions, stickyBadgeW, stickyBadgeB]);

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
    // Intentar ponderar por distribución de Masa restringida a opciones del PGN
    let items: { san: string; uci: string; pct: number }[];
    const massOk = trainerMassRef && trainerMassRef.fenKey === fenKey && (trainerMassRef.items || []).length > 0;
    if (massOk) {
      const massMap: Record<string, number> = {};
      for (const it of (trainerMassRef!.items || [])) {
        massMap[it.uci] = (typeof it.p === 'number') ? it.p! : ((it.pct || 0) / 100);
      }
      const sumMass = opts.reduce((s, o) => s + (massMap[o.uci] || 0), 0);
      if (sumMass > 0) {
        items = opts.map(o => ({ san: toSpanishSAN(o.san), uci: o.uci, pct: (100 * (massMap[o.uci] || 0)) / sumMass }));
      } else {
        const sum = opts.reduce((s, o) => s + o.weight, 0);
        items = opts.map(o => ({ san: toSpanishSAN(o.san), uci: o.uci, pct: sum > 0 ? (o.weight / sum) * 100 : (100 / Math.max(1, opts.length)) }));
      }
    } else {
      const sum = opts.reduce((s, o) => s + o.weight, 0);
      items = opts.map(o => ({ san: toSpanishSAN(o.san), uci: o.uci, pct: sum > 0 ? (o.weight / sum) * 100 : (100 / Math.max(1, opts.length)) }));
    }
    const othersPct = 0; // Entrenador: sólo mostramos las del PGN
    return { fenKey, items, othersPct };
  }, [lastMoveMeta, book.positions, trainerMassRef]);

  // Datos nativos para react-chessboard: flechas y estilos de casillas desde comentarios
  const { commentArrows, overlaySquareStyles } = useMemo(() => {
    if (!showArrows) {
      return { commentArrows: [] as Arrow[], overlaySquareStyles: {} as Record<string, Record<string, string | number>> };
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
          // Anillo circular tangente al borde de la casilla, 5px de grosor, centro transparente
          const thicknessPx = 5;
          const circle = `radial-gradient(circle closest-side at 50% 50%, rgba(0,0,0,0) calc(100% - ${thicknessPx}px), ${rgba} calc(100% - ${thicknessPx}px), ${rgba} 100%, rgba(0,0,0,0) 100%)`;
          const prev = sqStyles[s.sq] || {};
          const prevBg = (prev.backgroundImage as string | undefined) || '';
          const backgroundImage = prevBg ? `${prevBg}, ${circle}` : circle;
          sqStyles[s.sq] = { ...prev, backgroundImage };
        }
      }
    }
    return { commentArrows: arrows, overlaySquareStyles: sqStyles };
  }, [showArrows, book.positions, logLines]);

  const squareStyles = useMemo<Record<string, Record<string, string | number>>>(() => {
    return { ...invalidSquareStyles, ...overlaySquareStyles };
  }, [invalidSquareStyles, overlaySquareStyles]);

  // Badges NAG persistentes por bando (ambos visibles)
  const nagBadgesEl = useMemo(() => {
    const nodes: React.ReactNode[] = [];
    const renderOne = (ref: BadgeRef | null) => {
      if (!ref) return null;
      try {
        const opts = (positions[ref.fenKey] || []) as MoveOption[];
        const meta = opts.find(o => o.uci === ref.uci);
        const sym = nagSymbolOf(meta?.nags) || nagFromComment(meta?.comment) || nagFromSan(meta?.san);
        if (!sym) return null;
        const parsed = parseUci(ref.uci);
        if (!parsed) return null;
        const { x, y } = squareTopLeft(parsed.to);
        const S = boardWidth / 8;
        const style: React.CSSProperties = { left: x + S - 22, top: y + 2 };
        const title = `NAG: ${(meta?.nags || []).map(n => `$${n}`).join(' ')}`;
        return (
          <div key={`${ref.fenKey}-${ref.uci}`} className="board-nag-badge" style={style} title={title}>
            <div className={`nag-badge nag-badge--${sym.tone}`}>{sym.text}</div>
          </div>
        );
      } catch {
        return null;
      }
    };
    const n1 = renderOne(stickyBadgeW);
    if (n1) nodes.push(n1);
    const n2 = renderOne(stickyBadgeB);
    if (n2) nodes.push(n2);
    if (!nodes.length) return null;
    return <>{nodes}</>;
  }, [stickyBadgeW, stickyBadgeB, positions, boardWidth, orientation]);

  // Pedir evaluación a Stockfish cuando cambie el FEN
  const fenNow = chessRef.current.fen();
  // Limpiar flechas de ayuda cuando la posición cambie
  useEffect(() => { setHelpArrows([]); }, [fenNow]);
  // Fin de línea: no hay más jugadas de libro en la posición actual
  const noBookNow = React.useMemo(() => {
    if (!started) return false;
    try {
      const opts = inBookOptions(fenNow);
      return !opts || opts.length === 0;
    } catch {
      return false;
    }
  }, [started, fenNow, book.positions]);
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
    }, 500);
  };

  // Atajo de teclado: Flecha Izquierda => "Deshacer jugada del ordenador" (atrás 1)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return; // no interceptar cuando se escribe en campos
      }
      if (!started || isUndoing || !canForceNow) return;
      e.preventDefault();
      undoBlackReplayVariant();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [started, isUndoing, canForceNow]);

  // Atajo de teclado: H => "Mostrar jugada correcta" (peek + undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key || '').toLowerCase() !== 'h') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return; // no interceptar cuando se escribe en campos
      }
      if (!started || isUndoing || !isUsersTurnNow() || massMode) return;
      e.preventDefault();
      peekCorrectMove();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [started, isUndoing, massMode]);

  return (
    <div className="trainer">
      <div className="left-col">
        {bookSelector}
        <div className="moves-panel">
          <div className="panel-header">
            <h3 className="panel-title">Jugadas</h3>
            <div className="panel-status" title={evalTooltip} aria-live="polite" aria-busy={massRetrying}>
              {evalDisplay}
              {massMode && massRetrying && (
                <span className="dots dots-sm" role="status" aria-label="Esperando jugada de la masa">
                  <span className="dot" />
                  <span className="dot" />
                  <span className="dot" />
                </span>
              )}
            </div>
          </div>
          <ol className="moves-log">
            {logLines.map(line => (
              <li key={line.moveNumber}>
                <span className="move-number">{line.moveNumber}.</span>
                <span className="move-white">
                  {line.white ? (
                    <>
                      {line.white.san}
                      {line.white.pct != null && <span className="move-pct" onClick={() => editPct('w', line)} title="Editar porcentaje">({Math.round(line.white.pct)}%)</span>}
                      {line.white.comment && line.white.comment.trim() && (
                        <span className="move-comment">{sanitizeComment(line.white.comment)}</span>
                      )}
                    </>
                  ) : '...'}
                </span>
                <span className="move-black">
                  {line.black ? (
                    <>
                      {line.black.san}
                      {line.black.pct != null && <span className="move-pct" onClick={() => editPct('b', line)} title="Editar porcentaje">({Math.round(line.black.pct)}%)</span>}
                      {line.black.comment && line.black.comment.trim() && (
                        <span className="move-comment">{sanitizeComment(line.black.comment)}</span>
                      )}
                    </>
                  ) : ''}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="board-area">
        <div className="controls-col">
          <div className="controls-row">
            <button className="icon-button" title="Jugar con Blancas" onClick={() => reset('white')}>⚪</button>
            <button className="icon-button" title="Jugar con Negras" onClick={() => reset('black')}>⚫</button>
            <button className={`icon-button ${showArrows ? 'active' : ''}`} title="Mostrar/Ocultar flechas" onClick={() => setShowArrows(s => !s)}>➤</button>
            <button className="icon-button" title="Mostrar jugada correcta (mover y deshacer)" onClick={peekCorrectMove} disabled={!started || isUndoing || !isUsersTurnNow() || massMode}>✓</button>
            <button className={`icon-button ${massMode ? 'active' : ''}`} title="Jugar contra la masa (Explorer)" onClick={() => setMassMode(m => !m)}>👥</button>
            <button className="icon-button" title="Deshacer jugada del ordenador" onClick={undoBlackReplayVariant} disabled={!started || isUndoing || !canForceNow}>⟵</button>
            <button className="icon-button" title="Deshacer jugada completa" onClick={undoPair} disabled={!started || isUndoing}>⟸</button>
            <button className="icon-button" title="Reiniciar" onClick={() => { chessRef.current = new Chess(); setStarted(false); setStatus(''); setLogLines([]); setFailCount(0); setStickyBadgeW(null); setStickyBadgeB(null); rejectedRef.current = {}; force(x => x + 1); }}>⟲</button>
          </div>
        </div>
        <div className="board-container" style={{ width: boardWidth }}>
          <Chessboard
            position={chessRef.current.fen()}
            boardOrientation={orientation}
            onPieceDrop={onPieceDrop}
            customSquareStyles={squareStyles}
            customArrows={massMode ? [...helpArrows] : [...helpArrows, ...commentArrows]}
            boardWidth={boardWidth}
          />
          {nagBadgesEl}
          {noBookNow && !massMode && (
            <div
              className="board-overlay board-overlay--no-book"
              title="Fin de línea: no hay más jugadas en el libro"
            />
          )}
          {massMode && massEnded && (
            <div
              className="board-overlay board-overlay--no-book"
              title="Modo Masa finalizado: Explorer sin datos"
            />
          )}
          {promotionPrompt && (() => {
            const { to, from, options } = promotionPrompt;
            const anchor = squareTopLeft(to);
            const order: Array<{ p: 'q'|'r'|'b'|'n'; label: string; icon: string }> = [
              { p: 'q', label: 'Dama', icon: '♕' },
              { p: 'r', label: 'Torre', icon: '♖' },
              { p: 'b', label: 'Alfil', icon: '♗' },
              { p: 'n', label: 'Caballo', icon: '♘' },
            ];
            const handleChoose = (p: 'q'|'r'|'b'|'n') => {
              const uci = `${from}${to}${p}`;
              const matched = options.find(o => o.uci === uci) || options[0];
              const fenBefore2 = chessRef.current.fen();
              const keyBefore2 = fenKeyFromFull(fenBefore2);
              const mv = applyMoveUci(matched.uci);
              if (!mv) { setStatus('No se pudo aplicar la jugada.'); setPromotionPrompt(null); return; }
              const moveNum = fullmoveFromFen(fenBefore2);
              updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, undefined, matched.comment, { fenKey: keyBefore2, uci: matched.uci });
              setPromotionPrompt(null);
              setStatus('Tu jugada registrada.');
              force(x => x + 1);
              setTimeout(() => { if (!isUsersTurnNow()) computerMove(); }, 120);
            };
            return (
              <div className="promotion-chooser" style={{ left: anchor.x + 6, top: anchor.y + 6 }}>
                <div className="promotion-chooser-card">
                  {order.map(({ p, label, icon }) => {
                    const available = options.some(o => o.uci === `${from}${to}${p}`);
                    if (!available) return null;
                    return (
                      <button key={p} className="promotion-chooser-btn" onClick={() => handleChoose(p)} title={label}>
                        <span className="icon">{icon}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          {promotionPromptMass && (() => {
            const { to, from, promos } = promotionPromptMass;
            const anchor = squareTopLeft(to);
            const order: Array<{ p: 'q'|'r'|'b'|'n'; label: string; icon: string }> = [
              { p: 'q', label: 'Dama', icon: '♕' },
              { p: 'r', label: 'Torre', icon: '♖' },
              { p: 'b', label: 'Alfil', icon: '♗' },
              { p: 'n', label: 'Caballo', icon: '♘' },
            ];
            const handleChoose = (p: 'q'|'r'|'b'|'n') => {
              const uci = `${from}${to}${p}`;
              const fenBefore2 = chessRef.current.fen();
              const mv = applyMoveUci(uci);
              if (!mv) { setStatus('No se pudo aplicar la jugada.'); setPromotionPromptMass(null); return; }
              const moveNum = fullmoveFromFen(fenBefore2);
              updateLog(mv.color as 'w' | 'b', toSpanishSAN(mv.san), moveNum, undefined, undefined, undefined);
              setPromotionPromptMass(null);
              setStatus('Tu jugada registrada.');
              // Nueva jugada del usuario: limpiar panel de masa previo
              setMassPanel(null);
              force(x => x + 1);
              setTimeout(() => { if (!isUsersTurnNow()) computerMoveMass(); }, 120);
            };
            return (
              <div className="promotion-chooser" style={{ left: anchor.x + 6, top: anchor.y + 6 }}>
                <div className="promotion-chooser-card">
                  {order.map(({ p, label, icon }) => {
                    const available = promos.includes(p);
                    if (!available) return null;
                    return (
                      <button key={p} className="promotion-chooser-btn" onClick={() => handleChoose(p)} title={label}>
                        <span className="icon">{icon}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <div className="right-col">
        {massMode ? (
          <div className="comments-panel">
            <div className="panel-header">
              <h3 className="panel-title">Masa — Filtros</h3>
            </div>
            <div className="panel-content">
              <div className="mass-controls" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <label><strong>Base:</strong>{' '}
                  <select value={massOpts.dataset ?? 'lichess'} onChange={e => setMassOpts(o => ({ ...o, dataset: (e.target.value as 'lichess' | 'master') }))}>
                    <option value="lichess">Lichess</option>
                    <option value="master">Masters</option>
                  </select>
                </label>
                {(massOpts.dataset ?? 'lichess') !== 'master' && (
                  <>
                    <span><strong>Velocidades:</strong></span>
                    {(['bullet','blitz','rapid','classical'] as const).map(sp => (
                      <label key={sp} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="checkbox"
                          checked={!!(massOpts.speeds || []).includes(sp)}
                          onChange={() => setMassOpts(o => {
                            const curr = new Set(o.speeds || []);
                            if (curr.has(sp)) curr.delete(sp); else curr.add(sp);
                            return { ...o, speeds: Array.from(curr) as ('bullet'|'blitz'|'rapid'|'classical')[] };
                          })}
                        /> {sp}
                      </label>
                    ))}
                    <span><strong>Elo:</strong></span>
                    {[1600, 1800, 2000, 2200, 2500].map(r => (
                      <label key={r} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="checkbox"
                          checked={!!(massOpts.ratings || []).includes(r)}
                          onChange={() => setMassOpts(o => {
                            const curr = new Set(o.ratings || []);
                            if (curr.has(r)) curr.delete(r); else curr.add(r);
                            return { ...o, ratings: Array.from(curr) as number[] };
                          })}
                        /> {r}+
                      </label>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="comments-panel">
            <div className="panel-header">
              <h3 className="panel-title">Comentarios del Estudio</h3>
            </div>
            <div className="panel-content">
              {commentsPanelItems.length ? (
                <ul>
                  {commentsPanelItems.map((it, idx) => (
                    <li key={`${it.label}-${idx}`}>
                      <button className="small-icon-button" title="Editar comentario" onClick={() => editComment(it)}>✎</button>
                      <div className="comment-text">
                        <strong>{it.label} (J{it.moveNumber}, {it.san}):</strong> {it.text}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <span className="placeholder">—</span>}
            </div>
          </div>
        )}

        <div className="variants-panel">
          <div className="panel-header">
            {massMode ? (
              <h3 className="panel-title">Variantes (Masa) desde {massPanel?.fromSan || '...'}</h3>
            ) : (
              <h3 className="panel-title">Variantes desde {lastMoveMeta?.san || '...'}</h3>
            )}
          </div>
          <div className="panel-content">
            {massMode ? (
              massError ? (
                <div className="error-box" style={{ background: '#ffecec', border: '1px solid #f5c2c7', color: '#842029', padding: 12, borderRadius: 6 }}>
                  <div style={{ marginBottom: 8 }}><strong>Error:</strong> {massError}</div>
                  <button
                    className="icon-button"
                    onClick={async () => { if (massRetrying) return; await computerMoveMass(); }}
                    disabled={massRetrying || massEnded}
                    aria-busy={massRetrying}
                    title={massRetrying ? 'Reintentando…' : 'Reintentar'}
                  >
                    {massRetrying ? (
                      <span className="dots" role="status" aria-label="Reintentando">
                        <span className="dot" />
                        <span className="dot" />
                        <span className="dot" />
                      </span>
                    ) : 'Reintentar'}
                  </button>
                </div>
              ) : (
                massPanel && massPanel.items.length > 0 ? (
                  <>
                    {(massPanel.sourceInfo || massPanel.rInfo) && (
                      <div className="variants-meta" style={{ marginBottom: 8, color: '#666', fontSize: 12 }}>
                        {massPanel.sourceInfo && <div>{massPanel.sourceInfo}</div>}
                        {massPanel.rInfo && <div>{massPanel.rInfo}</div>}
                      </div>
                    )}
                    <ul>
                      {massPanel.items.map(v => (
                        <li key={v.uci}>
                          <div className="variant-info">
                            <span>{v.san}</span>
                          </div>
                          <div className="variant-pct">
                            <strong>{Math.round(v.pct)}%</strong>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <span className="placeholder">—</span>
              )
            ) : (
              variantsPanel && variantsPanel.items.length > 0 ? (
                <>
                  {trainerRollInfo && (
                    <div className="variants-meta" style={{ marginBottom: 6, color: '#666', fontSize: 12 }}>
                      {trainerRollInfo}
                    </div>
                  )}
                  <ul>
                    {variantsPanel.items.map(v => (
                      <li key={v.uci}>
                        <div className="variant-info">
                          <button className="small-icon-button" title="Forzar esta variante" onClick={() => forceVariant(variantsPanel.fenKey, v.uci)}>♟</button>
                          <span>{v.san}</span>
                        </div>
                        <div className="variant-pct">
                          <strong onClick={() => editVariantPct(variantsPanel.fenKey, v.uci)} title="Editar porcentaje">{Math.round(v.pct)}%</strong>
                        </div>
                      </li>
                    ))}
                    {variantsPanel.othersPct > 0 && (
                      <li className="variant-others">
                        <span>Otras</span>
                        <strong>{variantsPanel.othersPct}%</strong>
                      </li>
                    )}
                  </ul>

                  {trainerMassRef && trainerMassRef.items.length > 0 && (
                    <div className="trainer-mass-ref" style={{ marginTop: 12 }}>
                      {(trainerMassRef.sourceInfo) && (
                        <div className="variants-meta" style={{ marginBottom: 6, color: '#666', fontSize: 12 }}>
                          {trainerMassRef.sourceInfo}
                        </div>
                      )}
                      <ul>
                        {trainerMassRef.items.map(v => (
                          <li key={`ref-${v.uci}`}>
                            <div className="variant-info">
                              <span>{v.san}</span>
                            </div>
                            <div className="variant-pct">
                              <strong>{Math.round(v.pct)}%</strong>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : <span className="placeholder">—</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
