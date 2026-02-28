import Dexie, { Table } from 'dexie';
import { BookRow } from './book';

class ChessDB extends Dexie {
  books!: Table<BookRow, number>;

  constructor() {
    super('chess_trainer_db');
    this.version(1).stores({
      books: '++id,name,createdAt'
    });
  }
}

const db = new ChessDB();

export async function updateBook(book: BookRow): Promise<number> {
  if (book.id == null) throw new Error('updateBook: book.id es requerido');
  return await db.books.put(book);
}

export async function addBook(book: Omit<BookRow, 'id'>): Promise<number> {
  return await db.books.add(book as BookRow);
}

export async function listBooks(): Promise<BookRow[]> {
  return await db.books.orderBy('createdAt').toArray();
}

export async function getBook(id: number): Promise<BookRow | undefined> {
  return await db.books.get(id);
}

export async function deleteBook(id: number): Promise<void> {
  await db.books.delete(id);
}

export async function deleteAllBooks(): Promise<void> {
  await db.books.clear();
}

export type { BookRow };
