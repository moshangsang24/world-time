import type { Snapshot } from './core/history';

// 一座岛约 1 MB，localStorage 放不下，用 IndexedDB。
// 隐私模式等情况下打不开时只是不能自动保存，不影响玩。

const DATABASE = 'island';
const STORE = 'snapshots';
const KEY = 'current';

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const run = async <T>(
  mode: 'readonly' | 'readwrite',
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
};

const isSnapshot = (value: unknown): value is Snapshot => {
  const snapshot = value as Snapshot | undefined;
  if (!snapshot || !(snapshot.size > 1)) return false;
  const cells = snapshot.size ** 2;
  return (
    snapshot.heights instanceof Uint16Array &&
    snapshot.heights.length === cells &&
    snapshot.rivers instanceof Uint8Array &&
    snapshot.rivers.length === cells &&
    (snapshot.fresh === null || snapshot.fresh?.length === cells) &&
    Number.isFinite(snapshot.drops)
  );
};

export const loadIsland = async (): Promise<Snapshot | null> => {
  try {
    const value = await run<unknown>('readonly', store => store.get(KEY));
    return isSnapshot(value) ? value : null;
  } catch {
    return null;
  }
};

export const saveIsland = async (snapshot: Snapshot): Promise<void> => {
  try {
    await run('readwrite', store => store.put(snapshot, KEY));
  } catch {
    // 存不了就算了
  }
};
