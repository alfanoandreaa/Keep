import { label_info, new_id } from "./data.js";

const label_map = {
  "username": "username", "user": "username", "utente": "username", "nome utente": "username", "id": "username",
  "email": "email", "e-mail": "email", "mail": "email",
  "password": "password", "pass": "password", "pw": "password", "pwd": "password", "passcode": "password",
  "pin": "pin", "pin app": "pin",
  "pin carta": "pin carta", "pin della carta": "pin carta",
  "pin dispositivo": "pin dispositivo", "pin del dispositivo": "pin dispositivo",
  "codice sicurezza": "codice di sicurezza", "codice di sicurezza": "codice di sicurezza", "cvv": "codice di sicurezza",
  "smart code": "smart code", "smartcode": "smart code",
  "mobile code": "mobile code", "mobilecode": "mobile code",
  "login": "codice login", "codice login": "codice login", "codice utente": "codice login", "codice cliente": "codice login",
  "key": "chiave/backup key", "chiave": "chiave/backup key", "backup": "chiave/backup key", "backup key": "chiave/backup key",
  "chiave/backup key": "chiave/backup key", "codice backup": "chiave/backup key", "codici backup": "chiave/backup key", "recovery": "chiave/backup key",
  "data": "data importante", "data importante": "data importante",
  "nota": "nota", "note": "nota"
};

const guess_words = [
  ["dispositivo", ["mac", "macbook", "imac", "pc", "computer", "iphone", "ipad", "telefono", "cellulare", "android", "windows", "laptop", "notebook", "tablet", "router", "wifi", "wi-fi"]],
  ["banca", ["revolut", "satispay", "buddybank", "ing", "credit", "agricole", "nexi", "klarna", "hype", "bunq", "intesa", "unicredit", "poste", "postepay", "paypal", "n26", "fineco", "bper", "mediolanum", "widiba", "isybank", "wise", "banca", "bank", "banco", "carta", "conto", "bancoposta", "mooney", "scalapay", "trade", "republic"]],
  ["social", ["instagram", "facebook", "tiktok", "snapchat", "twitter", "x", "threads", "discord", "telegram", "whatsapp", "reddit", "twitch", "youtube", "linkedin", "bereal", "pinterest"]],
  ["lavoro", ["scuola", "unica", "registro", "classeviva", "spaggiari", "argo", "didup", "classroom", "teams", "universita", "unimore", "lavoro", "istituto", "liceo"]]
];

function plain(text) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function guess_category(title) {
  const words = plain(title).split(/[^a-z0-9-]+/).filter(Boolean);
  for (const [cat, list] of guess_words) {
    if (words.some((w) => list.includes(w))) return cat;
  }
  return "altro";
}

function clean_label(raw) {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return label_map[key] || key;
}

function to_iso_date(value) {
  const m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/.exec(value.trim());
  if (!m) return null;
  let year = parseInt(m[3], 10);
  if (m[3].length === 2) {
    const now = new Date().getFullYear() % 100;
    year += year <= now ? 2000 : 1900;
  }
  const month = parseInt(m[2], 10);
  const day = parseInt(m[1], 10);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

function make_field(label, value) {
  let name = clean_label(label);
  let v = value.trim();
  if (label_info(name).kind === "date") {
    const iso = to_iso_date(v);
    if (iso) { name = "data importante"; v = iso; }
    else name = "nota";
  }
  const info = label_info(name);
  return { id: new_id(), label: info.name, value: v, secret: info.secret };
}

function split_dash(line) {
  const m = /\s+[—–-]\s+/.exec(line);
  if (!m) return null;
  return [line.slice(0, m.index).trim(), line.slice(m.index + m[0].length).trim()];
}

function split_colon(text) {
  const i = text.indexOf(":");
  if (i <= 0) return null;
  const label = text.slice(0, i).trim();
  const value = text.slice(i + 1).trim();
  if (!label || label.length > 30 || !value) return null;
  return [label, value];
}

function tidy_title(raw) {
  let t = raw.trim().replace(/\s+/g, " ");
  const low = t.toLowerCase();
  if (low.startsWith("pass ") && t.length > 5) t = t.slice(5);
  else if (low.startsWith("password ") && t.length > 9) t = t.slice(9);
  if (/\s+login$/i.test(t) && t.length > 6) t = t.replace(/\s+login$/i, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function parse_text(text) {
  const groups = new Map();
  const bad = [];
  let current = null;

  const group_for = (raw_title) => {
    const title = tidy_title(raw_title);
    const key = plain(title);
    if (!groups.has(key)) groups.set(key, { title: title, category: guess_category(title), fields: [] });
    return groups.get(key);
  };

  const lines = text.replace(/\r/g, "").split("\n");
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const first = split_colon(line);
    if (first && current && label_map[first[0].toLowerCase().replace(/\s+/g, " ")]) {
      current.fields.push(make_field(first[0], first[1]));
      return;
    }
    const dash = split_dash(line);
    if (dash && dash[0]) {
      const g = group_for(dash[0]);
      const pair = split_colon(dash[1]);
      if (pair) g.fields.push(make_field(pair[0], pair[1]));
      else if (dash[1]) g.fields.push(make_field("password", dash[1]));
      current = g;
      return;
    }
    const pair = split_colon(line);
    if (pair && current) {
      current.fields.push(make_field(pair[0], pair[1]));
      return;
    }
    if (pair && !current) {
      bad.push({ line: i + 1, text: line });
      return;
    }
    current = group_for(line);
  });

  const entries = [];
  for (const g of groups.values()) {
    if (!g.fields.length) continue;
    const now = new Date().toISOString();
    entries.push({ id: new_id(), title: g.title, category: g.category, fields: g.fields, created: now, updated: now });
  }
  return { entries: entries, bad: bad };
}

export function merge_into(existing, incoming) {
  let added = 0;
  let updated = 0;
  for (const e of incoming) {
    const twin = existing.find((x) => plain(x.title || "") === plain(e.title));
    if (!twin) {
      existing.push(e);
      added++;
      continue;
    }
    const fresh = e.fields.filter((f) => !twin.fields.some((t) => t.label === f.label && t.value === f.value));
    if (fresh.length) {
      twin.fields.push(...fresh);
      twin.updated = new Date().toISOString();
      updated++;
    }
  }
  return { added: added, updated: updated };
}
