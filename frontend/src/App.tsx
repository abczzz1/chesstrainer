import React, { useEffect, useMemo, useRef, useState } from 'react';
import { listBooks, getBook, deleteBook, addBook, BookRow } from './lib/db';
import { BookSelector } from './components/BookSelector';
import { ChessTrainerBoard } from './components/ChessBoard';
import { parsePgnToBook } from './lib/pgnImport';
import { exportBookToPgn } from './lib/pgnExport';

function App() {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<BookRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
      const bookData = parsePgnToBook(text, name.trim());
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
    </div>
  );
}

export default App;
