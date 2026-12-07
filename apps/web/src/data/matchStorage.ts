/**
 * Guarda a partida importada no navegador (IndexedDB — o arquivo passa fácil do limite de
 * ~5 MB do localStorage) para ela continuar aberta depois de recarregar a página.
 */
const DB = 'futebol-analytics';
const STORE = 'partidas';
const KEY = 'importada';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export interface StoredMatch {
  fileName: string;
  text: string;
  importedAt: string;
}

export const saveImportedMatch = (m: StoredMatch) => run<void>('readwrite', (s) => s.put(m, KEY));
export const loadImportedMatch = () => run<StoredMatch | undefined>('readonly', (s) => s.get(KEY));
export const clearImportedMatch = () => run<void>('readwrite', (s) => s.delete(KEY));
