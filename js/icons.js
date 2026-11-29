import { logos, extra, aliases } from "./logos.js";

const ns = "http://www.w3.org/2000/svg";

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\+/g, "plus")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function resolve(word) {
  if (logos[word] || extra[word]) return word;
  const a = aliases[word];
  if (a && (logos[a] || extra[a])) return a;
  return null;
}

export function find_key(title) {
  const words = normalize(title);
  if (!words.length) return null;
  const tries = [words.join("")];
  if (words.length > 1) tries.push(words[0] + words[1]);
  tries.push(words[0]);
  for (let i = 1; i < words.length; i++) {
    if (words[i].length >= 5) tries.push(words[i]);
  }
  for (const t of tries) {
    const k = resolve(t);
    if (k) return k;
  }
  const whole = words.join("");
  if (whole.length >= 4) {
    const keys = Object.keys(logos).concat(Object.keys(extra)).sort((a, b) => a.length - b.length);
    const hit = keys.find((k) => k.startsWith(whole));
    if (hit) return hit;
  }
  return null;
}

function bright(hex) {
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function tile(size) {
  const node = document.createElement("span");
  node.className = "svc" + (size ? " svc-" + size : "");
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function svc_icon(title, size) {
  const node = tile(size);
  const key = find_key(title);
  if (key && logos[key]) {
    const hex = logos[key][1];
    const dark_text = bright(hex) > 0.75;
    node.style.background = "#" + hex;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "svc-glyph");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", logos[key][0]);
    path.setAttribute("fill", dark_text ? "#1d1d1f" : "#ffffff");
    svg.append(path);
    node.append(svg);
    return node;
  }
  if (key && extra[key]) {
    const item = extra[key];
    node.style.background = "#" + item[1];
    node.style.color = item[2] ? "#" + item[2] : "#ffffff";
    node.textContent = item[0].toUpperCase();
    return node;
  }
  const first = normalize(title).join("").charAt(0);
  node.classList.add("svc-plain");
  node.textContent = first ? first.toUpperCase() : "";
  return node;
}

export function svc_color(title) {
  const key = find_key(title);
  if (key && logos[key]) return "#" + logos[key][1];
  if (key && extra[key]) return "#" + extra[key][1];
  return null;
}
