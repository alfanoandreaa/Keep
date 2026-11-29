import { categories, labels, templates, label_info, category_name, new_entry, new_field, format_date, format_key } from "./data.js";
import { make_password } from "./crypto.js";
import * as vault from "./vault.js";
import { svc_icon, svc_color } from "./icons.js";
import { glyph } from "./glyphs.js";
import { parse_text, merge_into } from "./importer.js";
import { bio_name, bio_possible, bio_on, bio_create, bio_confirm, bio_forget_pending, bio_off } from "./bio.js";

const $ = (id) => document.getElementById(id);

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

export function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast_timer);
  toast_timer = setTimeout(() => t.classList.remove("show"), 1800);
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
  const yes = $("confirm-yes");
  yes.textContent = ok_label || "ok";
  yes.className = "btn " + (danger ? "btn-danger" : "btn-primary");
  return new Promise((resolve) => {
    const done = (value) => {
      yes.onclick = null;
      $("confirm-no").onclick = null;
      d.onclose = null;
      if (d.open) d.close();
      resolve(value);
    };
    yes.onclick = () => done(true);
    $("confirm-no").onclick = () => done(false);
    d.onclose = () => done(false);
    d.showModal();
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

function matches(entry, q) {
  if (!q) return true;
  const parts = [entry.title, category_name(entry.category)];
  for (const f of entry.fields) {
    parts.push(f.label);
    if (!f.secret) parts.push(f.value);
  }
  return parts.join(" ").toLowerCase().includes(q);
}

function render_filters() {
  const box = $("filters");
  const all = [{ id: "tutte", name: "tutte" }].concat(categories);
  box.replaceChildren(...all.map((c) => el("button", {
    class: "chip" + (state.filter === c.id ? " chip-on" : ""),
    type: "button",
    role: "radio",
    "aria-checked": state.filter === c.id ? "true" : "false",
    text: cap(c.name),
    onclick: () => { state.filter = c.id; render_filters(); render_list(); }
  })));
}

export function render_list() {
  const list = $("list");
  const q = state.query.trim().toLowerCase();
  const all = entries();
  const shown = all
    .filter((e) => state.filter === "tutte" || e.category === state.filter)
    .filter((e) => matches(e, q))
    .sort((a, b) => (a.title || "").localeCompare(b.title || "", "it", { sensitivity: "base" }));

  list.classList.toggle("list-empty", shown.length === 0);
  if (all.length === 0) {
    list.replaceChildren(el("li", { class: "empty" }, [
      el("p", { text: "Ancora niente qui." }),
      el("p", { class: "muted", text: "Aggiungi la tua prima voce con + Nuova voce." }),
      el("button", { class: "btn btn-link", type: "button", text: "Oppure importa da testo", onclick: open_paste })
    ]));
    return;
  }
  if (shown.length === 0) {
    list.replaceChildren(el("li", { class: "empty" }, el("p", { class: "muted", text: "Nessuna voce trovata." })));
    return;
  }
  list.replaceChildren(...shown.map((e) => el("li", null, el("button", {
    class: "card item" + (state.selected === e.id ? " item-on" : ""),
    type: "button",
    "aria-current": state.selected === e.id ? "true" : null,
    onclick: () => open_entry(e.id)
  }, [
    svc_icon(e.title),
    el("span", { class: "item-main" }, [
      el("span", { class: "item-title", text: e.title || "Senza titolo" }),
      el("span", { class: "item-sub", text: subtitle(e) })
    ]),
    glyph("chevron-right", "chev")
  ]))));
}

function show_pane(open) {
  const app = $("app");
  if (open && !app.classList.contains("pane-open")) {
    state.list_scroll = window.scrollY;
    app.classList.add("pane-open");
    window.scrollTo(0, 0);
  } else if (!open && app.classList.contains("pane-open")) {
    app.classList.remove("pane-open");
    window.scrollTo(0, state.list_scroll);
  }
}

let last_view = "";

export function render_pane() {
  const pane = $("pane");
  const view_key = state.view + ":" + (state.view === "edit" ? (state.draft && state.draft.id) : state.selected);
  const same = view_key === last_view;
  last_view = view_key;
  if (state.view === "edit") {
    pane.replaceChildren(render_editor());
    show_pane(true);
  } else if (state.view === "detail" && find_entry(state.selected)) {
    pane.replaceChildren(render_detail(find_entry(state.selected)));
    show_pane(true);
  } else {
    state.view = "list";
    state.selected = null;
    pane.replaceChildren(el("div", { class: "empty empty-pane" }, el("p", { class: "muted", text: "Seleziona una voce o creane una nuova." })));
    show_pane(false);
  }
  $("app").classList.toggle("editing", state.view === "edit");
  if (same) for (const n of pane.querySelectorAll(".fade")) n.classList.remove("fade");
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
  state.view = "list";
  state.selected = null;
  state.revealed.clear();
  render_pane();
  render_list();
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

function render_detail(entry) {
  const rows = entry.fields.filter((f) => f.value !== "").map((f) => {
    const kind = label_info(f.label).kind;
    const shown = !f.secret || state.revealed.has(f.id);
    const value_class = "row-value" + (f.secret || kind === "key" || kind === "pin" ? " mono" : "") + (kind === "note" ? " row-note" : "") + (shown ? "" : " row-hidden");
    const copy_btn = el("button", {
      class: "icon-btn",
      type: "button",
      "aria-label": "Copia " + f.label,
      title: "Copia",
      onclick: async (ev) => {
        const b = ev.currentTarget;
        await copy_text(f.value);
        b.replaceChildren(glyph("check"));
        b.classList.add("icon-btn-done");
        setTimeout(() => { b.replaceChildren(glyph("copy")); b.classList.remove("icon-btn-done"); }, 1400);
        toast("Copiato, si cancella tra 30 secondi");
      }
    }, glyph("copy"));
    const value_span = el("span", { class: value_class, text: shown ? display_value(f) : "••••••••" });
    const eye_btn = f.secret ? el("button", {
      class: "icon-btn",
      type: "button",
      "aria-pressed": shown ? "true" : "false",
      "aria-label": (shown ? "Nascondi " : "Mostra ") + f.label,
      title: shown ? "Nascondi" : "Mostra",
      onclick: (ev) => {
        const b = ev.currentTarget;
        const now = !state.revealed.has(f.id);
        if (now) state.revealed.add(f.id);
        else state.revealed.delete(f.id);
        value_span.textContent = now ? display_value(f) : "••••••••";
        value_span.classList.toggle("row-hidden", !now);
        b.replaceChildren(glyph(now ? "eye-off" : "eye"));
        b.title = now ? "Nascondi" : "Mostra";
        b.setAttribute("aria-pressed", now ? "true" : "false");
        b.setAttribute("aria-label", (now ? "Nascondi " : "Mostra ") + f.label);
      }
    }, glyph(shown ? "eye-off" : "eye")) : null;
    return el("li", { class: "row" }, [
      el("div", { class: "row-text" }, [
        el("span", { class: "row-label", text: cap(f.label) }),
        value_span
      ]),
      el("div", { class: "row-actions" }, [eye_btn, copy_btn])
    ]);
  });

  const art = el("article", { class: "detail fade" }, [
    el("div", { class: "pane-bar" }, [
      el("button", { class: "btn btn-ghost back", type: "button", onclick: go_list }, [glyph("chevron-left", "back-chev"), "Voci"]),
      el("span", { class: "spacer" }),
      el("button", { class: "btn btn-ghost", type: "button", text: "Modifica", onclick: () => start_edit(entry) })
    ]),
    el("header", { class: "hero" }, [
      svc_icon(entry.title, "xl"),
      el("h2", { class: "hero-title", tabindex: "-1", text: entry.title || "Senza titolo" }),
      el("p", { class: "hero-sub", text: cap(category_name(entry.category)) })
    ]),
    rows.length
      ? el("ul", { class: "group rows" }, rows)
      : el("div", { class: "group empty" }, el("p", { class: "muted", text: "Nessun campo. Tocca Modifica per aggiungerne." })),
    el("p", { class: "meta muted", text: "Modificata il " + new Date(entry.updated).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) }),
    el("button", { class: "group group-btn group-btn-danger", type: "button", text: "Elimina voce", onclick: () => delete_entry(entry) })
  ]);
  const color = svc_color(entry.title);
  if (color) art.style.setProperty("--brand", color);
  return art;
}

async function delete_entry(entry) {
  const ok = await confirm_box("Eliminare " + (entry.title || "questa voce") + "?", "La voce verrà eliminata da questo dispositivo. Non si può annullare.", "Elimina", true);
  if (!ok) return;
  const d = vault.data();
  d.entries = d.entries.filter((e) => e.id !== entry.id);
  await vault.save();
  state.dirty = false;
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
  d.title = d.title.trim();
  const err = $("pane").querySelector("#edit-error");
  if (!d.title) {
    err.textContent = "Scrivi un titolo, es. Revolut.";
    $("pane").querySelector("#edit-title").focus();
    return;
  }
  d.fields = d.fields
    .map((f) => ({ id: f.id, label: f.label.trim().toLowerCase() || "campo", value: f.value, secret: !!f.secret }))
    .filter((f) => f.value !== "" || f.label !== "campo");
  d.updated = new Date().toISOString();
  const data = vault.data();
  const i = data.entries.findIndex((e) => e.id === d.id);
  if (i >= 0) data.entries[i] = d;
  else data.entries.push(d);
  await vault.save();
  state.dirty = false;
  state.draft = null;
  state.view = "detail";
  state.selected = d.id;
  state.revealed.clear();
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
  const tools = [];
  if (field.secret && kind !== "note") {
    tools.push(el("button", {
      class: "btn btn-small btn-soft", type: "button", text: "Mostra", "aria-pressed": "false",
      onclick: (ev) => {
        const hidden = input.type === "password";
        input.type = hidden ? "text" : "password";
        ev.currentTarget.textContent = hidden ? "Nascondi" : "Mostra";
        ev.currentTarget.setAttribute("aria-pressed", hidden ? "true" : "false");
      }
    }));
  }
  if (kind === "password") {
    tools.push(el("button", {
      class: "btn btn-small", type: "button", text: "Genera",
      onclick: () => open_generator((pw) => { field.value = pw; input.value = pw; mark_dirty(); })
    }));
  }
  const label_id = "label-" + field.id;
  input.classList.add("input-bare");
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
      el("label", { class: "switch" }, [
        el("input", {
          type: "checkbox",
          checked: field.secret,
          onchange: (ev) => { field.secret = ev.target.checked; state.touched.add(field.id); mark_dirty(); render_fields(); }
        }),
        el("span", { text: "Segreto" })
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
    input,
    tools.length ? el("div", { class: "edit-field-tools" }, tools) : null
  ]);
}

function render_fields() {
  const box = $("pane").querySelector("#edit-fields");
  if (!box) return;
  const items = state.draft.fields.map(render_field_editor);
  if (!items.length) items.push(el("li", { class: "empty" }, el("p", { class: "muted", text: "Nessun campo. Aggiungine uno qui sotto." })));
  box.replaceChildren(...items);
}

function add_field(label) {
  const f = new_field(label);
  state.draft.fields.push(f);
  mark_dirty();
  render_fields();
  const items = $("pane").querySelectorAll("#edit-fields > li");
  if (items.length) items[items.length - 1].classList.add("fade");
  const target = $("pane").querySelector(label ? "#value-" + f.id : "#label-" + f.id);
  if (target) target.focus();
}

function render_editor() {
  const d = state.draft;
  const head = [
    el("div", { class: "pane-bar" }, [
      el("button", { class: "btn btn-ghost", type: "button", text: "Annulla", onclick: cancel_edit }),
      el("span", { class: "pane-bar-title", text: state.is_new ? "Nuova voce" : "Modifica" }),
      el("button", { class: "btn btn-ghost btn-strong", type: "button", text: "Salva", onclick: save_edit })
    ])
  ];

  const template_box = state.is_new ? el("div", { class: "block" }, [
    el("p", { class: "field-label", text: "Tipo" }),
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
        render_pane();
      }
    })))
  ]) : null;

  const cat_box = el("div", { class: "block" }, [
    el("p", { class: "field-label", id: "cat-label", text: "Categoria" }),
    el("div", { class: "chips chips-wrap", role: "radiogroup", "aria-labelledby": "cat-label" }, categories.map((c) => el("button", {
      class: "chip" + (d.category === c.id ? " chip-on" : ""),
      type: "button",
      role: "radio",
      "aria-checked": d.category === c.id ? "true" : "false",
      text: cap(c.name),
      onclick: (ev) => {
        d.category = c.id;
        mark_dirty();
        for (const b of ev.currentTarget.parentNode.children) {
          const on = b === ev.currentTarget;
          b.classList.toggle("chip-on", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        }
      }
    })))
  ]);

  const add_box = el("div", { class: "block" }, [
    el("p", { class: "field-label", text: "Aggiungi campo" }),
    el("div", { class: "chips chips-wrap" }, labels.map((l) => el("button", {
      class: "chip chip-add", type: "button", text: "+ " + cap(l.name), onclick: () => add_field(l.name)
    })).concat([el("button", { class: "chip chip-add", type: "button", text: "+ Personalizzata", onclick: () => add_field("") })]))
  ]);

  return el("div", { class: "editor fade" }, head.concat([
    template_box,
    el("div", { class: "block" }, [
      el("label", { class: "field-label", for: "edit-title", text: "Titolo" }),
      el("div", { class: "group title-row" }, [
        el("span", { id: "edit-svc", class: "svc-slot" }, svc_icon(d.title, "md")),
        el("input", {
          id: "edit-title", class: "input input-bare input-title", type: "text", value: d.title, placeholder: "es. Revolut",
          autocomplete: "off", autocapitalize: "sentences",
          oninput: (ev) => {
            d.title = ev.target.value;
            mark_dirty();
            $("edit-svc").replaceChildren(svc_icon(d.title, "md"));
            $("pane").querySelector("#edit-error").textContent = "";
          }
        })
      ]),
      el("p", { id: "edit-error", class: "error", role: "alert" })
    ]),
    cat_box,
    el("div", { class: "block" }, [
      el("p", { class: "field-label", text: "Campi" }),
      el("ul", { id: "edit-fields", class: "edit-fields" }, d.fields.length
        ? d.fields.map(render_field_editor)
        : [el("li", { class: "empty" }, el("p", { class: "muted", text: "Nessun campo. Aggiungine uno qui sotto." }))])
    ]),
    add_box,
    !state.is_new ? el("button", { class: "group group-btn group-btn-danger", type: "button", text: "Elimina voce", onclick: () => delete_entry(find_entry(d.id) || d) }) : null,
    el("datalist", { id: "label-list" }, labels.map((l) => el("option", { value: cap(l.name) })))
  ]));
}

function open_generator(on_use) {
  gen_target = on_use;
  const d = $("gen-dialog");
  refresh_generator();
  d.showModal();
  $("gen-use").focus();
}

function refresh_generator() {
  const len = parseInt($("gen-len").value, 10);
  $("gen-len-value").textContent = String(len);
  $("gen-out").textContent = make_password(len, $("gen-num").checked, $("gen-sym").checked);
}

export function close_dialogs() {
  for (const d of document.querySelectorAll("dialog")) if (d.open) d.close();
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
  bio_forget_pending();
  $("bio-box").replaceChildren();
  $("search").value = "";
  $("list").replaceChildren();
  $("pane").replaceChildren();
  $("gen-out").textContent = "";
  $("app").classList.remove("pane-open", "editing");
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

async function render_bio(step, error) {
  const box = $("bio-box");
  const fill_box = (...nodes) => box.replaceChildren(...nodes.filter(Boolean));
  const name = bio_name();
  const err = error ? el("p", { class: "error", role: "alert", text: error }) : null;
  if (!(await bio_possible())) {
    fill_box(el("p", { class: "muted", text: "Questo browser non supporta lo sblocco con " + name + "." }));
    return;
  }
  const on = await bio_on();
  if (on && !step) {
    fill_box(
      el("div", { class: "bio-on" }, [
        el("span", { text: "Sblocco con " + name }),
        el("span", { class: "tag", text: "Attivo" })
      ]),
      el("button", { class: "btn btn-soft btn-wide", type: "button", text: "Disattiva " + name, onclick: async () => {
        await bio_off();
        toast(cap(name) + " disattivato");
        render_bio();
      } })
    );
    return;
  }
  if (step === "pass") {
    const input = el("input", { id: "bio-pass", class: "input", type: "password", autocomplete: "off", "aria-label": "Password master" });
    const go = async () => {
      const btn = box.querySelector(".btn-primary");
      btn.disabled = true;
      btn.textContent = "Controllo…";
      const ok = await vault.check_password(input.value);
      if (!ok) { render_bio("pass", "Password sbagliata."); return; }
      bio_ready = input.value;
      render_bio("create");
    };
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); go(); } });
    fill_box(
      el("p", { class: "muted", text: "Per attivarlo conferma la password master." }),
      input,
      err,
      el("div", { class: "sheet-actions" }, [
        el("button", { class: "btn btn-soft", type: "button", text: "Annulla", onclick: () => { bio_ready = null; render_bio(); } }),
        el("button", { class: "btn btn-primary", type: "button", text: "Continua", onclick: go })
      ])
    );
    setTimeout(() => input.focus(), 50);
    return;
  }
  if (step === "create" || step === "confirm") {
    const is_confirm = step === "confirm";
    fill_box(
      el("p", { class: "muted", text: is_confirm ? "Ancora un tocco per finire." : "Ora conferma con " + name + "." }),
      err,
      el("button", { class: "btn btn-primary btn-wide", type: "button", text: is_confirm ? "Conferma con " + name : "Usa " + name, onclick: async () => {
        try {
          if (is_confirm) {
            await bio_confirm();
          } else {
            const res = await bio_create(bio_ready);
            if (res === "confirm") { render_bio("confirm"); return; }
          }
          bio_ready = null;
          toast(cap(name) + " attivato");
          render_bio();
        } catch (e) {
          render_bio(step, bio_error_text(e));
        }
      } }),
      el("button", { class: "btn btn-link btn-wide", type: "button", text: "Annulla", onclick: () => { bio_ready = null; bio_forget_pending(); render_bio(); } })
    );
    return;
  }
  fill_box(
    el("p", { class: "muted", text: "Apri keep con " + name + " invece di scrivere ogni volta la password master. La password resta valida e serve sempre per i backup." }),
    err,
    el("button", { class: "btn btn-primary btn-wide", type: "button", text: "Attiva " + name, onclick: () => render_bio("pass") })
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
    ? new Date(d.last_backup).toLocaleString("it-IT", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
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
  $("paste-dialog").showModal();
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
      el("span", { class: "paste-title" }, [e.title, twin ? el("span", { class: "tag tag-accent", text: "unisci" }) : null]),
      el("span", { class: "paste-meta", text: cap(category_name(e.category)) + " · " + e.fields.map((f) => cap(f.label)).join(", ") })
    ]);
  });
  const parts = [el("p", { class: "paste-count", text: list.length + (list.length === 1 ? " voce, " : " voci, ") + fields + (fields === 1 ? " campo" : " campi") })];
  if (items.length) parts.push(el("ul", { class: "paste-list" }, items));
  if (paste_result.bad.length) {
    parts.push(el("p", { class: "error", text: paste_result.bad.length === 1 ? "1 riga non riconosciuta:" : paste_result.bad.length + " righe non riconosciute:" }));
    parts.push(el("ul", { class: "paste-bad" }, paste_result.bad.map((b) => el("li", { text: "riga " + b.line + ": " + b.text.slice(0, 14) + (b.text.length > 14 ? "…" : "") }))));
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
  $("paste-dialog").close();
  state.view = "list";
  state.selected = null;
  state.filter = "tutte";
  state.query = "";
  $("search").value = "";
  render_filters();
  render_list();
  render_pane();
  const bits = [];
  if (res.added) bits.push(res.added + (res.added === 1 ? " voce aggiunta" : " voci aggiunte"));
  if (res.updated) bits.push(res.updated + (res.updated === 1 ? " voce aggiornata" : " voci aggiornate"));
  toast(bits.length ? bits.join(" · ") : "Niente di nuovo da aggiungere");
}

export function setup_ui() {
  $("settings-btn").replaceChildren(glyph("settings"));
  $("lock-btn").replaceChildren(glyph("lock"));
  $("search").before(glyph("search", "search-glyph"));
  $("new-btn").replaceChildren(glyph("plus"), el("span", { text: "Nuova voce" }));
  const top = document.querySelector(".top");
  const on_scroll = () => top.classList.toggle("scrolled", window.scrollY > 4);
  window.addEventListener("scroll", on_scroll, { passive: true });
  on_scroll();
  $("paste-btn").addEventListener("click", open_paste);
  $("paste-text").addEventListener("input", () => {
    clearTimeout(paste_timer);
    paste_timer = setTimeout(render_paste, 120);
  });
  $("paste-cancel").addEventListener("click", () => $("paste-dialog").close());
  $("paste-add").addEventListener("click", () => add_pasted().catch(() => toast("Importazione non riuscita")));
  $("paste-dialog").addEventListener("close", () => {
    clearTimeout(paste_timer);
    $("paste-text").value = "";
    $("paste-preview").replaceChildren();
    paste_result = null;
  });

  $("search").addEventListener("input", (ev) => { state.query = ev.target.value; render_list(); });
  $("new-btn").addEventListener("click", start_new);

  $("gen-len").addEventListener("input", refresh_generator);
  $("gen-num").addEventListener("change", refresh_generator);
  $("gen-sym").addEventListener("change", refresh_generator);
  $("gen-again").addEventListener("click", refresh_generator);
  $("gen-close").addEventListener("click", () => $("gen-dialog").close());
  $("gen-use").addEventListener("click", () => {
    const pw = $("gen-out").textContent;
    if (gen_target) gen_target(pw);
    gen_target = null;
    $("gen-dialog").close();
  });
  $("gen-dialog").addEventListener("close", () => { $("gen-out").textContent = ""; });

  $("settings-btn").addEventListener("click", () => { fill_settings(); $("settings-dialog").showModal(); });
  $("settings-close").addEventListener("click", () => $("settings-dialog").close());
  $("settings-dialog").addEventListener("close", () => { bio_ready = null; bio_forget_pending(); $("bio-box").replaceChildren(); });
  $("export-btn").addEventListener("click", () => export_backup().catch(() => toast("Esportazione non riuscita")));
  $("import-btn").addEventListener("click", () => { $("import-file").value = ""; $("import-file").click(); });
  $("import-file").addEventListener("change", async (ev) => {
    try {
      pending_import = vault.parse_backup(await read_file(ev.target.files[0]));
    } catch (e) {
      toast(error_text(e));
      return;
    }
    $("settings-dialog").close();
    $("import-count").textContent = String(entries().length);
    $("import-pass").value = "";
    $("import-error").textContent = "";
    $("import-dialog").showModal();
    $("import-pass").focus();
  });
  $("import-cancel").addEventListener("click", () => $("import-dialog").close());
  $("import-dialog").addEventListener("close", () => { pending_import = null; $("import-pass").value = ""; });
  $("import-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!pending_import) return;
    const btn = ev.target.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      const opened = await vault.read_backup(pending_import, $("import-pass").value);
      await vault.replace_with(opened);
      $("import-dialog").close();
      reset();
      show_app();
      toast("Backup importato · " + vault.data().entries.length + " voci");
    } catch (e) {
      $("import-error").textContent = error_text(e);
    } finally {
      btn.disabled = false;
    }
  });
}
