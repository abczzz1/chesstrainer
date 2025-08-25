import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { listBooks, getBook, BookRow } from '../lib/db';
import { BookSelector } from '../components/BookSelector';
import { ChessTrainerBoard } from '../components/ChessBoard';

export function TrainerPage() {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<BookRow | null>(null);

  const refresh = async () => {
    const list = await listBooks();
    setBooks(list);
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

  // Mantener selectedId apuntando a un libro válido
  useEffect(() => {
    if (!books.length) {
      if (selectedId != null) setSelectedId(null);
      return;
    }
    if (selectedId == null) {
      setSelectedId(books[0].id!);
      return;
    }
    if (!books.some(b => b.id === selectedId)) {
      setSelectedId(books[0].id!);
    }
  }, [books, selectedId]);

  // Cargar el libro seleccionado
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

  return (
    <>
      <div className="main-container">
        {selected ? (
          <main className="content">
            <div className="trainer-shell">
              <div className="trainer-topbar">
                <BookSelector books={bookNames} selectedId={selectedId} onChange={setSelectedId} />
              </div>
              <ChessTrainerBoard book={selected} />
            </div>
          </main>
        ) : (
          <div className="empty-state">
            <div className="empty-content">
              <span className="empty-icon">♞</span>
              <h2>No hay libros cargados</h2>
              <p>Ve a Gestión de Estudios para importar un PGN o crear un estudio.</p>
              <Link to="/estudios" className="button-primary">Ir a Gestión de Estudios</Link>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
