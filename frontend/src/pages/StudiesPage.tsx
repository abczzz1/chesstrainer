import React, { useMemo, useRef, useState } from 'react';
import { BookSelector } from '../components/BookSelector';
import { ImportDebug } from '../components/ImportDebug';
import { deleteBook, addBook, deleteAllBooks } from '../lib/db';
import { parsePgnToBook } from '../lib/pgnImport';
import { exportBookToPgn } from '../lib/pgnExport';
import { parsePgnToBookWithLichess, ImportProgressEvent } from '../lib/lichessExplorer';
import { Modal } from '../components/Modal';
import { useBooks } from '../hooks/useBooks';
import { useSelectedBook } from '../hooks/useSelectedBook';

type PendingImport = {
  text: string;
  suggestedName: string;
};

type ImportUiProgress = {
  total: number;
  completed: number;
  enriched: number;
  noPositionData: number;
  maxDepthReached: number;
  noMatch: number;
  noCurrentMoves: number;
  errors: number;
  currentFen: string;
  status: string;
};

type ImportApiRunSummary = {
  bookName: string;
  total: number;
  fetchRequests: number;
  apiOk: number;
  retries: number;
  retryHttp: number;
  retryHttp429: number;
  retryHttp5xx: number;
  retryTimeout: number;
  retryNetwork: number;
  enriched: number;
  noPositionData: number;
  maxDepthReached: number;
  noMatch: number;
  noCurrentMoves: number;
  errors: number;
};

export function StudiesPage() {
  const { books, refresh } = useBooks();
  const { selectedId, setSelectedId, selected } = useSelectedBook(books);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);

  // Opciones de importación (Explorer)
  const [importWithExplorer, setImportWithExplorer] = useState(false);
  const [debugVisible, setDebugVisible] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const [debugSummary, setDebugSummary] = useState<{ total: number; enriched: number; noPositionData: number; maxDepthReached: number; noMatch: number; noCurrentMoves: number; errors: number } | null>(null);
  const [dataset, setDataset] = useState<'lichess' | 'master'>('lichess');
  const [speeds, setSpeeds] = useState<Array<'bullet' | 'blitz' | 'rapid' | 'classical'>>(['rapid', 'classical']);
  const [ratingsSel, setRatingsSel] = useState<number[]>([1800, 2000, 2200]);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false);
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);
  const [deleteAllConfirmInput, setDeleteAllConfirmInput] = useState('');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createNameInput, setCreateNameInput] = useState('Nuevo Estudio');
  const [createNameError, setCreateNameError] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importNameInput, setImportNameInput] = useState('');
  const [importNameError, setImportNameError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [importProgress, setImportProgress] = useState<ImportUiProgress | null>(null);
  const [importApiSummary, setImportApiSummary] = useState<ImportApiRunSummary | null>(null);
  const [errorModalMessage, setErrorModalMessage] = useState<string | null>(null);
  const toggleSpeed = (s: 'bullet' | 'blitz' | 'rapid' | 'classical') =>
    setSpeeds(prev => (prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]));
  const toggleRating = (r: number) =>
    setRatingsSel(prev => (prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]));

  const bookNames = useMemo(() => books.map(b => ({ id: b.id!, name: b.name })), [books]);

  const requestDelete = () => {
    if (selectedId == null) return;
    setDeleteModalOpen(true);
  };

  const openDeleteAllModal = () => {
    setDeleteAllConfirmInput('');
    setDeleteAllModalOpen(true);
  };

  const closeDeleteAllModal = () => {
    if (deleteAllBusy) return;
    setDeleteAllModalOpen(false);
    setDeleteAllConfirmInput('');
  };

  const confirmDeleteAll = async () => {
    const requiredText = 'BORRAR TODO';
    if (deleteAllConfirmInput.trim().toUpperCase() !== requiredText) return;
    try {
      setDeleteAllBusy(true);
      await deleteAllBooks();
      await refresh();
      setSelectedId(null);
      setDeleteAllModalOpen(false);
      setDeleteAllConfirmInput('');
    } catch (e: any) {
      setErrorModalMessage('Error al borrar todos los estudios: ' + (e?.message ?? String(e)));
    } finally {
      setDeleteAllBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (selectedId == null) return;
    try {
      setDeleteBusy(true);
      await deleteBook(selectedId);
      await refresh();
      setDeleteModalOpen(false);
    } catch (e: any) {
      setErrorModalMessage('Error al borrar estudio: ' + (e?.message ?? String(e)));
    } finally {
      setDeleteBusy(false);
    }
  };

  const openCreateModal = () => {
    setCreateNameInput('Nuevo Estudio');
    setCreateNameError(null);
    setCreateModalOpen(true);
  };

  const confirmCreate = async () => {
    const name = createNameInput.trim();
    if (!name) {
      setCreateNameError('El nombre no puede estar vacío.');
      return;
    }
    try {
      setCreateBusy(true);
      const id = await addBook({ name, positions: {}, createdAt: Date.now() });
      await refresh();
      setSelectedId(id);
      setCreateModalOpen(false);
    } catch (e: any) {
      setErrorModalMessage('Error al crear estudio: ' + (e?.message ?? String(e)));
    } finally {
      setCreateBusy(false);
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
      const suggested = (inferred || 'Libro importado').trim();
      setPendingImport({ text, suggestedName: suggested });
      setImportNameInput(suggested);
      setImportNameError(null);
      setImportModalOpen(true);
    } catch (err: any) {
      setErrorModalMessage('Error al leer el archivo: ' + (err?.message ?? String(err)));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetImportFlowState = () => {
    setImportModalOpen(false);
    setPendingImport(null);
    setImportNameError(null);
    setImportProgress(null);
    setDebugVisible(false);
  };

  const cancelImportProcess = () => {
    if (importBusy) {
      importAbortRef.current?.abort();
      setImportProgress(prev => prev ? { ...prev, status: 'Cancelando importación...' } : prev);
      return;
    }
    resetImportFlowState();
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    if (importBusy) return;
    const name = importNameInput.trim();
    if (!name) {
      setImportNameError('El nombre no puede estar vacío.');
      return;
    }

    const abortController = new AbortController();
    importAbortRef.current = abortController;

    try {
      setImportBusy(true);
      setImportApiSummary(null);
      let bookData;
      if (importWithExplorer) {
        setDebugLogs([]);
        setDebugSummary(null);
        const runSummary: ImportApiRunSummary = {
          bookName: name,
          total: 0,
          fetchRequests: 0,
          apiOk: 0,
          retries: 0,
          retryHttp: 0,
          retryHttp429: 0,
          retryHttp5xx: 0,
          retryTimeout: 0,
          retryNetwork: 0,
          enriched: 0,
          noPositionData: 0,
          maxDepthReached: 0,
          noMatch: 0,
          noCurrentMoves: 0,
          errors: 0,
        };
        setImportProgress({
          total: 0,
          completed: 0,
          enriched: 0,
          noPositionData: 0,
          maxDepthReached: 0,
          noMatch: 0,
          noCurrentMoves: 0,
          errors: 0,
          currentFen: '',
          status: 'Preparando enriquecimiento...',
        });
        const log = (s: string) => setDebugLogs(prev => [...prev, s]);
        const onProgress = (ev: ImportProgressEvent) => {
          if (ev.type === 'start') {
            runSummary.total = ev.total;
            log(`Inicio: ${ev.total} FEN`);
            setImportProgress(prev => ({
              total: ev.total,
              completed: prev?.completed ?? 0,
              enriched: prev?.enriched ?? 0,
              noPositionData: prev?.noPositionData ?? 0,
              maxDepthReached: prev?.maxDepthReached ?? 0,
              noMatch: prev?.noMatch ?? 0,
              noCurrentMoves: prev?.noCurrentMoves ?? 0,
              errors: prev?.errors ?? 0,
              currentFen: prev?.currentFen ?? '',
              status: `Preparando consultas (${ev.total} FEN)...`,
            }));
          }
          else if (ev.type === 'fetch') {
            runSummary.fetchRequests += 1;
            log(`[${ev.index + 1}/${ev.total}] Fetch: ${ev.fenKey} -> ${ev.url}`);
            setImportProgress(prev => {
              if (!prev) return prev;
              return {
                ...prev,
                total: ev.total,
                currentFen: ev.fenKey,
                status: `Consultando ${ev.index + 1}/${ev.total}...`,
              };
            });
          }
          else if (ev.type === 'retry') {
            runSummary.retries += 1;
            if (ev.reason === 'http') {
              runSummary.retryHttp += 1;
              if (ev.status === 429) runSummary.retryHttp429 += 1;
              else if ((ev.status ?? 0) >= 500) runSummary.retryHttp5xx += 1;
            } else if (ev.reason === 'timeout') {
              runSummary.retryTimeout += 1;
            } else {
              runSummary.retryNetwork += 1;
            }
            const statusText = ev.status ? ` status=${ev.status}` : '';
            log(`[${ev.index + 1}/${ev.total}] Reintento ${ev.attempt}/${ev.maxAttempts}: ${ev.fenKey} (motivo=${ev.reason}${statusText}, espera=${ev.delayMs}ms)`);
            setImportProgress(prev => {
              if (!prev) return prev;
              return {
                ...prev,
                currentFen: ev.fenKey,
                status: `Reintentando ${ev.index + 1}/${ev.total} (intento ${ev.attempt}/${ev.maxAttempts})...`,
              };
            });
          }
          else if (ev.type === 'api_ok') {
            runSummary.apiOk += 1;
            log(`[${ev.index + 1}/${ev.total}] API OK: ${ev.fenKey} (movs=${ev.apiMoves})`);
          }
          else if (ev.type === 'api_detail') {
            log(`  Detalle FEN: ${ev.fenKey}`);
            ev.moves.forEach((m) =>
              log(`    ${m.san} (${m.uci}) — W:${(m.pWhite*100).toFixed(1)}% D:${(m.pDraws*100).toFixed(1)}% B:${(m.pBlack*100).toFixed(1)}% (N=${m.total})`)
            );
          }
          else if (ev.type === 'api_skip') {
            const reasonLabel = ev.reason === 'api_error'
              ? 'error_api'
              : ev.reason === 'no_position_data'
                ? 'posicion_sin_datos'
                : ev.reason === 'max_depth_reached'
                  ? 'profundidad_maxima'
                  : ev.reason === 'no_match'
                    ? 'sin_coincidencia_libro'
                    : 'sin_jugadas_en_libro';
            if (ev.reason === 'api_error') runSummary.errors += 1;
            else if (ev.reason === 'no_position_data') runSummary.noPositionData += 1;
            else if (ev.reason === 'max_depth_reached') runSummary.maxDepthReached += 1;
            else if (ev.reason === 'no_match') runSummary.noMatch += 1;
            else runSummary.noCurrentMoves += 1;
            log(`[${ev.index + 1}/${ev.total}] Omitido: ${ev.fenKey} — motivo=${reasonLabel}`);
            setImportProgress(prev => {
              if (!prev) return prev;
              const completed = Math.min(Math.max(prev.total, ev.total), prev.completed + 1);
              const next = {
                ...prev,
                total: ev.total,
                completed,
                currentFen: ev.fenKey,
                status: `Procesadas ${completed}/${ev.total} FEN...`,
              };
              if (ev.reason === 'api_error') return { ...next, errors: prev.errors + 1 };
              if (ev.reason === 'no_position_data') return { ...next, noPositionData: prev.noPositionData + 1 };
              if (ev.reason === 'max_depth_reached') return { ...next, maxDepthReached: prev.maxDepthReached + 1 };
              if (ev.reason === 'no_match') return { ...next, noMatch: prev.noMatch + 1 };
              return {
                ...next,
                noCurrentMoves: prev.noCurrentMoves + 1,
              };
            });
          }
          else if (ev.type === 'merged') {
            runSummary.enriched += 1;
            log(`[${ev.index + 1}/${ev.total}] Mezclado: ${ev.fenKey} (coinciden=${ev.matched}, desconocidos=${ev.unknown})`);
            setImportProgress(prev => {
              if (!prev) return prev;
              const completed = Math.min(Math.max(prev.total, ev.total), prev.completed + 1);
              return {
                ...prev,
                total: ev.total,
                completed,
                enriched: prev.enriched + 1,
                currentFen: ev.fenKey,
                status: `Procesadas ${completed}/${ev.total} FEN...`,
              };
            });
          }
          else if (ev.type === 'summary') {
            runSummary.total = ev.total;
            runSummary.enriched = ev.enriched;
            runSummary.noPositionData = ev.noPositionData;
            runSummary.maxDepthReached = ev.maxDepthReached;
            runSummary.noMatch = ev.noMatch;
            runSummary.noCurrentMoves = ev.noCurrentMoves;
            runSummary.errors = ev.errors;
            log(`Resumen: total=${ev.total}, enriquecidos=${ev.enriched}, sin_datos=${ev.noPositionData}, prof_max=${ev.maxDepthReached}, sin_match=${ev.noMatch}, sin_jugadas=${ev.noCurrentMoves}, errores=${ev.errors}`);
            setDebugSummary({
              total: ev.total,
              enriched: ev.enriched,
              noPositionData: ev.noPositionData,
              maxDepthReached: ev.maxDepthReached,
              noMatch: ev.noMatch,
              noCurrentMoves: ev.noCurrentMoves,
              errors: ev.errors,
            });
            setImportProgress({
              total: ev.total,
              completed: ev.total,
              enriched: ev.enriched,
              noPositionData: ev.noPositionData,
              maxDepthReached: ev.maxDepthReached,
              noMatch: ev.noMatch,
              noCurrentMoves: ev.noCurrentMoves,
              errors: ev.errors,
              currentFen: '',
              status: 'Enriquecimiento completado.',
            });
          }
        };
        bookData = await parsePgnToBookWithLichess(pendingImport.text, name, {
          dataset,
          speeds: dataset === 'lichess' && speeds.length ? speeds : undefined,
          ratings: dataset === 'lichess' && ratingsSel.length ? ratingsSel : undefined,
          concurrency: 2,
          retryCount: 4,
          retryBaseDelayMs: 500,
          requestTimeoutMs: 15000,
          preserveUnknown: false,
          signal: abortController.signal,
          onProgress,
        });
        setImportApiSummary(runSummary);
      } else {
        setImportProgress(null);
        bookData = parsePgnToBook(pendingImport.text, name);
      }
      const id = await addBook(bookData);
      await refresh();
      setSelectedId(id);
      resetImportFlowState();
    } catch (err: any) {
      if (err instanceof Error && err.name === 'AbortError') {
        setDebugLogs(prev => [...prev, 'Importación cancelada por el usuario.']);
        resetImportFlowState();
        return;
      }
      setErrorModalMessage('Error al importar: ' + (err?.message ?? String(err)));
    } finally {
      setImportBusy(false);
      importAbortRef.current = null;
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
      setErrorModalMessage('Error al exportar: ' + (e?.message ?? String(e)));
    }
  };

  const selectedBookName = selected?.name || 'este libro';
  const deleteAllVerified = deleteAllConfirmInput.trim().toUpperCase() === 'BORRAR TODO';
  const progressTotal = importProgress?.total ?? 0;
  const progressCompleted = importProgress?.completed ?? 0;
  const progressPercent = progressTotal > 0
    ? Math.min(100, Math.round((progressCompleted / progressTotal) * 100))
    : 0;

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
                  <button onClick={openCreateModal} className="button-secondary">Crear estudio</button>
                </div>
              </section>

              <section className="card">
                <div className="card-header"><h3>Borrar estudio</h3></div>
                <div className="card-body">
                  <p className="muted">Seleccionado: {selected ? selected.name : 'Ninguno'}</p>
                  <button onClick={requestDelete} disabled={selectedId == null || books.length === 0} className="button-danger">Borrar seleccionado</button>
                  <button onClick={openDeleteAllModal} disabled={books.length === 0 || deleteAllBusy} className="button-secondary">Borrar todos los estudios</button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>

      {/* Inputs ocultos y modales */}
      <input ref={fileInputRef} type="file" accept=".pgn" style={{ display: 'none' }} onChange={onImportFile} />
      <ImportDebug visible={debugVisible} logs={debugLogs} summary={debugSummary} onClose={() => setDebugVisible(false)} />

      <Modal
        open={deleteModalOpen}
        title="Confirmar borrado"
        onClose={() => { if (!deleteBusy) setDeleteModalOpen(false); }}
        actions={(
          <>
            <button className="button-secondary" onClick={() => setDeleteModalOpen(false)} disabled={deleteBusy}>Cancelar</button>
            <button className="button-danger" onClick={() => { void confirmDelete(); }} disabled={deleteBusy}>Borrar</button>
          </>
        )}
      >
        <p>¿Seguro que quieres borrar "{selectedBookName}"? Esta acción no se puede deshacer.</p>
      </Modal>

      <Modal
        open={deleteAllModalOpen}
        title="Borrar todos los estudios"
        onClose={closeDeleteAllModal}
        actions={(
          <>
            <button className="button-secondary" onClick={closeDeleteAllModal} disabled={deleteAllBusy}>Cancelar</button>
            <button className="button-danger" onClick={() => { void confirmDeleteAll(); }} disabled={!deleteAllVerified || deleteAllBusy}>Borrar todo</button>
          </>
        )}
      >
        <p>Esta acción eliminará todos los estudios guardados y no se puede deshacer.</p>
        <p className="muted">Para confirmar, escribe exactamente <strong>BORRAR TODO</strong>:</p>
        <input
          className="app-modal-input"
          type="text"
          value={deleteAllConfirmInput}
          onChange={(ev) => setDeleteAllConfirmInput(ev.target.value)}
          maxLength={32}
          autoFocus
        />
      </Modal>

      <Modal
        open={createModalOpen}
        title="Crear estudio"
        onClose={() => { if (!createBusy) setCreateModalOpen(false); }}
        actions={(
          <>
            <button className="button-secondary" onClick={() => setCreateModalOpen(false)} disabled={createBusy}>Cancelar</button>
            <button className="button-primary" onClick={() => { void confirmCreate(); }} disabled={createBusy}>Crear</button>
          </>
        )}
      >
        <label className="app-modal-field">
          <span>Nombre del estudio</span>
          <input
            className="app-modal-input"
            type="text"
            value={createNameInput}
            onChange={(ev) => {
              setCreateNameInput(ev.target.value);
              if (createNameError) setCreateNameError(null);
            }}
            maxLength={80}
            autoFocus
          />
        </label>
        {createNameError && <p className="app-modal-error">{createNameError}</p>}
      </Modal>

      <Modal
        open={importModalOpen}
        title="Importar libro"
        onClose={() => {
          cancelImportProcess();
        }}
        actions={(
          <>
            <button
              className="button-secondary"
              onClick={() => {
                cancelImportProcess();
              }}
            >
              {importBusy ? 'Cancelar proceso' : 'Cancelar'}
            </button>
            <button className="button-primary" onClick={() => { void confirmImport(); }} disabled={importBusy}>
              {importBusy ? 'Importando...' : 'Importar'}
            </button>
          </>
        )}
      >
        {importWithExplorer && (
          <button
            className="button-secondary"
            type="button"
            onClick={() => setDebugVisible(v => !v)}
            disabled={importBusy && debugLogs.length === 0}
          >
            {debugVisible ? 'Ocultar detalle técnico' : 'Ver detalle técnico'}
          </button>
        )}
        {importBusy && importWithExplorer && importProgress && (
          <div className="import-progress-card" role="status" aria-live="polite">
            <div className="import-progress-title">
              <span className="btn-spinner" aria-hidden="true" />
              <strong>Enriqueciendo con Lichess Explorer...</strong>
            </div>
            <p className="muted import-progress-status">{importProgress.status}</p>
            <div className="import-progress-track" aria-hidden="true">
              <div className="import-progress-fill" style={{ width: `${progressPercent}%` }} />
            </div>
            <p className="muted import-progress-meta">
              {progressCompleted}/{progressTotal || '?'} FEN · FEN existente en Lichess: {importProgress.enriched} · FEN no existente en Lichess: {importProgress.noPositionData} · Profundidad máx. alcanzada: {importProgress.maxDepthReached}
            </p>
            <p className="muted import-progress-meta">
              FEN existente en Lichess pero con movimientos que no están en el PGN Local: {importProgress.noMatch}
            </p>
            <p className="muted import-progress-meta">
              Errores API: {importProgress.errors} · FEN local sin jugadas (sin consulta API): {importProgress.noCurrentMoves}
            </p>
            {importProgress.currentFen && <p className="muted import-progress-fen">FEN actual: {importProgress.currentFen}</p>}
          </div>
        )}
        <p className="muted">Sugerencia detectada: <strong>{pendingImport?.suggestedName || 'Libro importado'}</strong></p>
        <label className="app-modal-field">
          <span>Nombre del libro</span>
          <input
            className="app-modal-input"
            type="text"
            value={importNameInput}
            onChange={(ev) => {
              setImportNameInput(ev.target.value);
              if (importNameError) setImportNameError(null);
            }}
            maxLength={120}
            disabled={importBusy}
            autoFocus
          />
        </label>
        {importNameError && <p className="app-modal-error">{importNameError}</p>}
      </Modal>

      <Modal
        open={!!importApiSummary}
        title="Resumen final de importación"
        actions={<button className="button-primary" onClick={() => setImportApiSummary(null)}>Aceptar</button>}
      >
        {importApiSummary && (
          <>
            <div className="import-summary-block">
              <p className="import-summary-subtitle">Libro importado</p>
              <p className="muted">{importApiSummary.bookName}</p>
            </div>
            <div className="import-summary-block">
              <p className="import-summary-subtitle">Operaciones de petición a la API</p>
              <ul className="import-summary-list muted">
                <li>FEN procesadas: {importApiSummary.total}</li>
                <li>Peticiones lanzadas: {importApiSummary.fetchRequests}</li>
                <li>Respuestas válidas (API OK): {importApiSummary.apiOk}</li>
                <li>Reintentos totales: {importApiSummary.retries}</li>
                <li>Reintentos HTTP: {importApiSummary.retryHttp} (429: {importApiSummary.retryHttp429}, 5xx: {importApiSummary.retryHttp5xx})</li>
                <li>Reintentos por timeout: {importApiSummary.retryTimeout}</li>
                <li>Reintentos por red: {importApiSummary.retryNetwork}</li>
              </ul>
            </div>
            <div className="import-summary-block">
              <p className="import-summary-subtitle">Resultado del enriquecimiento</p>
              <ul className="import-summary-list muted">
                <li>1) FEN existente en Lichess: {importApiSummary.enriched}</li>
                <li>2) FEN existente en Lichess pero con movimientos que no están en el PGN Local: {importApiSummary.noMatch}</li>
                <li>3) FEN no existente en Lichess: {importApiSummary.noPositionData}</li>
                <li>4) Profundidad máx. alcanzada: {importApiSummary.maxDepthReached}</li>
                <li>Errores API: {importApiSummary.errors}</li>
                <li>FEN local sin jugadas (sin consulta API): {importApiSummary.noCurrentMoves}</li>
              </ul>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={!!errorModalMessage}
        title="Error"
        onClose={() => setErrorModalMessage(null)}
        actions={<button className="button-primary" onClick={() => setErrorModalMessage(null)}>Cerrar</button>}
      >
        <p>{errorModalMessage}</p>
      </Modal>
    </div>
  );
}
