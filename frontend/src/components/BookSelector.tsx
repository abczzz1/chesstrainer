import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface BookOption { id: number; name: string }

export function BookSelector({ books, selectedId, onChange, onCreate }: {
  books: BookOption[];
  selectedId: number | null;
  onChange: (id: number | null) => void;
  onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();
  const selectedIndex = useMemo(() => books.findIndex(b => b.id === selectedId), [books, selectedId]);
  const currentName = useMemo(() => {
    const found = books.find(b => b.id === selectedId);
    return found?.name ?? '(sin libro)';
  }, [books, selectedId]);

  const closeDropdown = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => toggleRef.current?.focus(), 0);
    }
  };

  const moveActive = (delta: number) => {
    if (books.length === 0) return;
    setActiveIndex((prev) => {
      const base = prev < 0 ? (selectedIndex >= 0 ? selectedIndex : 0) : prev;
      return (base + delta + books.length) % books.length;
    });
  };

  const selectIndex = (index: number) => {
    const opt = books[index];
    if (!opt) return;
    onChange(opt.id);
    closeDropdown(true);
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) closeDropdown(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    if (books.length === 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, books, selectedIndex]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen((o) => !o);
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      closeDropdown(true);
    }
  };

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      closeDropdown(false);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown(true);
      return;
    }
    if (books.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(books.length - 1);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const idx = activeIndex >= 0 ? activeIndex : 0;
      selectIndex(idx);
    }
  };

  return (
    <div className="book-selector" ref={ref}>
      <div className="current-study" title={currentName} aria-live="polite">
        <button
          ref={toggleRef}
          type="button"
          className="round-icon-button"
          aria-label="Cambiar estudio"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          data-tooltip="Cambiar estudio"
          onClick={() => setOpen(o => !o)}
          onKeyDown={onTriggerKeyDown}
        >
          ▾
        </button>
        <button
          type="button"
          className="current-study-title current-study-toggle"
          onClick={() => setOpen(o => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-label={`Estudio actual: ${currentName}. Abrir selector de estudios`}
          onKeyDown={onTriggerKeyDown}
          title={currentName}
        >
          {currentName}
        </button>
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
        <div
          id={listboxId}
          className="dropdown-menu"
          role="listbox"
          aria-label="Lista de estudios"
          onKeyDown={onListKeyDown}
        >
          {books.length === 0 && (
            <div className="dropdown-item disabled" role="option" aria-disabled="true" aria-selected="false">
              (sin libros)
            </div>
          )}
          {books.map((b, idx) => (
            <button
              key={b.id}
              id={`${listboxId}-option-${b.id}`}
              ref={(el) => { optionRefs.current[idx] = el; }}
              type="button"
              className={`dropdown-item ${selectedId === b.id ? 'selected' : ''} ${activeIndex === idx ? 'active' : ''}`}
              onClick={() => selectIndex(idx)}
              onMouseEnter={() => setActiveIndex(idx)}
              role="option"
              aria-selected={selectedId === b.id}
              tabIndex={activeIndex === idx ? 0 : -1}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
