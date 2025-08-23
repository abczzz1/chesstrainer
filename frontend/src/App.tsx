import React, { useEffect, useMemo, useRef, useState } from 'react';
import { listBooks, getBook, deleteBook, addBook, BookRow } from './lib/db';
import { BookSelector } from './components/BookSelector';
import { ChessTrainerBoard } from './components/ChessBoard';
import { parsePgnToBook } from './lib/pgnImport';
import { exportBookToPgn } from './lib/pgnExport';
import { parsePgnToBookWithLichess, ImportProgressEvent } from './lib/lichessExplorer';
import { ImportDebug } from './components/ImportDebug';

function App() {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<BookRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importWithExplorer, setImportWithExplorer] = useState(false);
  const [debugVisible, setDebugVisible] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const [debugSummary, setDebugSummary] = useState<{ total: number; enriched: number; unchanged: number; errors: number } | null>(null);
  // Opciones de importación (Explorer)
  const [dataset, setDataset] = useState<'lichess' | 'master'>('lichess');
  const [speeds, setSpeeds] = useState<Array<'bullet' | 'blitz' | 'rapid' | 'classical'>>(['rapid', 'classical']);
  const [ratingsSel, setRatingsSel] = useState<number[]>([1800, 2000, 2200]);
  const toggleSpeed = (s: 'bullet' | 'blitz' | 'rapid' | 'classical') =>
    setSpeeds(prev => (prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]));
  const toggleRating = (r: number) =>
    setRatingsSel(prev => (prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]));

  const refresh = async () => {
    const list = await listBooks();
    setBooks(list);
    if (list.length && selectedId == null) {
      setSelectedId(list[0].id!);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    (async () => {
      if (selectedId != null) {
        const b = await getBook(selectedId);
        setSelected(b ?? null);
      } else {
        setSelected(null);
      }
    })();
  }, [selectedId]);

  const onImported = async (id: number) => {
    await refresh();
    setSelectedId(id);
  };

  const bookNames = useMemo(() => books.map(b => ({ id: b.id!, name: b.name })), [books]);

  const handleDelete = async () => {
    if (selectedId == null) return;
    const current = books.find(b => b.id === selectedId);
    const name = current?.name || 'este libro';
    const ok = window.confirm(`¿Seguro que quieres borrar "${name}"? Esta acción no se puede deshacer.`);
    if (!ok) return;
    await deleteBook(selectedId);
    const list = await listBooks();
    setBooks(list);
    setSelectedId(list.length ? list[0].id! : null);
  };

  const triggerImport = () => fileInputRef.current?.click();

  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const text = await f.text();
      let inferred = '';
      const m = /\[(?:StudyName|Event|Opening)\s+"([^"]+)"\]/.exec(text);
      if (m) inferred = m[1];
      if (!inferred) {
        const nm = f.name.replace(/\.[^.]+$/, '');
        inferred = nm;
      }
      const name = window.prompt('Nombre del libro', inferred) || inferred || 'Libro importado';
      let bookData;
      if (importWithExplorer) {
        setDebugLogs([]);
        setDebugSummary(null);
        setDebugVisible(true);
        const log = (s: string) => setDebugLogs(prev => [...prev, s]);
        const onProgress = (ev: ImportProgressEvent) => {
          if (ev.type === 'start') log(`Inicio: ${ev.total} FEN`);
          else if (ev.type === 'fetch') log(`[${ev.index + 1}/${ev.total}] Fetch: ${ev.fenKey} -> ${ev.url}`);
          else if (ev.type === 'api_ok') log(`[${ev.index + 1}/${ev.total}] API OK: ${ev.fenKey} (movs=${ev.apiMoves})`);
          else if (ev.type === 'api_detail') {
            log(`  Detalle FEN: ${ev.fenKey}`);
            ev.moves.forEach((m) =>
              log(`    ${m.san} (${m.uci}) — W:${(m.pWhite*100).toFixed(1)}% D:${(m.pDraws*100).toFixed(1)}% B:${(m.pBlack*100).toFixed(1)}% (N=${m.total})`)
            );
          }
          else if (ev.type === 'api_skip') log(`[${ev.index + 1}/${ev.total}] Omitido: ${ev.fenKey} — motivo=${ev.reason}`);
          else if (ev.type === 'merged') log(`[${ev.index + 1}/${ev.total}] Mezclado: ${ev.fenKey} (coinciden=${ev.matched}, desconocidos=${ev.unknown})`);
          else if (ev.type === 'summary') { log(`Resumen: total=${ev.total}, enriquecidos=${ev.enriched}, sin_cambios=${ev.unchanged}, errores=${ev.errors}`); setDebugSummary({ total: ev.total, enriched: ev.enriched, unchanged: ev.unchanged, errors: ev.errors }); }
        };
        bookData = await parsePgnToBookWithLichess(text, name.trim(), {
          dataset,
          // Para 'lichess', si el usuario no marca nada, la librería usa por defecto ['rapid','classical']
          speeds: dataset === 'lichess' && speeds.length ? speeds : undefined,
          ratings: dataset === 'lichess' && ratingsSel.length ? ratingsSel : undefined,
          concurrency: 4,
          preserveUnknown: false,
          onProgress,
        });
      } else {
        bookData = parsePgnToBook(text, name.trim());
      }
      const id = await addBook(bookData);
      await refresh();
      setSelectedId(id);
    } catch (err: any) {
      alert('Error al importar: ' + (err?.message ?? String(err)));
    } finally {
      // permitir re-seleccionar el mismo archivo
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExport = () => {
    if (!selected) return;
    try {
      const pgn = exportBookToPgn(selected);
      const blob = new Blob([pgn], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      const safe = (selected.name || 'libro').replace(/[^\w\-\.\u00C0-\u017F]+/g, '_');
      a.href = URL.createObjectURL(blob);
      a.download = `${safe}.pgn`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    } catch (e: any) {
      alert('Error al exportar: ' + (e?.message ?? String(e)));
    }
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          Entrenador de Ajedrez{selected ? ` — ${selected.name}` : ''}
        </h1>
      </header>
      <section className="toolbar">
        <BookSelector
          books={bookNames}
          selectedId={selectedId}
          onChange={setSelectedId}
        />
        {/* Import/Export/Delete como iconos */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pgn,.PGN,text/plain"
          style={{ display: 'none' }}
          onChange={onImportFile}
        />
        <button
          title="Importar estudio (.pgn)"
          aria-label="Importar estudio"
          onClick={triggerImport}
          style={{ width: 36, height: 36, fontSize: 18, marginLeft: 8 }}
        >📥</button>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={importWithExplorer}
            onChange={(e) => setImportWithExplorer(e.target.checked)}
          />
          <span>Importar porcentajes?</span>
        </label>
        {/* Controles de opciones de importación */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginLeft: 10, flexWrap: 'wrap' }}>
          {/* Dataset */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <strong>Dataset:</strong>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="radio"
                name="ds"
                value="lichess"
                checked={dataset === 'lichess'}
                onChange={() => setDataset('lichess')}
                disabled={!importWithExplorer}
              /> lichess
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="radio"
                name="ds"
                value="master"
                checked={dataset === 'master'}
                onChange={() => setDataset('master')}
                disabled={!importWithExplorer}
              /> master
            </label>
          </div>
          {/* Velocidades (sólo lichess) */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <strong>Velocidades:</strong>
            {(['bullet','blitz','rapid','classical'] as const).map(s => (
              <label key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={speeds.includes(s)}
                  onChange={() => toggleSpeed(s)}
                  disabled={!importWithExplorer || dataset !== 'lichess'}
                /> {s}
              </label>
            ))}
          </div>
          {/* Ratings (sólo lichess) */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <strong>ELO:</strong>
            {[1800, 2000, 2200, 2400].map(r => (
              <label key={r} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={ratingsSel.includes(r)}
                  onChange={() => toggleRating(r)}
                  disabled={!importWithExplorer || dataset !== 'lichess'}
                /> {r}
              </label>
            ))}
          </div>
        </div>
        <button
          title="Exportar estudio a PGN"
          aria-label="Exportar estudio"
          onClick={handleExport}
          disabled={!selected}
          style={{ width: 36, height: 36, fontSize: 18, marginLeft: 4 }}
        >📤</button>
        <button
          title="Borrar estudio"
          aria-label="Borrar estudio"
          onClick={handleDelete}
          disabled={selectedId == null || books.length === 0}
          style={{ width: 36, height: 36, fontSize: 18, marginLeft: 4 }}
        >🗑️</button>
      </section>

      <main className="content">
        {selected ? (
          <ChessTrainerBoard book={selected} />
        ) : (
          <div className="empty">Importa un PGN para empezar.</div>
        )}
      </main>
      <ImportDebug visible={debugVisible} logs={debugLogs} summary={debugSummary} onClose={() => setDebugVisible(false)} />
    </div>
  );
}

export default App;
