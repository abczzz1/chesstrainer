import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookSelector } from '../components/BookSelector';
import { ChessTrainerBoard } from '../components/ChessBoard';
import { useBooks } from '../hooks/useBooks';
import { useSelectedBook } from '../hooks/useSelectedBook';

export function TrainerPage() {
  const { books } = useBooks();
  const { selectedId, setSelectedId, selected } = useSelectedBook(books);

  const bookNames = useMemo(() => books.map(b => ({ id: b.id!, name: b.name })), [books]);

  return (
    <>
      <div className="main-container">
        {selected ? (
          <main className="content content-scroll">
            <div className="trainer-shell">
              <ChessTrainerBoard
                book={selected}
                bookSelector={<BookSelector books={bookNames} selectedId={selectedId} onChange={setSelectedId} />}
              />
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
