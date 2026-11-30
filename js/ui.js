import { categories, labels, templates, label_info, category_name, new_entry, new_field, format_date, format_key } from "./data.js";
import { make_password } from "./crypto.js";
import * as vault from "./vault.js";
import { svc_icon, svc_color } from "./icons.js";
import { glyph } from "./glyphs.js";
import { parse_text, merge_into } from "./importer.js";
import { bio_name, bio_possible, bio_on, bio_create, bio_confirm, bio_forget_pending, bio_off } from "./bio.js";
import { haptic, reduced, meter, set_meter, shake, fill_glyphs, eye_icons, copy_icons, flash, wire_pw } from "./fx.js";
import { open_sheet, close_sheet, setup_sheets } from "./sheet.js";

const $ = (id) => document.getElementById(id);
const desk = () => window.matchMedia("(min-width: 860px)").matches;

const state = {
  view: "list",
  selected: null,
  draft: null,
  is_new: false,
  dirty: false,
  query: "",
  filter: "tutte",
  revealed: new Set(),
  touched: new Set(),
  template: null,
  list_scroll: 0
};

let clip_timer = null;
let toast_timer = null;
let gen_target = null;
let open_swipe = null;

export function cap(text) {
  const s = String(text || "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (k === "value") node.value = v;
      else if (k === "checked") node.checked = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
  }
  for (const c of [].concat(children || [])) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function toast(text, kind) {
  const t = $("toast");
  const k = kind || "ok";
  t.querySelector(".toast-text").textContent = text;
  t.querySelector(".toast-icon").replaceChildren(glyph(k === "error" ? "x" : k === "info" ? "info" : "check"));
  t.classList.toggle("is-error", k === "error");
  t.classList.toggle("is-info", k === "info");
  t.classList.remove("show");
  void t.offsetWidth;
  t.classList.add("show");
  clearTimeout(toast_timer);
  toast_timer = setTimeout(() => t.classList.remove("show"), k === "error" ? 3200 : 2000);
}

export function set_busy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  btn.classList.toggle("is-loading", on);
  if (on) btn.setAttribute("aria-busy", "true");
  else btn.removeAttribute("aria-busy");
}

async function copy_text(value) {
  try {
    await navigator.clipboard.writeText(value);
  } catch (e) {
    const area = el("textarea", { class: "sr-only", readonly: true });
    area.value = value;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  clearTimeout(clip_timer);
  clip_timer = setTimeout(clear_clipboard, 30000);
}

async function copy_with_feedback(value, node) {
  await copy_text(value);
  haptic("success");
  if (node) flash(node);
  toast("Copiato · si cancella tra 30 s");
}

export function clear_clipboard() {
  if (clip_timer === null) return;
  clearTimeout(clip_timer);
  clip_timer = null;
  try { navigator.clipboard.writeText("").catch(() => {}); } catch (e) {}
}

export function confirm_box(title, text, ok_label, danger) {
  const d = $("confirm-dialog");
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  d.classList.toggle("is-danger", !!danger);
  d.querySelector(".alert-icon").replaceChildren(glyph(danger ? "trash-2" : "alert-triangle"));
  const yes = $("confirm-yes");
  yes.textContent = ok_label || "Ok";
  yes.className = "btn btn-lg " + (danger ? "btn-danger" : "btn-primary");
  return new Promise((resolve) => {
    let result = false;
    const pick = (value) => {
      result = value;
      close_sheet(d);
    };
    yes.onclick = () => pick(true);
    $("confirm-no").onclick = () => pick(false);
    d.onclose = () => {
      yes.onclick = null;
      $("confirm-no").onclick = null;
      d.onclose = null;
      resolve(result);
    };
    open_sheet(d);
    $("confirm-no").focus();
  });
}

function entries() {
  const d = vault.data();
  return d ? d.entries : [];
}

function find_entry(id) {
  return entries().find((e) => e.id === id) || null;
}

function subtitle(entry) {
  const plain = entry.fields.find((f) => !f.secret && f.value && (f.label === "username" || f.label === "email"));
  if (plain) return plain.value;
  const any = entry.fields.find((f) => !f.secret && f.value && label_info(f.label).kind !== "note");
  if (any) return cap(any.label) + ": " + (label_info(any.label).kind === "date" ? format_date(any.value) : any.value);
  const n = entry.fields.length;
  return n === 1 ? "1 campo" : n + " campi";
}

function user_field(entry) {
  return entry.fields.find((f) => !f.secret && f.value && (f.label === "username" || f.label === "email")) || null;
}

function main_secret(entry) {
  const withv = entry.fields.filter((f) => f.secret && f.value);
  return withv.find((f) => f.label === "password") || withv[0] || null;
}

function matches(entry, q) {
  if (!q) return true;
  const parts = [entry.title, category_name(entry.category)];
  for (const f of entry.fields) {
    parts.push(f.label);
    if (!f.secret) parts.push(f.value);
  }
  return parts.join(" ").toLowerCase().includes(q);
}

function by_title(a, b) {
  return (a.title || "").localeCompare(b.title || "", "it", { sensitivity: "base" });
}

function render_filters() {
  const box = $("filters");
  const all = entries();
  const used = categories.filter((c) => all.some((e) => e.category === c.id));
  if (state.filter !== "tutte" && !used.some((c) => c.id === state.filter)) state.filter = "tutte";
  box.hidden = all.length === 0;
  const items = [{ id: "tutte", name: "tutte", n: all.length }].concat(used.map((c) => ({ id: c.id, name: c.name, n: all.filter((e) => e.category === c.id).length })));
  box.replaceChildren(...items.map((c) => el("button", {
    class: "chip" + (state.filter === c.id ? " chip-on" : ""),
    type: "button",
    role: "radio",
    "aria-checked": state.filter === c.id ? "true" : "false",
    onclick: () => {
      state.filter = c.id;
      haptic();
      render_filters();
      render_list();
    }
  }, [cap(c.name), el("span", { class: "chip-count", text: String(c.n) })])));
}

function empty_state(icon, title, text, actions, plain) {
  return el("div", { class: "empty" }, [
    el("span", { class: "empty-art" + (plain ? " empty-art-plain" : "") }, glyph(icon)),
    el("p", { class: "empty-title", text: title }),
    text ? el("p", { class: "empty-text", text: text }) : null,
    actions && actions.length ? el("div", { class: "empty-actions" }, actions) : null
  ]);
}

export function render_list() {
  const list = $("list");
  const q = state.query.trim().toLowerCase();
  const all = entries();
  open_swipe = null;
  $("app").classList.toggle("is-empty", all.length === 0);

  if (all.length === 0) {
    list.replaceChildren(empty_state("key", "Ancora niente qui", "Aggiungi la tua prima password. Viene cifrata e resta solo su questo dispositivo.", [
      el("button", { class: "btn btn-primary", type: "button", onclick: start_new }, [glyph("plus"), "Nuova voce"]),
      el("button", { class: "btn btn-link", type: "button", text: "Importa da testo", onclick: open_paste })
    ]));
    return;
  }

  const shown = all
    .filter((e) => state.filter === "tutte" || e.category === state.filter)
    .filter((e) => matches(e, q))
    .sort(by_title);

  if (shown.length === 0) {
    list.replaceChildren(q
      ? empty_state("search", "Nessun risultato", "Niente corrisponde a “" + state.query.trim() + "”.", [
        el("button", { class: "btn btn-soft btn-small", type: "button", text: "Cancella ricerca", onclick: () => set_query("") })
      ], true)
      : empty_state("inbox", "Categoria vuota", "Non ci sono voci in questa categoria.", [], true));
    return;
  }

  const groups = [];
  if (q) {
    groups.push({ id: "risultati", name: shown.length === 1 ? "1 risultato" : shown.length + " risultati", items: shown, bare: true });
  } else {
    for (const c of categories) {
      const items = shown.filter((e) => e.category === c.id);
      if (items.length) groups.push({ id: c.id, name: cap(c.name), items: items });
    }
    const known = new Set(categories.map((c) => c.id));
    const rest = shown.filter((e) => !known.has(e.category));
    if (rest.length) groups.push({ id: "altre", name: "Altre", items: rest });
  }

  list.replaceChildren(...groups.map((g) => el("section", { class: "list-sec", "aria-labelledby": "sec-" + g.id }, [
    el("h3", { class: "list-sec-title", id: "sec-" + g.id }, g.bare ? [g.name] : [g.name, el("span", { class: "list-sec-count", text: String(g.items.length) })]),
    el("ul", { class: "group list-group" }, g.items.map(render_item))
  ])));
}

function close_swipe(li) {
  if (!li) return;
  const front = li.querySelector(".swipe-front");
  if (front) front.style.transform = "";
  li.classList.remove("open");
  if (open_swipe === li) open_swipe = null;
}

function attach_swipe(li, front, acts) {
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let base = 0;
  let mode = null;
  let id = null;
  front.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse") return;
    if (open_swipe && open_swipe !== li) close_swipe(open_swipe);
    id = ev.pointerId;
    x0 = ev.clientX;
    y0 = ev.clientY;
    mode = null;
    base = li.classList.contains("open") ? -acts.offsetWidth : 0;
    dx = base;
  });
  front.addEventListener("pointermove", (ev) => {
    if (ev.pointerId !== id) return;
    const mx = ev.clientX - x0;
    const my = ev.clientY - y0;
    if (!mode) {
      if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.2) {
        mode = "x";
        li.classList.add("dragging");
        try { front.setPointerCapture(id); } catch (e) {}
      } else if (Math.abs(my) > 8) {
        mode = "y";
      }
    }
    if (mode !== "x") return;
    const w = acts.offsetWidth;
    let x = base + mx;
    if (x > 0) x = x / 4;
    if (x < -w) x = -w + (x + w) / 4;
    dx = x;
    front.style.transform = "translateX(" + x + "px)";
  });
  const end = (ev) => {
    if (ev.pointerId !== id) return;
    id = null;
    if (mode !== "x") return;
    li.classList.remove("dragging");
    li.dataset.moved = "1";
    setTimeout(() => { delete li.dataset.moved; }, 60);
    const w = acts.offsetWidth;
    if (dx < -w / 2) {
      front.style.transform = "translateX(" + -w + "px)";
      if (!li.classList.contains("open")) haptic();
      li.classList.add("open");
      open_swipe = li;
    } else {
      close_swipe(li);
    }
  };
  front.addEventListener("pointerup", end);
  front.addEventListener("pointercancel", end);
}

function render_item(e) {
  const title = e.title || "Senza titolo";
  const secret = main_secret(e);
  const user = user_field(e);
  const on = state.selected === e.id;
  const li = el("li", { class: "swipe" + (on ? " on" : ""), "data-id": e.id });
  const acts = el("div", { class: "swipe-acts", "aria-hidden": "true" }, [
    user ? el("button", {
      class: "swipe-act swipe-act-user", type: "button", tabindex: "-1",
      onclick: () => { close_swipe(li); copy_with_feedback(user.value); }
    }, [glyph("user"), cap(user.label)]) : null,
    el("button", {
      class: "swipe-act swipe-act-del", type: "button", tabindex: "-1",
      onclick: () => { close_swipe(li); delete_entry(e); }
    }, [glyph("trash-2"), "Elimina"])
  ]);
  const main = el("button", {
    class: "item",
    type: "button",
    "aria-current": on ? "true" : null,
    onclick: () => {
      if (li.dataset.moved) return;
      if (li.classList.contains("open")) { close_swipe(li); return; }
      open_entry(e.id);
    }
  }, [
    svc_icon(e.title),
    el("span", { class: "item-main" }, [
      el("span", { class: "item-title", text: title }),
      el("span", { class: "item-sub", text: subtitle(e) })
    ])
  ]);
  const quick = secret ? copy_icons(el("button", {
    class: "quick",
    type: "button",
    "aria-label": "Copia " + secret.label + " di " + title,
    title: "Copia " + secret.label,
    onclick: (ev) => {
      if (li.dataset.moved) return;
      copy_with_feedback(secret.value, ev.currentTarget);
    }
  })) : el("span", { class: "quick-spacer" });
  const front = el("div", { class: "swipe-front" }, [main, quick]);
  li.append(acts, front);
  attach_swipe(li, front, acts);
  return li;
}

function set_query(value) {
  state.query = value;
  $("search").value = value;
  sync_search();
  render_list();
}

function sync_search() {
  const box = $("search").parentNode;
  const has = $("search").value.length > 0;
  box.classList.toggle("has-value", has);
  let clear = box.querySelector(".search-clear");
  if (has && !clear) {
    clear = el("button", { class: "search-clear", type: "button", "aria-label": "Cancella ricerca", onclick: () => { set_query(""); $("search").focus(); } }, el("span", null, glyph("x")));
    box.append(clear);
  } else if (!has && clear) {
    clear.remove();
  }
}

function show_pane(open) {
  const app = $("app");
  if (open && !app.classList.contains("pane-open")) {
    state.list_scroll = window.scrollY;
    app.classList.add("pane-open");
    if (!desk()) window.scrollTo(0, 0);
    return true;
  }
  if (!open && app.classList.contains("pane-open")) {
    app.classList.remove("pane-open");
    if (!desk()) {
      window.scrollTo(0, state.list_scroll);
      const side = document.querySelector(".side");
      side.classList.remove("list-in");
      void side.offsetWidth;
      side.classList.add("list-in");
    }
  }
  return false;
}

let last_view = "";

export function render_pane() {
  const pane = $("pane");
  const view_key = state.view + ":" + (state.view === "edit" ? (state.draft && state.draft.id) : state.selected);
  const same = view_key === last_view;
  last_view = view_key;
  let node;
  if (state.view === "edit") {
    node = render_editor();
    show_pane(true);
  } else if (state.view === "detail" && find_entry(state.selected)) {
    node = render_detail(find_entry(state.selected));
    show_pane(true);
  } else {
    state.view = "list";
    state.selected = null;
    node = el("div", { class: "empty empty-pane" }, [
      el("span", { class: "empty-art" }, glyph("shield")),
      el("p", { class: "empty-title", text: "Seleziona una voce" }),
      el("p", { class: "empty-text", text: "Scegli una voce dall'elenco o creane una nuova. Tutto resta cifrato su questo dispositivo." }),
      el("p", { class: "kbd-hints" }, [
        el("span", null, [el("kbd", { text: "/" }), "Cerca"]),
        el("span", null, [el("kbd", { text: "↑↓" }), "Scorri"]),
        el("span", null, [el("kbd", { text: "Esc" }), "Chiudi"])
      ])
    ]);
    show_pane(false);
  }
  if (!same && state.view !== "list" && !reduced()) node.classList.add("pane-in");
  pane.replaceChildren(node);
  if (desk()) pane.scrollTop = 0;
  $("app").classList.toggle("editing", state.view === "edit");
}

function open_entry(id) {
  if (state.view === "edit" && state.dirty) {
    ask_discard().then((ok) => { if (ok) { state.dirty = false; open_entry(id); } });
    return;
  }
  state.view = "detail";
  state.selected = id;
  state.revealed.clear();
  render_list();
  render_pane();
  const h = $("pane").querySelector("h2");
  if (h) h.focus({ preventScroll: true });
}

function go_list() {
  const was = state.selected;
  state.view = "list";
  state.selected = null;
  state.revealed.clear();
  render_pane();
  render_list();
  if (was) {
    const item = $("list").querySelector('[data-id="' + was + '"] .item');
    if (item) item.focus({ preventScroll: true });
  }
}

function ask_discard() {
  return confirm_box("Scartare le modifiche?", "Le modifiche non salvate andranno perse.", "Scarta", true);
}

function display_value(field) {
  const kind = label_info(field.label).kind;
  if (kind === "date") return format_date(field.value);
  if (kind === "key") return format_key(field.value);
  return field.value;
}

function render_row(f) {
  const kind = label_info(f.label).kind;
  const shown = !f.secret || state.revealed.has(f.id);
  const mono = f.secret || kind === "key" || kind === "pin";
  const real = el("span", { class: "v-real" + (mono ? " mono" : "") + (kind === "note" ? " row-note" : ""), text: shown ? display_value(f) : "" });
  const value = el("span", { class: "row-value" + (shown ? " on" : "") }, f.secret
    ? [el("span", { class: "v-mask", role: "img", "aria-label": "Nascosto", text: "••••••••" }), real]
    : [real]);
  const strong = kind === "password" ? meter("meter-mini") : null;
  if (strong) set_meter(strong, f.value, "", true);
  const copy_btn = el("button", {
    class: "row-copy",
    type: "button",
    title: "Copia",
    onclick: (ev) => copy_with_feedback(f.value, ev.currentTarget)
  }, [
    el("span", { class: "row-text" }, [
      el("span", { class: "row-label" }, [el("span", { class: "lbl-main", text: cap(f.label) }), el("span", { class: "lbl-done", "aria-hidden": "true", text: "Copiato" })]),
      value,
      strong
    ]),
    copy_icons(el("span", { class: "copy-ico", "aria-hidden": "true" })),
    el("span", { class: "sr-only", text: "Copia" })
  ]);
  let hide_timer = null;
  const eye_btn = f.secret ? eye_icons(el("button", {
    class: "icon-btn row-eye",
    type: "button",
    "aria-pressed": shown ? "true" : "false",
    "aria-label": (shown ? "Nascondi " : "Mostra ") + f.label,
    title: shown ? "Nascondi" : "Mostra",
    onclick: (ev) => {
      const b = ev.currentTarget;
      const now = !state.revealed.has(f.id);
      clearTimeout(hide_timer);
      if (now) {
        state.revealed.add(f.id);
        real.textContent = display_value(f);
        requestAnimationFrame(() => value.classList.add("on"));
      } else {
        state.revealed.delete(f.id);
        value.classList.remove("on");
        hide_timer = setTimeout(() => { if (!state.revealed.has(f.id)) real.textContent = ""; }, reduced() ? 0 : 260);
      }
      haptic();
      b.title = now ? "Nascondi" : "Mostra";
      b.setAttribute("aria-pressed", now ? "true" : "false");
      b.setAttribute("aria-label", (now ? "Nascondi " : "Mostra ") + f.label);
    }
  })) : null;
  return el("li", { class: "row" }, [copy_btn, eye_btn]);
}

function render_detail(entry) {
  const rows = entry.fields.filter((f) => f.value !== "").map(render_row);
  const updated = new Date(entry.updated).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  const art = el("article", { class: "detail" }, [
    el("div", { class: "pane-bar" }, [
      el("button", { class: "btn btn-ghost back", type: "button", onclick: go_list }, [glyph("chevron-left"), "Voci"]),
      el("span", { class: "spacer" }),
      el("button", { class: "btn btn-ghost", type: "button", text: "Modifica", onclick: () => start_edit(entry) })
    ]),
    el("header", { class: "hero" }, [
      svc_icon(entry.title, "xl"),
      el("h2", { class: "hero-title", tabindex: "-1", text: entry.title || "Senza titolo" }),
      el("p", { class: "hero-meta" }, [
        el("span", { class: "tag", text: cap(category_name(entry.category)) }),
        el("span", { text: "Modificata il " + updated })
      ])
    ]),
    rows.length
      ? el("ul", { class: "group rows" }, rows)
      : el("div", { class: "group" }, [
        el("p", { class: "edit-empty", text: "Nessun campo ancora." }),
        el("button", { class: "btn-row", type: "button", onclick: () => start_edit(entry) }, [glyph("plus"), "Aggiungi campi"])
      ]),
    el("div", { class: "group" }, el("button", { class: "btn-row btn-row-danger", type: "button", onclick: () => delete_entry(entry) }, [glyph("trash-2"), "Elimina voce"]))
  ]);
  const color = svc_color(entry.title);
  if (color) art.style.setProperty("--brand", color);
  return art;
}

async function delete_entry(entry) {
  const ok = await confirm_box("Eliminare " + (entry.title || "questa voce") + "?", "La voce verrà eliminata da questo dispositivo. Non si può annullare.", "Elimina", true);
  if (!ok) return;
  const d = vault.data();
  const before = d.entries;
  d.entries = d.entries.filter((e) => e.id !== entry.id);
  try {
    await vault.save();
  } catch (e) {
    d.entries = before;
    haptic("error");
    toast("Eliminazione non riuscita. Riprova.", "error");
    return;
  }
  state.dirty = false;
  haptic("success");
  render_filters();
  go_list();
  toast("Voce eliminata");
}

export function start_new() {
  if (state.view === "edit" && state.dirty) {
    ask_discard().then((ok) => { if (ok) { state.dirty = false; start_new(); } });
    return;
  }
  state.draft = new_entry(templates[0]);
  state.template = templates[0].name;
  state.touched = new Set();
  state.is_new = true;
  state.dirty = false;
  state.view = "edit";
  render_list();
  render_pane();
  const t = $("pane").querySelector("#edit-title");
  if (t) t.focus({ preventScroll: true });
}

function start_edit(entry) {
  state.draft = JSON.parse(JSON.stringify(entry));
  state.touched = new Set(entry.fields.map((f) => f.id));
  state.is_new = false;
  state.dirty = false;
  state.view = "edit";
  render_pane();
}

async function cancel_edit() {
  if (state.dirty && !(await ask_discard())) return;
  state.dirty = false;
  state.draft = null;
  if (state.is_new) go_list();
  else { state.view = "detail"; render_pane(); }
}

async function save_edit() {
  const d = state.draft;
  const pane = $("pane");
  const err = pane.querySelector("#edit-error");
  const title_input = pane.querySelector("#edit-title");
  d.title = d.title.trim();
  if (!d.title) {
    err.textContent = "Scrivi un titolo, es. Revolut.";
    title_input.setAttribute("aria-invalid", "true");
    shake(title_input.closest(".group"));
    haptic("error");
    title_input.focus();
    return;
  }
  d.fields = d.fields
    .map((f) => ({ id: f.id, label: f.label.trim().toLowerCase() || "campo", value: f.value, secret: !!f.secret }))
    .filter((f) => f.value !== "" || f.label !== "campo");
  d.updated = new Date().toISOString();
  const data = vault.data();
  const before = data.entries.slice();
  const i = data.entries.findIndex((e) => e.id === d.id);
  if (i >= 0) data.entries[i] = d;
  else data.entries.push(d);
  const btn = pane.querySelector("#edit-save");
  set_busy(btn, true);
  try {
    await vault.save();
  } catch (e) {
    data.entries = before;
    set_busy(btn, false);
    err.textContent = "Salvataggio non riuscito. Riprova.";
    haptic("error");
    return;
  }
  state.dirty = false;
  state.draft = null;
  state.view = "detail";
  state.selected = d.id;
  state.revealed.clear();
  haptic("success");
  render_filters();
  render_list();
  render_pane();
  toast("Salvato");
}

function mark_dirty() {
  state.dirty = true;
}

function value_input(field, index) {
  const kind = label_info(field.label).kind;
  const id = "value-" + field.id;
  const common = {
    id: id,
    class: "input" + (field.secret || kind === "key" || kind === "pin" ? " mono" : ""),
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
    "aria-label": "Valore di " + (field.label || "campo " + (index + 1)),
    oninput: (ev) => { field.value = ev.target.value; mark_dirty(); }
  };
  if (kind === "note") {
    const t = el("textarea", Object.assign({}, common, { rows: "3", spellcheck: "true", autocapitalize: "sentences" }));
    t.value = field.value;
    return t;
  }
  let type = "text";
  if (kind === "date") type = "date";
  else if (field.secret) type = "password";
  else if (kind === "email") type = "email";
  const extra = { type: type, value: field.value };
  if (kind === "pin") extra.inputmode = "numeric";
  if (kind === "key") extra.placeholder = "xxxx-xxxx-xxxx-xxxx";
  if (kind === "email") extra.inputmode = "email";
  return el("input", Object.assign({}, common, extra));
}

function render_field_editor(field, index) {
  const kind = label_info(field.label).kind;
  const input = value_input(field, index);
  let body = input;
  if (field.secret && kind !== "note") {
    const eye = eye_icons(el("button", { class: "pw-eye", type: "button", "aria-label": "Mostra password", "aria-pressed": "false" }));
    wire_pw(eye, input);
    body = el("div", { class: "pw" }, [input, eye]);
  }
  const tools = [];
  if (kind === "password") {
    const m = meter();
    set_meter(m, field.value, "Nessuna password");
    input.addEventListener("input", () => set_meter(m, input.value, "Nessuna password"));
    tools.push(m);
    tools.push(el("button", {
      class: "btn btn-small", type: "button",
      onclick: () => open_generator((pw) => {
        field.value = pw;
        input.value = pw;
        set_meter(m, pw, "Nessuna password");
        mark_dirty();
      })
    }, [glyph("key"), "Genera"]));
  }
  const label_id = "label-" + field.id;
  return el("li", { class: "group edit-field" }, [
    el("div", { class: "edit-field-top" }, [
      el("input", {
        id: label_id,
        class: "input input-bare input-label",
        type: "text",
        value: cap(field.label),
        list: "label-list",
        placeholder: "Etichetta",
        autocomplete: "off",
        autocapitalize: "sentences",
        "aria-label": "Etichetta del campo " + (index + 1),
        oninput: (ev) => { field.label = ev.target.value; mark_dirty(); },
        onchange: () => {
          if (!state.touched.has(field.id)) field.secret = label_info(field.label).secret;
          render_fields();
        }
      }),
      el("label", { class: "switch-label" }, [
        el("span", { text: "Segreto" }),
        el("span", { class: "switch" }, [
          el("input", {
            type: "checkbox",
            role: "switch",
            checked: field.secret,
            "aria-label": "Campo segreto",
            onchange: (ev) => { field.secret = ev.target.checked; state.touched.add(field.id); mark_dirty(); haptic(); render_fields(); }
          }),
          el("span", { class: "switch-ui", "aria-hidden": "true" })
        ])
      ]),
      el("button", {
        class: "icon-btn icon-btn-danger",
        type: "button",
        "aria-label": "Rimuovi campo " + (field.label || index + 1),
        title: "Rimuovi",
        onclick: () => {
          state.draft.fields = state.draft.fields.filter((f) => f.id !== field.id);
          mark_dirty();
          render_fields();
        }
      }, glyph("trash-2"))
    ]),
    el("div", { class: "edit-field-body" }, [
      body,
      tools.length ? el("div", { class: "edit-field-tools" }, tools) : null
    ])
  ]);
}

function no_fields() {
  return el("li", { class: "group edit-empty", text: "Nessun campo. Aggiungine uno qui sotto." });
}

function render_fields() {
  const box = $("pane").querySelector("#edit-fields");
  if (!box) return;
  const items = state.draft.fields.map(render_field_editor);
  if (!items.length) items.push(no_fields());
  box.replaceChildren(...items);
}

function add_field(label) {
  const f = new_field(label);
  state.draft.fields.push(f);
  mark_dirty();
  render_fields();
  const items = $("pane").querySelectorAll("#edit-fields > li");
  if (items.length && !reduced()) items[items.length - 1].classList.add("pane-in");
  const target = $("pane").querySelector(label ? "#value-" + f.id : "#label-" + f.id);
  if (target) target.focus();
}

function render_editor() {
  const d = state.draft;
  const head = el("div", { class: "pane-bar" }, [
    el("button", { class: "btn btn-ghost", type: "button", text: "Annulla", onclick: cancel_edit }),
    el("span", { class: "pane-bar-title", text: state.is_new ? "Nuova voce" : "Modifica" }),
    el("button", { id: "edit-save", class: "btn btn-ghost btn-strong", type: "button", onclick: save_edit }, el("span", { text: "Salva" }))
  ]);

  const template_box = state.is_new ? el("div", { class: "block" }, [
    el("p", { class: "block-title", text: "Tipo" }),
    el("div", { class: "chips chips-wrap", role: "group", "aria-label": "Tipo di voce" }, templates.map((t) => el("button", {
      class: "chip" + (state.template === t.name ? " chip-on" : ""), type: "button", text: cap(t.name),
      "aria-pressed": state.template === t.name ? "true" : "false",
      onclick: () => {
        state.template = t.name;
        const values = {};
        for (const f of d.fields) if (f.value) values[f.label.trim().toLowerCase()] = f.value;
        d.category = t.category;
        d.fields = t.fields.map((name) => {
          const f = new_field(name);
          if (values[name]) f.value = values[name];
          return f;
        });
        mark_dirty();
        haptic();
        render_pane();
      }
    })))
  ]) : null;

  const cat_box = el("div", { class: "block" }, [
    el("p", { class: "block-title", id: "cat-label", text: "Categoria" }),
    el("div", { class: "chips chips-wrap", role: "radiogroup", "aria-labelledby": "cat-label" }, categories.map((c) => el("button", {
      class: "chip" + (d.category === c.id ? " chip-on" : ""),
      type: "button",
      role: "radio",
      "aria-checked": d.category === c.id ? "true" : "false",
      text: cap(c.name),
      onclick: (ev) => {
        d.category = c.id;
        mark_dirty();
        haptic();
        for (const b of ev.currentTarget.parentNode.children) {
          const on = b === ev.currentTarget;
          b.classList.toggle("chip-on", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        }
      }
    })))
  ]);

  const add_box = el("div", { class: "block" }, [
    el("p", { class: "block-title", text: "Aggiungi campo" }),
    el("div", { class: "chips chips-wrap" }, labels.map((l) => el("button", {
      class: "chip chip-add", type: "button", onclick: () => add_field(l.name)
    }, [glyph("plus"), cap(l.name)])).concat([el("button", { class: "chip chip-add", type: "button", onclick: () => add_field("") }, [glyph("plus"), "Personalizzata"])]))
  ]);

  return el("div", { class: "editor" }, [
    head,
    template_box,
    el("div", { class: "block" }, [
      el("label", { class: "block-title", for: "edit-title", text: "Titolo" }),
      el("div", { class: "group title-row" }, [
        el("span", { id: "edit-svc", class: "svc-slot" }, svc_icon(d.title, "md")),
        el("input", {
          id: "edit-title", class: "input input-bare input-title", type: "text", value: d.title, placeholder: "es. Revolut",
          autocomplete: "off", autocapitalize: "sentences", "aria-describedby": "edit-error",
          oninput: (ev) => {
            d.title = ev.target.value;
            mark_dirty();
            ev.target.removeAttribute("aria-invalid");
            $("edit-svc").replaceChildren(svc_icon(d.title, "md"));
            $("pane").querySelector("#edit-error").textContent = "";
          }
        })
      ]),
      el("p", { id: "edit-error", class: "error", role: "alert" })
    ]),
    cat_box,
    el("div", { class: "block" }, [
      el("p", { class: "block-title", text: "Campi" }),
      el("ul", { id: "edit-fields", class: "edit-fields" }, d.fields.length ? d.fields.map(render_field_editor) : [no_fields()])
    ]),
    add_box,
    !state.is_new ? el("div", { class: "group" }, el("button", { class: "btn-row btn-row-danger", type: "button", onclick: () => delete_entry(find_entry(d.id) || d) }, [glyph("trash-2"), "Elimina voce"])) : null,
    el("datalist", { id: "label-list" }, labels.map((l) => el("option", { value: cap(l.name) })))
  ]);
}

function open_generator(on_use) {
  gen_target = on_use || null;
  $("gen-use").textContent = gen_target ? "Usa questa password" : "Copia e chiudi";
  refresh_generator();
  open_sheet($("gen-dialog"));
  $("gen-use").focus();
}

function refresh_generator() {
  const len = parseInt($("gen-len").value, 10);
  const range = $("gen-len");
  $("gen-len-value").textContent = String(len);
  range.style.setProperty("--p", ((len - range.min) / (range.max - range.min)) * 100 + "%");
  const pw = make_password(len, $("gen-num").checked, $("gen-sym").checked);
  const out = $("gen-out");
  out.replaceChildren(...Array.from(pw, (ch) => {
    if (/[0-9]/.test(ch)) return el("span", { class: "c-num", text: ch });
    if (/[^a-zA-Z]/.test(ch)) return el("span", { class: "c-sym", text: ch });
    return ch;
  }));
  out.classList.remove("swap");
  void out.offsetWidth;
  if (!reduced()) out.classList.add("swap");
  set_meter($("gen-meter"), pw);
}

export function close_dialogs() {
  for (const d of document.querySelectorAll("dialog")) {
    if (d.cancel_close) d.cancel_close();
    if (d.open) d.close();
  }
}

export function reset() {
  state.view = "list";
  state.selected = null;
  state.draft = null;
  state.is_new = false;
  state.dirty = false;
  state.query = "";
  state.filter = "tutte";
  state.revealed.clear();
  state.touched = new Set();
  gen_target = null;
  bio_ready = null;
  open_swipe = null;
  bio_forget_pending();
  $("bio-box").replaceChildren();
  $("search").value = "";
  sync_search();
  $("list").replaceChildren();
  $("pane").replaceChildren();
  $("gen-out").textContent = "";
  $("app").classList.remove("pane-open", "editing", "scrolled");
  last_view = "";
}

export function show_app() {
  render_filters();
  render_list();
  render_pane();
}

function download(name, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function export_backup() {
  const text = await vault.make_backup();
  const name = "keep-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  const file = new File([text], name, { type: "application/json" });
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      toast("Backup pronto");
    } catch (e) {
      if (e.name !== "AbortError") download(name, text);
    }
  } else {
    download(name, text);
    toast("Backup scaricato");
  }
  haptic("success");
  fill_settings();
}

let pending_import = null;

export function bio_error_text(e) {
  const n = e && (e.name || "");
  const m = e && e.message;
  if (n === "NotAllowedError" || n === "AbortError") return "Operazione annullata.";
  if (m === "no_prf") return "Questo dispositivo non supporta lo sblocco con " + bio_name() + " per keep. Serve Safari su iOS 18.4+ o macOS 15+ con il Portachiavi iCloud attivo.";
  if (m === "wrong_password") return "Password sbagliata.";
  if (n === "InvalidStateError") return "Esiste già una passkey di keep su questo dispositivo. Riprova.";
  return "Non è stato possibile attivare " + bio_name() + ". Riprova.";
}

function bio_head(name, tag) {
  return el("div", { class: "bio-on" }, [
    el("span", { class: "bio-title" }, [el("span", { class: "row-info-icon tone-green" }, glyph("face-id")), "Sblocco con " + name]),
    tag
  ]);
}

async function render_bio(step, error) {
  const box = $("bio-box");
  const fill_box = (...nodes) => box.replaceChildren(...nodes.filter(Boolean));
  const name = bio_name();
  const err = error ? el("p", { class: "error", role: "alert", text: error }) : null;
  if (!(await bio_possible())) {
    fill_box(bio_head(name, el("span", { class: "tag", text: "Non disponibile" })), el("p", { class: "bio-text", text: "Questo browser non supporta lo sblocco con " + name + "." }));
    return;
  }
  const on = await bio_on();
  if (on && !step) {
    fill_box(
      bio_head(name, el("span", { class: "tag tag-green", text: "Attivo" })),
      el("button", { class: "btn btn-soft btn-wide", type: "button", text: "Disattiva " + name, onclick: async () => {
        await bio_off();
        haptic();
        toast(cap(name) + " disattivato");
        render_bio();
      } })
    );
    return;
  }
  if (step === "pass") {
    const input = el("input", { id: "bio-pass", class: "input", type: "password", autocomplete: "off", "aria-label": "Password master" });
    const eye = eye_icons(el("button", { class: "pw-eye", type: "button", "aria-label": "Mostra password", "aria-pressed": "false" }));
    wire_pw(eye, input);
    const go = async () => {
      const btn = box.querySelector(".btn-primary");
      set_busy(btn, true);
      const ok = await vault.check_password(input.value);
      if (!ok) { haptic("error"); render_bio("pass", "Password sbagliata."); return; }
      bio_ready = input.value;
      render_bio("create");
    };
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); go(); } });
    fill_box(
      bio_head(name, null),
      el("p", { class: "bio-text", text: "Per attivarlo conferma la password master." }),
      el("div", { class: "pw" }, [input, eye]),
      err,
      el("div", { class: "sheet-actions" }, [
        el("button", { class: "btn btn-soft", type: "button", text: "Annulla", onclick: () => { bio_ready = null; render_bio(); } }),
        el("button", { class: "btn btn-primary", type: "button", onclick: go }, el("span", { text: "Continua" }))
      ])
    );
    setTimeout(() => input.focus(), 50);
    return;
  }
  if (step === "create" || step === "confirm") {
    const is_confirm = step === "confirm";
    fill_box(
      bio_head(name, null),
      el("p", { class: "bio-text", text: is_confirm ? "Ancora un tocco per finire." : "Ora conferma con " + name + "." }),
      err,
      el("button", { class: "btn btn-primary btn-wide", type: "button", onclick: async () => {
        try {
          if (is_confirm) {
            await bio_confirm();
          } else {
            const res = await bio_create(bio_ready);
            if (res === "confirm") { render_bio("confirm"); return; }
          }
          bio_ready = null;
          haptic("success");
          toast(cap(name) + " attivato");
          render_bio();
        } catch (e) {
          haptic("error");
          render_bio(step, bio_error_text(e));
        }
      } }, [glyph("face-id"), is_confirm ? "Conferma con " + name : "Usa " + name]),
      el("button", { class: "btn btn-link btn-wide", type: "button", text: "Annulla", onclick: () => { bio_ready = null; bio_forget_pending(); render_bio(); } })
    );
    return;
  }
  fill_box(
    bio_head(name, el("span", { class: "tag", text: "Spento" })),
    el("p", { class: "bio-text", text: "Apri keep con " + name + " invece di scrivere ogni volta la password master. La password resta valida e serve sempre per i backup." }),
    err,
    el("button", { class: "btn btn-soft btn-wide", type: "button", text: "Attiva " + name, onclick: () => render_bio("pass") })
  );
}

let bio_ready = null;

async function fill_settings() {
  const d = vault.data();
  if (!d) return;
  bio_ready = null;
  bio_forget_pending();
  render_bio();
  $("info-backup").textContent = d.last_backup
    ? new Date(d.last_backup).toLocaleString("it-IT", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "Mai";
  $("info-count").textContent = String(d.entries.length);
  let persisted = false;
  try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch (e) {}
  $("info-persist").textContent = persisted ? "Attiva" : "Non garantita";
}

export async function read_file(file) {
  if (!file) throw new Error("no_file");
  if (file.size > 20 * 1024 * 1024) throw new Error("bad_file");
  return file.text();
}

export function error_text(e) {
  const m = e && e.message;
  if (m === "wrong_password") return "Password sbagliata.";
  if (m === "bad_file") return "Questo file non è un backup di Keep.";
  if (m === "no_file") return "Scegli un file di backup.";
  return "Qualcosa è andato storto. Riprova.";
}

let paste_result = null;
let paste_timer = null;

function open_paste() {
  close_dialogs();
  $("paste-text").value = "";
  paste_result = null;
  render_paste();
  open_sheet($("paste-dialog"));
  $("paste-text").focus();
}

function render_paste() {
  const box = $("paste-preview");
  const add = $("paste-add");
  const text = $("paste-text").value;
  if (!text.trim()) {
    paste_result = null;
    box.replaceChildren();
    add.disabled = true;
    add.textContent = "Aggiungi";
    return;
  }
  paste_result = parse_text(text);
  const list = paste_result.entries;
  const existing = entries();
  const fields = list.reduce((n, e) => n + e.fields.length, 0);
  const items = list.map((e) => {
    const twin = existing.some((x) => (x.title || "").toLowerCase() === e.title.toLowerCase());
    return el("li", { class: "paste-item" }, [
      el("span", { class: "paste-title" }, [e.title, twin ? el("span", { class: "tag tag-accent", text: "Unisci" }) : null]),
      el("span", { class: "paste-meta", text: cap(category_name(e.category)) + " · " + e.fields.map((f) => cap(f.label)).join(", ") })
    ]);
  });
  const parts = [el("p", { class: "paste-count", text: list.length + (list.length === 1 ? " voce, " : " voci, ") + fields + (fields === 1 ? " campo" : " campi") })];
  if (items.length) parts.push(el("ul", { class: "group paste-list" }, items));
  if (paste_result.bad.length) {
    parts.push(el("p", { class: "error", text: paste_result.bad.length === 1 ? "1 riga non riconosciuta:" : paste_result.bad.length + " righe non riconosciute:" }));
    parts.push(el("ul", { class: "paste-bad" }, paste_result.bad.map((b) => el("li", { text: "Riga " + b.line + ": " + b.text.slice(0, 14) + (b.text.length > 14 ? "…" : "") }))));
  }
  box.replaceChildren(...parts);
  add.disabled = list.length === 0;
  add.textContent = list.length ? "Aggiungi " + list.length + (list.length === 1 ? " voce" : " voci") : "Aggiungi";
}

async function add_pasted() {
  if (!paste_result || !paste_result.entries.length) return;
  const data = vault.data();
  const res = merge_into(data.entries, paste_result.entries);
  await vault.save();
  close_sheet($("paste-dialog"));
  state.view = "list";
  state.selected = null;
  state.filter = "tutte";
  state.query = "";
  $("search").value = "";
  sync_search();
  render_filters();
  render_list();
  render_pane();
  haptic("success");
  const bits = [];
  if (res.added) bits.push(res.added + (res.added === 1 ? " voce aggiunta" : " voci aggiunte"));
  if (res.updated) bits.push(res.updated + (res.updated === 1 ? " voce aggiornata" : " voci aggiornate"));
  toast(bits.length ? bits.join(" · ") : "Niente di nuovo da aggiungere", bits.length ? "ok" : "info");
}

function set_theme_seg(forced) {
  const mode = forced || (window.keep_theme ? window.keep_theme.get() : "auto");
  const seg = $("theme-seg");
  seg.dataset.active = mode;
  for (const b of seg.querySelectorAll(".seg-btn")) {
    b.setAttribute("aria-checked", b.dataset.themeMode === mode ? "true" : "false");
    b.tabIndex = b.dataset.themeMode === mode ? 0 : -1;
  }
}

function pick_theme(mode) {
  if (!window.keep_theme || window.keep_theme.get() === mode) return;
  const apply = () => window.keep_theme.set(mode);
  haptic();
  if (document.startViewTransition && !reduced()) document.startViewTransition(apply);
  else apply();
  set_theme_seg(mode);
}

let seg_dragged = false;

function seg_drag(seg) {
  const order = ["auto", "light", "dark"];
  let id = null;
  let x0 = 0;
  let last_x = 0;
  let last_t = 0;
  let moved = false;
  let w = 0;
  let left = 0;
  let pos = 0;
  const clear = () => {
    seg.classList.remove("pressing", "dragging");
    seg.style.removeProperty("--tx");
    seg.style.removeProperty("--sx");
    seg.style.removeProperty("--sy");
  };
  seg.addEventListener("pointerdown", (ev) => {
    if (ev.button > 0) return;
    const r = seg.getBoundingClientRect();
    w = (r.width - 6) / 3;
    left = r.left + 3;
    id = ev.pointerId;
    x0 = ev.clientX;
    last_x = ev.clientX;
    last_t = performance.now();
    moved = false;
    seg_dragged = false;
    seg.classList.add("pressing");
  });
  seg.addEventListener("pointermove", (ev) => {
    if (ev.pointerId !== id) return;
    if (!moved && Math.abs(ev.clientX - x0) > 6) {
      moved = true;
      seg.classList.add("dragging");
      try { seg.setPointerCapture(id); } catch (e) {}
    }
    if (!moved) return;
    pos = Math.max(0, Math.min(2 * w, ev.clientX - left - w / 2));
    seg.style.setProperty("--tx", pos + "px");
    const now = performance.now();
    const speed = Math.abs(ev.clientX - last_x) / Math.max(1, now - last_t);
    last_x = ev.clientX;
    last_t = now;
    if (!reduced()) {
      const sx = 1.06 + Math.min(0.2, speed * 0.12);
      seg.style.setProperty("--sx", sx.toFixed(3));
      seg.style.setProperty("--sy", (0.92 - (sx - 1.06) * 0.5).toFixed(3));
    }
  });
  const end = (ev) => {
    if (ev.pointerId !== id) return;
    id = null;
    if (moved) {
      seg_dragged = true;
      setTimeout(() => { seg_dragged = false; }, 80);
      const pick = order[Math.round(pos / w)];
      clear();
      if (pick === window.keep_theme.get()) set_theme_seg();
      else pick_theme(pick);
    } else {
      clear();
    }
  };
  seg.addEventListener("pointerup", end);
  seg.addEventListener("pointercancel", end);
}

function editing_text(target) {
  return target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));
}

function on_key(ev) {
  if (!vault.is_open() || $("app").hidden) return;
  const open_dialog = document.querySelector("dialog[open]");
  const mod = ev.metaKey || ev.ctrlKey;
  if (open_dialog) return;
  if (mod && ev.key.toLowerCase() === "k") {
    ev.preventDefault();
    if (state.view !== "edit") { if (!desk() && state.view !== "list") go_list(); $("search").focus(); $("search").select(); }
    return;
  }
  if (mod && ev.key.toLowerCase() === "s" && state.view === "edit") {
    ev.preventDefault();
    save_edit();
    return;
  }
  if (ev.key === "/" && !editing_text(ev.target) && state.view !== "edit") {
    ev.preventDefault();
    if (!desk() && state.view !== "list") go_list();
    $("search").focus();
    return;
  }
  if (ev.key === "Escape") {
    if (ev.target === $("search")) {
      if ($("search").value) set_query("");
      else $("search").blur();
      return;
    }
    if (state.view === "edit") { cancel_edit(); return; }
    if (state.view === "detail") { go_list(); return; }
  }
}

function on_list_key(ev) {
  if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp" && ev.key !== "Home" && ev.key !== "End") return;
  const items = Array.from($("list").querySelectorAll(".item"));
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  let next = 0;
  if (ev.key === "ArrowDown") next = i < 0 ? 0 : Math.min(items.length - 1, i + 1);
  if (ev.key === "ArrowUp") next = i < 0 ? 0 : Math.max(0, i - 1);
  if (ev.key === "End") next = items.length - 1;
  ev.preventDefault();
  items[next].focus();
  items[next].scrollIntoView({ block: "nearest" });
}

export function setup_ui() {
  fill_glyphs(document);
  setup_sheets();
  for (const b of document.querySelectorAll(".pw-eye[data-for]")) {
    eye_icons(b);
    wire_pw(b, $(b.dataset.for));
  }
  $("settings-btn").replaceChildren(glyph("settings"));
  $("gen-btn").replaceChildren(glyph("key"));
  $("lock-btn").append(glyph("lock"));

  const on_scroll = () => $("app").classList.toggle("scrolled", window.scrollY > 4);
  window.addEventListener("scroll", on_scroll, { passive: true });
  on_scroll();
  for (const box of document.querySelectorAll(".side, .pane")) {
    box.addEventListener("scroll", () => box.classList.toggle("scrolled", box.scrollTop > 4), { passive: true });
  }
  document.addEventListener("keydown", on_key);
  $("list").addEventListener("keydown", on_list_key);
  $("search").addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown") {
      const first = $("list").querySelector(".item");
      if (first) { ev.preventDefault(); first.focus(); }
    }
    if (ev.key === "Enter") {
      const items = $("list").querySelectorAll(".item");
      if (items.length === 1) { ev.preventDefault(); items[0].click(); }
    }
  });
  document.addEventListener("pointerdown", (ev) => {
    if (open_swipe && !open_swipe.contains(ev.target)) close_swipe(open_swipe);
  }, { passive: true });

  $("paste-btn").addEventListener("click", open_paste);
  $("paste-text").addEventListener("input", () => {
    clearTimeout(paste_timer);
    paste_timer = setTimeout(render_paste, 120);
  });
  $("paste-cancel").addEventListener("click", () => close_sheet($("paste-dialog")));
  $("paste-add").addEventListener("click", () => {
    const btn = $("paste-add");
    set_busy(btn, true);
    add_pasted().catch(() => { haptic("error"); toast("Importazione non riuscita", "error"); }).finally(() => set_busy(btn, false));
  });
  $("paste-dialog").addEventListener("close", () => {
    clearTimeout(paste_timer);
    $("paste-text").value = "";
    $("paste-preview").replaceChildren();
    paste_result = null;
  });

  $("search").addEventListener("input", (ev) => { state.query = ev.target.value; sync_search(); render_list(); });
  $("new-btn").addEventListener("click", start_new);
  $("gen-btn").addEventListener("click", () => open_generator(null));

  $("gen-len").addEventListener("input", refresh_generator);
  $("gen-num").addEventListener("change", () => { haptic(); refresh_generator(); });
  $("gen-sym").addEventListener("change", () => { haptic(); refresh_generator(); });
  $("gen-again").addEventListener("click", (ev) => {
    const b = ev.currentTarget;
    b.classList.remove("is-spin");
    void b.offsetWidth;
    b.classList.add("is-spin");
    haptic();
    refresh_generator();
  });
  $("gen-copy").addEventListener("click", (ev) => {
    const b = ev.currentTarget;
    copy_with_feedback($("gen-out").textContent);
    b.querySelector(".btn-label").textContent = "Copiato";
    b.classList.add("btn-done");
    setTimeout(() => { b.querySelector(".btn-label").textContent = "Copia"; b.classList.remove("btn-done"); }, 1400);
  });
  $("gen-close").addEventListener("click", () => close_sheet($("gen-dialog")));
  $("gen-use").addEventListener("click", () => {
    const pw = $("gen-out").textContent;
    if (gen_target) {
      gen_target(pw);
      haptic("success");
    } else {
      copy_with_feedback(pw);
    }
    gen_target = null;
    close_sheet($("gen-dialog"));
  });
  $("gen-dialog").addEventListener("close", () => { $("gen-out").textContent = ""; gen_target = null; });

  for (const b of document.querySelectorAll("#theme-seg .seg-btn")) {
    b.addEventListener("click", () => {
      if (seg_dragged) return;
      pick_theme(b.dataset.themeMode);
    });
  }
  seg_drag($("theme-seg"));
  $("theme-seg").addEventListener("keydown", (ev) => {
    const order = ["auto", "light", "dark"];
    const i = order.indexOf($("theme-seg").dataset.active || window.keep_theme.get());
    let n = -1;
    if (ev.key === "ArrowRight" || ev.key === "ArrowDown") n = (i + 1) % 3;
    if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") n = (i + 2) % 3;
    if (n < 0) return;
    ev.preventDefault();
    pick_theme(order[n]);
    $("theme-seg").querySelector('[data-theme-mode="' + order[n] + '"]').focus();
  });

  $("settings-btn").addEventListener("click", () => { set_theme_seg(); fill_settings(); open_sheet($("settings-dialog")); });
  $("settings-close").addEventListener("click", () => close_sheet($("settings-dialog")));
  $("settings-dialog").addEventListener("close", () => { bio_ready = null; bio_forget_pending(); $("bio-box").replaceChildren(); });
  $("export-btn").addEventListener("click", () => {
    const btn = $("export-btn");
    set_busy(btn, true);
    export_backup().catch(() => { haptic("error"); toast("Esportazione non riuscita", "error"); }).finally(() => set_busy(btn, false));
  });
  $("import-btn").addEventListener("click", () => { $("import-file").value = ""; $("import-file").click(); });
  $("import-file").addEventListener("change", async (ev) => {
    try {
      pending_import = vault.parse_backup(await read_file(ev.target.files[0]));
    } catch (e) {
      haptic("error");
      toast(error_text(e), "error");
      return;
    }
    close_sheet($("settings-dialog"));
    $("import-count").textContent = String(entries().length);
    $("import-pass").value = "";
    $("import-pass").type = "password";
    $("import-error").textContent = "";
    open_sheet($("import-dialog"));
    $("import-pass").focus();
  });
  $("import-cancel").addEventListener("click", () => close_sheet($("import-dialog")));
  $("import-dialog").addEventListener("close", () => { pending_import = null; $("import-pass").value = ""; });
  $("import-pass").addEventListener("input", () => { $("import-error").textContent = ""; $("import-pass").removeAttribute("aria-invalid"); });
  $("import-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!pending_import) return;
    const btn = ev.target.querySelector("[type=submit]");
    set_busy(btn, true);
    try {
      const opened = await vault.read_backup(pending_import, $("import-pass").value);
      await vault.replace_with(opened);
      close_sheet($("import-dialog"));
      reset();
      show_app();
      haptic("success");
      toast("Backup importato · " + vault.data().entries.length + " voci");
    } catch (e) {
      $("import-error").textContent = error_text(e);
      $("import-pass").setAttribute("aria-invalid", "true");
      shake($("import-pass").closest(".field"));
      haptic("error");
    } finally {
      set_busy(btn, false);
    }
  });
}
