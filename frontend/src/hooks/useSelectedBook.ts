import { useEffect, useMemo, useState } from 'react';
import type { BookRow } from '../lib/book';

const DEFAULT_STORAGE_KEY = 'selectedBookId';

export function useSelectedBook(books: BookRow[], storageKey: string = DEFAULT_STORAGE_KEY) {
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved != null && saved !== '' && !Number.isNaN(Number(saved))) {
        setSelectedId(Number(saved));
      }
    } catch {
      // no-op (storage unavailable)
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      if (selectedId != null) localStorage.setItem(storageKey, String(selectedId));
      else localStorage.removeItem(storageKey);
    } catch {
      // no-op (storage unavailable)
    }
  }, [selectedId, storageKey]);

  useEffect(() => {
    if (!books.length) {
      if (selectedId != null) setSelectedId(null);
      return;
    }

    if (selectedId == null || !books.some((b) => b.id === selectedId)) {
      setSelectedId(books[0].id ?? null);
    }
  }, [books, selectedId]);

  const selected = useMemo(() => {
    if (selectedId == null) return null;
    return books.find((b) => b.id === selectedId) ?? null;
  }, [books, selectedId]);

  return { selectedId, setSelectedId, selected };
}
