import {
  isFolderCoverImageFilename,
  isSupportedAudioFilename,
  type FileWithRelativePath,
} from '../utils/audioFileAnalyzer';

const IDB_NAME = 'verlune-local-handles-v1';
const IDB_VERSION = 1;
const STORE_NAME = 'folders';

type PermissionStateLike = 'granted' | 'denied' | 'prompt';

interface FileSystemHandleBase {
  kind: 'file' | 'directory';
  name: string;
  isSameEntry?: (other: FileSystemHandleBase) => Promise<boolean>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateLike>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateLike>;
}

interface FileSystemFileHandleLike extends FileSystemHandleBase {
  kind: 'file';
  getFile: () => Promise<File>;
}

export interface FileSystemDirectoryHandleLike extends FileSystemHandleBase {
  kind: 'directory';
  values: () => AsyncIterable<FileSystemFileHandleLike | FileSystemDirectoryHandleLike>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandleLike>;
}

export interface SavedLocalFolderRecord {
  id: string;
  name: string;
  trackCount: number;
  lastImportedAt: string;
}

interface StoredFolderEntry extends SavedLocalFolderRecord {
  handle: FileSystemDirectoryHandleLike;
}

export type PickDirectoryResult =
  | {
      status: 'picked';
      record: SavedLocalFolderRecord;
      files: FileWithRelativePath[];
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'fallback_required';
      reason: string;
    };

export type ReconnectDirectoryResult =
  | {
      status: 'connected';
      record: SavedLocalFolderRecord;
      files: FileWithRelativePath[];
    }
  | {
      status: 'permission_denied';
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'error';
      message: string;
    };

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as WindowWithDirectoryPicker;
  return typeof win.showDirectoryPicker === 'function';
}

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openHandlesDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function toPublicRecord(entry: StoredFolderEntry): SavedLocalFolderRecord {
  return {
    id: entry.id,
    name: entry.name,
    trackCount: entry.trackCount,
    lastImportedAt: entry.lastImportedAt,
  };
}

export function isRelevantLibraryFile(filename: string, mimeType = ''): boolean {
  const lower = filename.trim().toLowerCase();
  if (!lower || lower.startsWith('.')) return false;
  if (isSupportedAudioFilename(lower, mimeType)) return true;
  if (isFolderCoverImageFilename(lower)) return true;
  if (lower.endsWith('.m3u') || lower.endsWith('.m3u8')) return true;
  if (
    lower.endsWith('.aiff') ||
    lower.endsWith('.aif') ||
    lower.endsWith('.aifc') ||
    lower.endsWith('.dsf') ||
    lower.endsWith('.dff')
  ) {
    return true;
  }
  return false;
}

const IGNORED_DIRECTORY_NAMES = new Set([
  'node_modules',
  '.git',
  '.trash',
  '__macosx',
  '$recycle.bin',
  'system volume information',
]);

async function walkDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike,
  prefixPath: string,
  depth = 0
): Promise<FileWithRelativePath[]> {
  if (depth > 12) return [];
  const collected: FileWithRelativePath[] = [];

  for await (const entry of dirHandle.values()) {
    const name = entry.name?.trim() || '';
    if (!name || name.startsWith('.')) continue;

    if (entry.kind === 'directory') {
      if (IGNORED_DIRECTORY_NAMES.has(name.toLowerCase())) continue;
      const subFiles = await walkDirectoryHandle(entry, `${prefixPath}/${name}`, depth + 1);
      collected.push(...subFiles);
    } else if (entry.kind === 'file') {
      if (!isRelevantLibraryFile(name)) continue;
      try {
        const file = await entry.getFile();
        collected.push({
          file,
          relativePath: `${prefixPath}/${name}`,
        });
      } catch {
        // Skip unreadable individual files
      }
    }
  }

  return collected;
}

async function readAllStoredEntries(): Promise<StoredFolderEntry[]> {
  const db = await openHandlesDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as StoredFolderEntry[]) : [];
        rows.sort(
          (a, b) =>
            new Date(b.lastImportedAt).getTime() - new Date(a.lastImportedAt).getTime()
        );
        resolve(rows);
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function putStoredEntry(entry: StoredFolderEntry): Promise<boolean> {
  const db = await openHandlesDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function listSavedDirectoryHandles(): Promise<SavedLocalFolderRecord[]> {
  const entries = await readAllStoredEntries();
  return entries.map(toPublicRecord);
}

export async function removeSavedDirectoryHandle(id: string): Promise<boolean> {
  if (!id) return false;
  const db = await openHandlesDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

function countAudioEntries(files: FileWithRelativePath[]): number {
  return files.filter(
    (entry) =>
      !isFolderCoverImageFilename(entry.file.name) &&
      !entry.file.name.toLowerCase().endsWith('.m3u') &&
      !entry.file.name.toLowerCase().endsWith('.m3u8')
  ).length;
}

/**
 * Prompts the user with the native File System Access directory picker,
 * persists the handle in IndexedDB so it can be reconnected in 1 tap after reload,
 * and returns the discovered audio/artwork files.
 */
export async function pickAndPersistDirectoryHandle(): Promise<PickDirectoryResult> {
  if (!isFileSystemAccessSupported()) {
    return {
      status: 'fallback_required',
      reason: 'File System Access API is not supported in this browser.',
    };
  }

  const win = window as WindowWithDirectoryPicker;
  let dirHandle: FileSystemDirectoryHandleLike;
  try {
    dirHandle = await win.showDirectoryPicker!({
      id: 'verlune-music-library',
      mode: 'read',
    });
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'AbortError') {
      return { status: 'cancelled' };
    }
    // Cross-origin iframes throw SecurityError when calling showDirectoryPicker
    return {
      status: 'fallback_required',
      reason: err instanceof Error ? err.message : 'Directory picker unavailable in this frame.',
    };
  }

  const files = await walkDirectoryHandle(dirHandle, dirHandle.name || 'Music');
  const audioCount = countAudioEntries(files);

  // Deduplicate against previously saved handles if the same directory was chosen
  const existingEntries = await readAllStoredEntries();
  let matchedId: string | null = null;
  for (const existing of existingEntries) {
    try {
      if (existing.handle?.isSameEntry && (await existing.handle.isSameEntry(dirHandle))) {
        matchedId = existing.id;
        break;
      }
    } catch {
      if (existing.name === dirHandle.name) {
        matchedId = existing.id;
        break;
      }
    }
  }

  const entry: StoredFolderEntry = {
    id: matchedId ?? `folder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: dirHandle.name || 'Local Music Folder',
    trackCount: audioCount,
    lastImportedAt: new Date().toISOString(),
    handle: dirHandle,
  };

  await putStoredEntry(entry);

  return {
    status: 'picked',
    record: toPublicRecord(entry),
    files,
  };
}

/**
 * Re-requests read permission (if needed) for a previously saved folder handle
 * and scans its contents for 1-tap reconnection after page reload.
 */
export async function reconnectSavedDirectoryHandle(
  id: string
): Promise<ReconnectDirectoryResult> {
  const entries = await readAllStoredEntries();
  const target = entries.find((item) => item.id === id);
  if (!target || !target.handle) {
    return { status: 'not_found' };
  }

  try {
    const handle = target.handle;
    let permission: PermissionStateLike = 'granted';
    if (typeof handle.queryPermission === 'function') {
      permission = await handle.queryPermission({ mode: 'read' });
    }
    if (permission !== 'granted' && typeof handle.requestPermission === 'function') {
      permission = await handle.requestPermission({ mode: 'read' });
    }
    if (permission !== 'granted') {
      return { status: 'permission_denied' };
    }

    const files = await walkDirectoryHandle(handle, handle.name || target.name);
    const updatedEntry: StoredFolderEntry = {
      ...target,
      name: handle.name || target.name,
      trackCount: countAudioEntries(files),
      lastImportedAt: new Date().toISOString(),
    };
    await putStoredEntry(updatedEntry);

    return {
      status: 'connected',
      record: toPublicRecord(updatedEntry),
      files,
    };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'NotFoundError') {
      return { status: 'not_found' };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Unable to reconnect folder.',
    };
  }
}
