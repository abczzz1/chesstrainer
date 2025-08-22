import React from 'react';

export interface BookOption { id: number; name: string }

export function BookSelector({ books, selectedId, onChange }: {
  books: BookOption[];
  selectedId: number | null;
  onChange: (id: number | null) => void;
}) {
  return (
    <div className="book-selector">
      <label>
        Libro:
        <select
          value={selectedId ?? ''}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        >
          {books.length === 0 && <option value="">(sin libros)</option>}
          {books.map(b => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
