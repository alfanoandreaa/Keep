import { glyph } from "./glyphs.js";

const common = /^(password|passw0rd|qwerty|123456|12345678|111111|abc123|iloveyou|admin|welcome|letmein|monkey|dragon|football|calcio|juventus|ciao|amore)/i;
const seq = /(0123|1234|2345|3456|4567|5678|6789|7890|abcd|bcde|cdef|qwer|wert|asdf|zxcv)/i;
const names = ["", "Debole", "Discreta", "Buona", "Forte"];

export function reduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function haptic(kind) {
  try {
    if (!navigator.vibrate) return;
    if (kind === "error") navigator.vibrate([14, 50, 14]);
    else if (kind === "success") navigator.vibrate(16);
    else navigator.vibrate(8);
  } catch (e) {}
}

export function strength(value) {
  const s = String(value || "");
  if (!s) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(s)) pool += 26;
  if (/[A-Z]/.test(s)) pool += 26;
  if (/[0-9]/.test(s)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(s)) pool += 32;
  let bits = s.length * Math.log2(pool);
  if (new Set(s).size / s.length < 0.5) bits *= 0.6;
  if (/(.)\1{2,}/.test(s)) bits -= 10;
  if (seq.test(s)) bits -= 12;
  if (common.test(s)) bits = Math.min(bits, 20);
  if (/^\d+$/.test(s)) bits = Math.min(bits, 30);
  let score = 1;
  if (bits >= 45) score = 2;
  if (bits >= 65) score = 3;
  if (bits >= 85) score = 4;
  return { score: score, label: names[score] };
}

export function meter(extra) {
  return make_meter("meter" + (extra ? " " + extra : ""));
}

function make_meter(cls) {
  const node = document.createElement("span");
  node.className = cls;
  node.dataset.score = "0";
  const track = document.createElement("span");
  track.className = "meter-track";
  const bar = document.createElement("span");
  bar.className = "meter-bar";
  track.append(bar);
  const label = document.createElement("span");
  label.className = "meter-label";
  node.append(track, label);
  return node;
}

export function set_meter(node, value, empty_text, short) {
  if (!node) return;
  const s = strength(value);
  node.dataset.score = String(s.score);
  const label = node.querySelector(".meter-label");
  if (!s.score) {
    label.textContent = empty_text || "";
    return;
  }
  const b = document.createElement("b");
  b.textContent = s.label;
  if (short) label.replaceChildren(b);
  else label.replaceChildren("Robustezza: ", b);
}

export function shake(node) {
  if (!node || reduced()) return;
  node.classList.remove("shake");
  void node.offsetWidth;
  node.classList.add("shake");
  setTimeout(() => node.classList.remove("shake"), 400);
}

export function fill_glyphs(root) {
  for (const n of (root || document).querySelectorAll("[data-glyph]")) {
    if (!n.querySelector("svg")) n.prepend(glyph(n.dataset.glyph));
  }
}

export function eye_icons(btn) {
  btn.replaceChildren(glyph("eye", "eye-on"), glyph("eye-off", "eye-off"));
  return btn;
}

export function copy_icons(node) {
  node.replaceChildren(glyph("copy", "ico-copy"), glyph("check", "ico-done"));
  return node;
}

export function flash(node, ms) {
  node.classList.add("copied");
  clearTimeout(node.flash_timer);
  node.flash_timer = setTimeout(() => node.classList.remove("copied"), ms || 1500);
}

export function wire_pw(btn, input, on_change) {
  btn.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", show ? "true" : "false");
    btn.setAttribute("aria-label", show ? "Nascondi password" : "Mostra password");
    const wrap = btn.parentNode;
    wrap.classList.remove("flip");
    void wrap.offsetWidth;
    if (!reduced()) wrap.classList.add("flip");
    if (on_change) on_change(show);
  });
}
