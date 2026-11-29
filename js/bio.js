import { random_bytes, to_b64, from_b64 } from "./crypto.js";
import { load_bio, save_bio, delete_bio } from "./storage.js";

const enc = new TextEncoder();
const dec = new TextDecoder();
let pending = null;

export function bio_name() {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "Face ID";
  if (/macintosh/i.test(ua)) return "Touch ID";
  return "biometria";
}

export async function bio_possible() {
  try {
    if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (e) {
    return false;
  }
}

export async function bio_on() {
  try {
    const r = await load_bio();
    return !!(r && r.v === 1 && r.cred && r.data);
  } catch (e) {
    return false;
  }
}

async function wrap_key(prf) {
  const base = await crypto.subtle.importKey("raw", prf, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("keep-bio-v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function ask_prf(cred_id, salt) {
  const res = await navigator.credentials.get({
    publicKey: {
      challenge: random_bytes(32),
      allowCredentials: [{ type: "public-key", id: cred_id }],
      userVerification: "required",
      timeout: 60000,
      extensions: { prf: { eval: { first: salt } } }
    }
  });
  const ext = res.getClientExtensionResults();
  const out = ext && ext.prf && ext.prf.results && ext.prf.results.first;
  if (!out) throw new Error("no_prf");
  return new Uint8Array(out);
}

async function store(password, cred_id, salt, prf) {
  const key = await wrap_key(prf);
  const iv = random_bytes(12);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, enc.encode(password)));
  await save_bio({ v: 1, cred: to_b64(cred_id), salt: to_b64(salt), iv: to_b64(iv), data: to_b64(box) });
}

export async function bio_create(password) {
  const salt = random_bytes(32);
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: "keep" },
      user: { id: random_bytes(16), name: "keep", displayName: "keep" },
      challenge: random_bytes(32),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", requireResidentKey: true, userVerification: "required" },
      attestation: "none",
      timeout: 60000,
      extensions: { prf: { eval: { first: salt } } }
    }
  });
  const ext = cred.getClientExtensionResults();
  if (!ext || !ext.prf || ext.prf.enabled === false) throw new Error("no_prf");
  const cred_id = new Uint8Array(cred.rawId);
  const out = ext.prf.results && ext.prf.results.first;
  if (out) {
    await store(password, cred_id, salt, new Uint8Array(out));
    return "done";
  }
  pending = { password: password, cred_id: cred_id, salt: salt };
  return "confirm";
}

export async function bio_confirm() {
  if (!pending) throw new Error("no_pending");
  const p = pending;
  const prf = await ask_prf(p.cred_id, p.salt);
  await store(p.password, p.cred_id, p.salt, prf);
  pending = null;
}

export function bio_forget_pending() {
  pending = null;
}

export async function bio_password() {
  const r = await load_bio();
  if (!r) throw new Error("no_bio");
  const prf = await ask_prf(from_b64(r.cred), from_b64(r.salt));
  const key = await wrap_key(prf);
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: from_b64(r.iv) }, key, from_b64(r.data));
    return dec.decode(plain);
  } catch (e) {
    throw new Error("bio_broken");
  }
}

export async function bio_off() {
  pending = null;
  await delete_bio();
}
