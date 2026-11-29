import { new_key, seal, open_with_password, is_record } from "./crypto.js";
import { load_record, save_record, ask_persist } from "./storage.js";

let session = null;

export function empty_vault() {
  return { entries: [], last_backup: null };
}

export function is_open() {
  return session !== null;
}

export function data() {
  return session ? session.data : null;
}

export async function has_vault() {
  const r = await load_record();
  return is_record(r);
}

export async function create(password) {
  const k = await new_key(password);
  session = { key: k.key, salt: k.salt, iter: k.iter, data: empty_vault() };
  await save();
  await ask_persist();
}

export async function unlock(password) {
  const r = await load_record();
  if (!is_record(r)) throw new Error("no_vault");
  try {
    session = await open_with_password(password, r);
  } catch (e) {
    session = null;
    throw new Error("wrong_password");
  }
  if (!session.data || !Array.isArray(session.data.entries)) session.data = empty_vault();
  ask_persist();
}

export function lock() {
  session = null;
}

export async function save() {
  if (!session) throw new Error("locked");
  const r = await seal(session.key, session.salt, session.iter, session.data);
  await save_record(r);
  return r;
}

export async function make_backup() {
  session.data.last_backup = new Date().toISOString();
  const r = await save();
  return JSON.stringify(r);
}

export function parse_backup(text) {
  let r;
  try { r = JSON.parse(text); } catch (e) { throw new Error("bad_file"); }
  if (!is_record(r)) throw new Error("bad_file");
  return r;
}

export async function read_backup(record, password) {
  try {
    const opened = await open_with_password(password, record);
    if (!opened.data || !Array.isArray(opened.data.entries)) throw new Error("bad_file");
    return opened;
  } catch (e) {
    if (e.message === "bad_file") throw e;
    throw new Error("wrong_password");
  }
}

export async function replace_with(opened) {
  if (session) {
    session.data = opened.data;
  } else {
    session = opened;
  }
  await save();
  await ask_persist();
}

export async function check_password(password) {
  const r = await load_record();
  if (!is_record(r)) return false;
  try {
    await open_with_password(password, r);
    return true;
  } catch (e) {
    return false;
  }
}
