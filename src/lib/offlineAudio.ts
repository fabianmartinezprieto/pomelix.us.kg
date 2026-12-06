import type { Song } from '../types';
import { getMemoryAuthToken } from './api';

const DB_NAME = 'pomelix_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

export interface OfflineTrackRecord {
  songId: number;
  song: Song;
  audioBlob: Blob;
  coverBlob?: Blob | null;
  savedAt: string;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'songId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function downloadAndSaveOffline(song: Song): Promise<OfflineTrackRecord> {
  const token = getMemoryAuthToken();
  const headers: HeadersInit = { 'X-Requested-With': 'POMELIX' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`/api/songs/${song.id}/download`, {
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    let msg = 'No se pudo descargar la canción.';
    try {
      const err = await res.json();
      if (err.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const audioBlob = await res.blob();

  let coverBlob: Blob | null = null;
  if (song.cover_url) {
    try {
      const cov = await fetch(song.cover_url);
      if (cov.ok) coverBlob = await cov.blob();
    } catch {
      // cover optional offline
    }
  }

  const record: OfflineTrackRecord = {
    songId: song.id,
    song,
    audioBlob,
    coverBlob,
    savedAt: new Date().toISOString(),
  };

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return record;
}

export async function listOfflineTracks(): Promise<OfflineTrackRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as OfflineTrackRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getOfflineTrack(songId: number): Promise<OfflineTrackRecord | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(songId);
    req.onsuccess = () => resolve((req.result as OfflineTrackRecord) || null);
    req.onerror = () => reject(req.error);
  });
}

const offlineObjectUrlCache = new Map<number, string>();

export function getOfflineTrackUrl(songId: number, audioBlob: Blob): string {
  const existing = offlineObjectUrlCache.get(songId);
  if (existing) return existing;
  const url = URL.createObjectURL(audioBlob);
  offlineObjectUrlCache.set(songId, url);
  return url;
}

export async function deleteOfflineTrack(songId: number): Promise<void> {
  const existing = offlineObjectUrlCache.get(songId);
  if (existing) {
    URL.revokeObjectURL(existing);
    offlineObjectUrlCache.delete(songId);
  }
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(songId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
