import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface BookOption { id: number; name: string }

export function BookSelector({ books, selectedId, onChange, onCreate }: {
  books: BookOption[];
  selectedId: number | null;
  onChange: (id: number | null) => void;
  onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const currentName = useMemo(() => {
    const found = books.find(b => b.id === selectedId);
    return found?.name ?? '(sin libro)';
  }, [books, selectedId]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="book-selector" ref={ref}>
      <div className="current-study" title={currentName} aria-live="polite">
        <button
          type="button"
          className="round-icon-button"
          aria-label="Cambiar estudio"
          data-tooltip="Cambiar estudio"
          onClick={() => setOpen(o => !o)}
        >
          ▾
        </button>
        <span
          className="current-study-title"
          onClick={() => setOpen(o => !o)}
          role="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          title={currentName}
        >
          {currentName}
        </span>
        {onCreate && (
          <button
            type="button"
            className="round-icon-button"
            aria-label="Nuevo estudio"
            data-tooltip="Nuevo estudio"
            onClick={onCreate}
          >
            ＋
          </button>
        )}
      </div>

      {open && (
        <div className="dropdown-menu" role="menu">
          {books.length === 0 && (
            <div className="dropdown-item disabled" aria-disabled>
              (sin libros)
            </div>
          )}
          {books.map(b => (
            <button
              key={b.id}
              className={`dropdown-item ${selectedId === b.id ? 'selected' : ''}`}
              onClick={() => { onChange(b.id); setOpen(false); }}
              role="menuitem"
            >
              {b.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
