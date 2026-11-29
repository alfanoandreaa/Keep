const db_name = "keep";
const store_name = "vault";
const record_id = "main";

function open_db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(db_name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store_name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, action) {
  const db = await open_db();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store_name, mode);
    const req = action(tx.objectStore(store_name));
    let result;
    req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export function load_record() {
  return run("readonly", (s) => s.get(record_id));
}

export function save_record(record) {
  return run("readwrite", (s) => s.put(record, record_id));
}

export async function ask_persist() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) {}
  return false;
}

export function load_bio() {
  return run("readonly", (s) => s.get("bio"));
}

export function save_bio(record) {
  return run("readwrite", (s) => s.put(record, "bio"));
}

export function delete_bio() {
  return run("readwrite", (s) => s.delete("bio"));
}
