import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookSelector } from '../components/BookSelector';
import { ImportDebug } from '../components/ImportDebug';
import { listBooks, getBook, deleteBook, addBook, BookRow } from '../lib/db';
import { parsePgnToBook } from '../lib/pgnImport';
import { exportBookToPgn } from '../lib/pgnExport';
import { parsePgnToBookWithLichess, ImportProgressEvent } from '../lib/lichessExplorer';

export function StudiesPage() {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<BookRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Opciones de importación (Explorer)
  const [importWithExplorer, setImportWithExplorer] = useState(false);
  const [debugVisible, setDebugVisible] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const [debugSummary, setDebugSummary] = useState<{ total: number; enriched: number; unchanged: number; errors: number } | null>(null);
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

  // Restaurar selección persistida al montar
  useEffect(() => {
    const saved = localStorage.getItem('selectedBookId');
    if (saved != null && saved !== '' && !Number.isNaN(Number(saved))) {
      setSelectedId(Number(saved));
    }
  }, []);

  // Sincronizar selectedId en localStorage
  useEffect(() => {
    if (selectedId != null) localStorage.setItem('selectedBookId', String(selectedId));
    else localStorage.removeItem('selectedBookId');
  }, [selectedId]);

  useEffect(() => { refresh(); }, []);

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

  const handleCreate = async () => {
    const name = window.prompt('Nombre del estudio', 'Nuevo Estudio')?.trim();
    if (!name) return;
    try {
      const id = await addBook({ name, positions: {}, createdAt: Date.now() });
      await refresh();
      setSelectedId(id);
    } catch (e: any) {
      alert('Error al crear estudio: ' + (e?.message ?? String(e)));
    }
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
    <div className="main-container">
      <main className="content content-scroll">
        <div className="studies-layout">
          <div className="trainer-topbar">
            <BookSelector books={bookNames} selectedId={selectedId} onChange={setSelectedId} />
          </div>

          <div className="studies-rows">
            {/* Fila 1: Importación (ocupa toda la fila) */}
            <div className="studies-row">
              <section className="card card-wide">
                <div className="card-header"><h3>Importar PGN</h3></div>
                <div className="card-body">
                  <button onClick={triggerImport} className="button-primary">Seleccionar archivo PGN</button>
                  <label className="checkbox-label">
                    <input type="checkbox" checked={importWithExplorer} onChange={(e) => setImportWithExplorer(e.target.checked)} />
                    Enriquecer con Lichess
                  </label>
                  <div className={`import-options grid ${!importWithExplorer ? 'disabled' : ''}`}>
                    <div className="option-group">
                      <label>Dataset:</label>
                      <div className="radio-group">
                        <label><input type="radio" name="ds" value="lichess" checked={dataset === 'lichess'} onChange={() => setDataset('lichess')} /> Lichess</label>
                        <label><input type="radio" name="ds" value="master" checked={dataset === 'master'} onChange={() => setDataset('master')} /> Master</label>
                      </div>
                    </div>
                    <div className="option-group">
                      <label>Velocidades:</label>
                      <div className="checkbox-group">
                        {(['bullet','blitz','rapid','classical'] as const).map(s => (
                          <label key={s}><input type="checkbox" checked={speeds.includes(s)} onChange={() => toggleSpeed(s)} disabled={dataset !== 'lichess'} /> {s}</label>
                        ))}
                      </div>
                    </div>
                    <div className="option-group">
                      <label>ELO:</label>
                      <div className="checkbox-group">
                        {[1800, 2000, 2200, 2400].map(r => (
                          <label key={r}><input type="checkbox" checked={ratingsSel.includes(r)} onChange={() => toggleRating(r)} disabled={dataset !== 'lichess'} /> {r}</label>
                        ))}
                      </div>
                    </div>
                  </div>
                  <p className="muted">Selecciona un .pgn y, si quieres, enriquece con Lichess Explorer.</p>
                </div>
              </section>
            </div>

            {/* Fila 2: Exportar | Crear | Borrar (cada uno en su columna) */}
            <div className="studies-row grid">
              <section className="card">
                <div className="card-header"><h3>Exportar PGN</h3></div>
                <div className="card-body">
                  <p className="muted">Estudio seleccionado: {selected ? selected.name : 'Ninguno'}</p>
                  <button onClick={handleExport} disabled={!selected} className="button-secondary">Exportar PGN</button>
                </div>
              </section>

              <section className="card">
                <div className="card-header"><h3>Crear estudio</h3></div>
                <div className="card-body">
                  <button onClick={handleCreate} className="button-secondary">Crear estudio</button>
                </div>
              </section>

              <section className="card">
                <div className="card-header"><h3>Borrar estudio</h3></div>
                <div className="card-body">
                  <p className="muted">Seleccionado: {selected ? selected.name : 'Ninguno'}</p>
                  <button onClick={handleDelete} disabled={selectedId == null || books.length === 0} className="button-danger">Borrar seleccionado</button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>

      {/* Inputs ocultos y modales */}
      <input ref={fileInputRef} type="file" accept=".pgn" style={{ display: 'none' }} onChange={onImportFile} />
      <ImportDebug visible={debugVisible} logs={debugLogs} summary={debugSummary} onClose={() => setDebugVisible(false)} />
    </div>
  );
}
