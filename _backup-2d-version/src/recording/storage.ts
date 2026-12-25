import type { Recording } from "../types";

const DB_NAME = "midi-visualizer";
const STORE = "recordings";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const request = fn(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

export function listRecordings(): Promise<Recording[]> {
  return run<Recording[]>("readonly", (store) => store.getAll());
}

export function saveRecording(recording: Recording): Promise<number> {
  return run<number>("readwrite", (store) => store.add(recording));
}

export function deleteRecording(id: number): Promise<void> {
  return run<void>("readwrite", (store) => store.delete(id));
}
