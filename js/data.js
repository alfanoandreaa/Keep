export const categories = [
  { id: "banca", name: "banca" },
  { id: "social", name: "social" },
  { id: "lavoro", name: "lavoro/scuola" },
  { id: "dispositivo", name: "dispositivo" },
  { id: "altro", name: "altro" }
];

export const labels = [
  { name: "username", secret: false, kind: "text" },
  { name: "email", secret: false, kind: "email" },
  { name: "password", secret: true, kind: "password" },
  { name: "pin", secret: true, kind: "pin" },
  { name: "pin carta", secret: true, kind: "pin" },
  { name: "pin dispositivo", secret: true, kind: "pin" },
  { name: "codice di sicurezza", secret: true, kind: "pin" },
  { name: "smart code", secret: true, kind: "pin" },
  { name: "mobile code", secret: true, kind: "pin" },
  { name: "codice login", secret: true, kind: "text" },
  { name: "chiave/backup key", secret: true, kind: "key" },
  { name: "data importante", secret: false, kind: "date" },
  { name: "nota", secret: false, kind: "note" }
];

export const templates = [
  { name: "login", category: "social", fields: ["username", "password"] },
  { name: "solo pin", category: "altro", fields: ["pin"] },
  { name: "email", category: "altro", fields: ["email", "password"] },
  { name: "banca", category: "banca", fields: ["codice login", "password", "pin", "mobile code", "smart code", "pin dispositivo"] },
  { name: "data + pin", category: "altro", fields: ["data importante", "pin"] },
  { name: "chiave di backup", category: "altro", fields: ["chiave/backup key"] },
  { name: "dispositivo", category: "dispositivo", fields: ["password"] },
  { name: "vuota", category: "altro", fields: [] }
];

export function label_info(name) {
  const n = (name || "").trim().toLowerCase();
  const found = labels.find((l) => l.name === n);
  if (found) return found;
  if (n.includes("password") || n.includes("pin") || n.includes("codice") || n.includes("code") || n.includes("chiave")) {
    return { name: n, secret: true, kind: n.includes("pin") ? "pin" : "text" };
  }
  if (n.includes("data")) return { name: n, secret: false, kind: "date" };
  return { name: n, secret: false, kind: "text" };
}

export function category_name(id) {
  const c = categories.find((x) => x.id === id);
  return c ? c.name : "altro";
}

export function new_id() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function new_field(label) {
  const info = label_info(label);
  return { id: new_id(), label: info.name, value: "", secret: info.secret };
}

export function new_entry(template) {
  const now = new Date().toISOString();
  return {
    id: new_id(),
    title: "",
    category: template ? template.category : "altro",
    fields: template ? template.fields.map(new_field) : [],
    created: now,
    updated: now
  };
}

export function format_date(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  return m ? m[3] + "/" + m[2] + "/" + m[1] : value;
}

export function format_key(value) {
  const clean = (value || "").replace(/\s+/g, "");
  if (/^[a-z0-9]{8,}$/i.test(clean)) return clean.match(/.{1,4}/g).join("-");
  return value;
}
