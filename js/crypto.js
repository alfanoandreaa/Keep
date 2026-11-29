const iterations = 600000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function random_bytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function to_b64(bytes) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function from_b64(text) {
  const s = atob(text);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

export async function derive_key(password, salt, iter) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function new_key(password) {
  const salt = random_bytes(16);
  const key = await derive_key(password, salt, iterations);
  return { key: key, salt: salt, iter: iterations };
}

export async function seal(key, salt, iter, data) {
  const iv = random_bytes(12);
  const plain = enc.encode(JSON.stringify(data));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, plain));
  return {
    app: "keep",
    v: 1,
    kdf: "pbkdf2-sha256",
    iter: iter,
    salt: to_b64(salt),
    iv: to_b64(iv),
    data: to_b64(box)
  };
}

export async function open_with_key(key, record) {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: from_b64(record.iv) },
    key,
    from_b64(record.data)
  );
  return JSON.parse(dec.decode(plain));
}

export async function open_with_password(password, record) {
  const salt = from_b64(record.salt);
  const key = await derive_key(password, salt, record.iter);
  const data = await open_with_key(key, record);
  return { key: key, salt: salt, iter: record.iter, data: data };
}

export function is_record(r) {
  return !!r && r.app === "keep" && r.v === 1 &&
    typeof r.salt === "string" && typeof r.iv === "string" && typeof r.data === "string" &&
    Number.isInteger(r.iter) && r.iter >= 100000;
}

export function make_password(length, use_numbers, use_symbols) {
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const numbers = "23456789";
  const symbols = "!@#$%^&*-_=+?.:";
  const sets = [lower, upper];
  if (use_numbers) sets.push(numbers);
  if (use_symbols) sets.push(symbols);
  const all = sets.join("");
  const pick = (chars) => {
    const limit = 256 - (256 % chars.length);
    while (true) {
      const b = random_bytes(1)[0];
      if (b < limit) return chars[b % chars.length];
    }
  };
  const out = sets.map(pick);
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const limit = 256 - (256 % (i + 1));
    let b;
    do { b = random_bytes(1)[0]; } while (b >= limit);
    const j = b % (i + 1);
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out.join("");
}
