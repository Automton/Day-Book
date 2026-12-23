import type { StoreState } from '../types';

const DB_NAME = 'daybook-local-backups-v1';
const STORE_NAME = 'workspace-snapshots';
const MAX_SNAPSHOTS_PER_WORKSPACE = 10;

interface SnapshotRecord {
  id: string;
  spreadsheetId: string;
  savedAt: string;
  state: StoreState;
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('spreadsheetId', 'spreadsheetId', { unique: false });
        store.createIndex('savedAt', 'savedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local backup storage.'));
  });
}

export async function saveIndexedDbSnapshot(state: StoreState): Promise<void> {
  const db = await openBackupDb();
  const spreadsheetId = state.settings.spreadsheetId || 'unlinked';
  const savedAt = new Date().toISOString();
  const record: SnapshotRecord = {
    id: `${spreadsheetId}:${savedAt}:${crypto.randomUUID()}`,
    spreadsheetId,
    savedAt,
    state,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.add(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save the local recovery snapshot.'));
    tx.onabort = () => reject(tx.error || new Error('Local recovery snapshot was interrupted.'));
  });

  const records = await new Promise<SnapshotRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).index('spreadsheetId').getAll(spreadsheetId);
    request.onsuccess = () => resolve(request.result as SnapshotRecord[]);
    request.onerror = () => reject(request.error || new Error('Could not read local recovery snapshots.'));
  });

  const oldRecords = records.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(MAX_SNAPSHOTS_PER_WORKSPACE);
  if (oldRecords.length) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      oldRecords.forEach((item) => store.delete(item.id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not prune old local snapshots.'));
    });
  }
  db.close();
}

export async function loadLatestIndexedDbSnapshot(): Promise<StoreState | null> {
  const db = await openBackupDb();
  try {
    const records = await new Promise<SnapshotRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as SnapshotRecord[]);
      request.onerror = () => reject(request.error || new Error('Could not read local recovery snapshots.'));
    });
    const latest = records.sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0];
    return latest?.state || null;
  } finally {
    db.close();
  }
}
