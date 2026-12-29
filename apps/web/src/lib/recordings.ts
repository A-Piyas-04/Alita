"use client";

/** Recorded speech that isn't written down yet. In the browser's own database, so a closed tab, a
 *  lost connection or a full quota costs nothing that was said. */
export interface Piece {
  id: string;
  lang: string;
  at: string;
  sound: Blob;
}

const NAME = "alita-recordings";
let opening: Promise<IDBDatabase> | undefined;
const open = () =>
  (opening ??= new Promise((resolve, reject) => {
    const ask = indexedDB.open(NAME, 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore("pieces", { keyPath: "id" });
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error);
  }));

async function run<T>(
  mode: IDBTransactionMode,
  work: (pieces: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const ask = work(db.transaction("pieces", mode).objectStore("pieces"));
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = () => reject(ask.error);
    });
  } catch {
    // Private windows may have no database. The piece then lives as long as the page.
    return undefined;
  }
}

export const keepPiece = (piece: Piece) => run("readwrite", (s) => s.put(piece));
export const dropPiece = (id: string) => run("readwrite", (s) => s.delete(id));
export const forgetPieces = () => run("readwrite", (s) => s.clear());
export const keptPieces = async () =>
  ((await run<Piece[]>("readonly", (s) => s.getAll())) ?? []).sort((a, b) =>
    a.at.localeCompare(b.at),
  );
