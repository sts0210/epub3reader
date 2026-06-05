import { openDB } from "idb";
import type { DBSchema } from "idb";
import { useState, useEffect, useCallback } from "react";
import { writeEpub, readEpub, deleteEpub } from "../lib/opfs";

/** Metadata stored in IndexedDB — no binary data. */
export interface BookRecord {
  id: string;
  title: string;
  author?: string;
  coverDataUrl?: string;  // small base64 thumbnail
  addedAt: number;
  sizeBytes: number;
}

export interface PositionRecord {
  bookId: string;
  chapterId: string;
  cfi?: string;
  audioTime: number;
  speed?: number;
  savedAt: number;
}

interface LibraryDB extends DBSchema {
  books: { key: string; value: BookRecord };
  positions: { key: string; value: PositionRecord };
}

async function getDB() {
  return openDB<LibraryDB>("epub-library", 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore("books", { keyPath: "id" });
        db.createObjectStore("positions", { keyPath: "bookId" });
      }
      // v2: books store no longer holds binary data — no schema change needed,
      // but existing rows with `data` fields will simply be ignored by the new code.
    },
  });
}

export function useLibrary() {
  const [books, setBooks] = useState<BookRecord[]>([]);
  const [importProgress, setImportProgress] = useState<number | null>(null);

  const reload = useCallback(async () => {
    const db = await getDB();
    setBooks(await db.getAll("books"));
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const addBook = useCallback(async (file: File): Promise<string> => {
    const id = `book_${Date.now()}`;
    setImportProgress(0);

    // Write to OPFS — stream-based, no full RAM load
    await writeEpub(id, file);
    setImportProgress(80);

    // Extract title from filename as a quick default
    const title = file.name.replace(/\.epub$/i, "");

    const record: BookRecord = {
      id,
      title,
      addedAt: Date.now(),
      sizeBytes: file.size,
    };

    const db = await getDB();
    await db.put("books", record);
    setImportProgress(100);
    await reload();
    setImportProgress(null);
    return id;
  }, [reload]);

  const removeBook = useCallback(async (id: string) => {
    const db = await getDB();
    await db.delete("books", id);
    await db.delete("positions", id);
    await deleteEpub(id);
    await reload();
  }, [reload]);

  /** Returns a File object backed by OPFS — no full RAM load. */
  const getBook = useCallback(async (id: string): Promise<File | undefined> => {
    try {
      return await readEpub(id);
    } catch {
      return undefined;
    }
  }, []);

  const updateBookMeta = useCallback(async (id: string, patch: Partial<BookRecord>) => {
    const db = await getDB();
    const existing = await db.get("books", id);
    if (existing) await db.put("books", { ...existing, ...patch });
  }, []);

  const savePosition = useCallback(async (pos: PositionRecord) => {
    const db = await getDB();
    await db.put("positions", { ...pos, savedAt: Date.now() });
  }, []);

  const getPosition = useCallback(async (bookId: string): Promise<PositionRecord | undefined> => {
    const db = await getDB();
    return db.get("positions", bookId);
  }, []);

  return { books, importProgress, addBook, removeBook, getBook, updateBookMeta, savePosition, getPosition };
}
