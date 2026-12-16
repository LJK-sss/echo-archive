let connection: Promise<IDBDatabase> | undefined;
export async function accessArchivedAudio<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('echo-archive-audio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('tracks');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('音频存储升级被其他页面阻塞'));
  }));

  return await new Promise<T>((resolve, reject) => {
    const transaction = database.transaction('tracks', mode);
    const request = operation(transaction.objectStore('tracks'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}
