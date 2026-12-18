import {
  createJSONStorage,
  type PersistStorage,
  type StorageValue,
} from 'zustand/middleware';
let connection: Promise<IDBDatabase> | undefined;
function db() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('echo-library-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('data');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
export async function read<T>(key: string): Promise<T | undefined> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const req = database.transaction('data').objectStore('data').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function write(action: (store: IDBObjectStore) => void) {
  const database = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction('data', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    try {
      action(tx.objectStore('data'));
    } catch (e) {
      tx.abort();
      reject(e);
    }
  });
}
type Item = { id: string };
const pending: Promise<unknown>[] = [];
const pendingWrites = new Set<Promise<unknown>>();
export async function ready() {
  await Promise.all(pending);
}
// 等待所有已排队的 IndexedDB 写入真正提交，界面再提示「已保存」。
export async function flushStorage() {
  await Promise.all([...pending, ...pendingWrites]);
}
// One atomic transaction for the ordered ID index and changed records.
export function archiveStorage<T extends object>(field?: keyof T): PersistStorage<T> {
  if (typeof indexedDB === 'undefined') return createJSONStorage<T>(() => localStorage)!;
  let previous: T | undefined;
  let records = new Map<string, Item>();
  let tail = Promise.resolve();
  let blocked = false;
  const keyOf = (name: string, id: string) => name + ':' + id;
  async function save(name: string, value: StorageValue<T>) {
    const state = value.state;
    if (
      previous &&
      Object.keys(state).every((k) => state[k as keyof T] === previous?.[k as keyof T])
    )
      return;
    const changed = field && state[field] !== previous?.[field];
    const items = changed
      ? new Map((state[field!] as Item[]).map((x) => [x.id, x]))
      : records;
    if (changed && items.size !== (state[field!] as Item[]).length)
      throw Error('重复记录');
    const data = field ? { ...state, [field]: [...items.keys()] } : state;
    await write((store) => {
      if (changed) {
        for (const [id, item] of items)
          if (records.get(id) !== item) store.put(item, keyOf(name, id));
        for (const id of records.keys())
          if (!items.has(id)) store.delete(keyOf(name, id));
      }
      store.put({ ...value, state: data }, name);
    });
    previous = state;
    records = items;
  }
  async function load(name: string): Promise<StorageValue<T> | null> {
    const value = await read<StorageValue<T>>(name);
    if (value) {
      if (field) {
        const ids = value.state[field] as string[];
        const database = await db();
        const all = await new Promise<Item[]>((resolve, reject) => {
          const req = database
            .transaction('data')
            .objectStore('data')
            .getAll(IDBKeyRange.bound(name + ':', name + ':\uffff'));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        records = new Map(all.map((x) => [x.id, x]));
        if (ids.some((id) => !records.has(id))) throw Error('索引不完整');
        Object.assign(value.state, { [field]: ids.map((id) => records.get(id)) });
      }
      previous = value.state;
      return value;
    }
    const raw = localStorage.getItem(name);
    if (!raw) return null;
    const old = JSON.parse(raw) as StorageValue<T>;
    await save(name, old);
    const restored = await load(name);
    if (JSON.stringify(restored) !== raw) throw Error('迁移校验失败');
    return restored;
  }
  return {
    getItem(name) {
      const task = load(name).catch((e) => {
        blocked = true;
        throw e;
      });
      pending.push(task);
      return task;
    },
    setItem(name, value) {
      if (blocked) return;
      const task = tail
        .then(() => save(name, value))
        .catch(() => {
          window.dispatchEvent(new Event('archive-write-error'));
        });
      tail = task;
      pendingWrites.add(task);
      void task.finally(() => pendingWrites.delete(task));
      return tail;
    },
    removeItem(name) {
      return write((store) => {
        store.delete(name);
        store.delete(IDBKeyRange.bound(name + ':', name + ':\uffff'));
      });
    },
  };
}
