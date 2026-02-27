import { useCallback, useEffect, useState } from 'react';
import { listBooks } from '../lib/db';
import type { BookRow } from '../lib/book';

export function useBooks() {
  const [books, setBooks] = useState<BookRow[]>([]);

  const refresh = useCallback(async (): Promise<BookRow[]> => {
    const list = await listBooks();
    setBooks(list);
    return list;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { books, refresh };
}
