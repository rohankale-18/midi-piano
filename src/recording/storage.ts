import type { Recording } from "../types";

const DB_NAME = "midi-visualizer";
const STORE = "recordings";
const ASSETS = "assets";
const IMAGE_KEY = "background";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains(ASSETS)) db.createObjectStore(ASSETS);
    };
    request.onblocked = () => reject(new Error("Close other tabs of this app, then reload."));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest, name = STORE): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const request = fn(db.transaction(name, mode).objectStore(name));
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

export function updateRecording(recording: Recording): Promise<number> {
  return run<number>("readwrite", (store) => store.put(recording));
}

export function deleteRecording(id: number): Promise<void> {
  return run<void>("readwrite", (store) => store.delete(id));
}

export function saveBackgroundImage(image: Blob): Promise<void> {
  return run<void>("readwrite", (store) => store.put(image, IMAGE_KEY), ASSETS);
}

export function loadBackgroundImage(): Promise<Blob | undefined> {
  return run<Blob | undefined>("readonly", (store) => store.get(IMAGE_KEY), ASSETS);
}

const soundKey = (takeId: number) => `sound-${takeId}`;

export function saveSound(takeId: number, sound: Blob): Promise<void> {
  return run<void>("readwrite", (store) => store.put(sound, soundKey(takeId)), ASSETS);
}

export function loadSound(takeId: number): Promise<Blob | undefined> {
  return run<Blob | undefined>("readonly", (store) => store.get(soundKey(takeId)), ASSETS);
}

export function deleteSound(takeId: number): Promise<void> {
  return run<void>("readwrite", (store) => store.delete(soundKey(takeId)), ASSETS);
}
