export type RecordingExerciseMode = 'repeat' | 'sentence_reading' | 'free';

export interface SavedPronunciationRecording {
  key: string;
  mode: RecordingExerciseMode;
  itemId: string;
  textAr: string;
  english?: string;
  scorePercent?: number;
  transcriptAr?: string;
  durationSec: number;
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

const DB_NAME = 'qalam_pronunciation_recordings_v1';
const DB_VERSION = 1;
const STORE_NAME = 'recordings';

// In-memory fallback when IndexedDB is unavailable (e.g. private browsing restrictions)
const memoryFallback = new Map<string, SavedPronunciationRecording>();

function openRecordingsDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function makeRecordingKey(mode: RecordingExerciseMode, itemId: string): string {
  return `${mode}:${itemId}`;
}

export async function getAllSavedRecordings(): Promise<SavedPronunciationRecording[]> {
  const db = await openRecordingsDb();
  if (!db) {
    return Array.from(memoryFallback.values()).sort((a, b) => b.createdAt - a.createdAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedPronunciationRecording[]) : [];
        rows.sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => {
        resolve(Array.from(memoryFallback.values()).sort((a, b) => b.createdAt - a.createdAt));
      };
    } catch {
      resolve(Array.from(memoryFallback.values()).sort((a, b) => b.createdAt - a.createdAt));
    }
  });
}

export async function savePronunciationRecording(
  recording: SavedPronunciationRecording
): Promise<void> {
  memoryFallback.set(recording.key, recording);
  const db = await openRecordingsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(recording);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deletePronunciationRecording(key: string): Promise<void> {
  memoryFallback.delete(key);
  const db = await openRecordingsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllPronunciationRecordings(): Promise<void> {
  memoryFallback.clear();
  const db = await openRecordingsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
