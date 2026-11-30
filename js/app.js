import * as vault from "./vault.js";
import { setup_ui, show_app, reset, close_dialogs, clear_clipboard, read_file, error_text, bio_error_text, set_busy } from "./ui.js";
import { haptic, shake, set_meter } from "./fx.js";
import { bio_name, bio_on, bio_possible, bio_password, bio_off } from "./bio.js";

const $ = (id) => document.getElementById(id);
const idle_limit = 2 * 60 * 1000;
let last_activity = Date.now();
let lock_mode = "unlock";
let has_data = false;
let bio_ready_flag = false;
let bio_busy = false;

function show_form(name) {
  for (const f of ["setup", "unlock", "restore"]) $(f + "-form").hidden = f !== name;
  for (const e of document.querySelectorAll(".lock .error")) e.textContent = "";
  for (const i of document.querySelectorAll(".lock [aria-invalid]")) i.removeAttribute("aria-invalid");
  const first = $(name + "-form").querySelector("input");
  if (first) setTimeout(() => first.focus(), 50);
}

function show_lock() {
  $("app").hidden = true;
  $("lock").hidden = false;
  document.body.classList.add("locked");
  lock_mode = has_data ? "unlock" : "setup";
  for (const i of document.querySelectorAll(".lock input")) {
    if (i.type === "checkbox") i.checked = false;
    else i.value = "";
  }
  $("restore-note").hidden = !has_data;
  for (const i of document.querySelectorAll(".lock input[type=text]")) i.type = "password";
  for (const b of document.querySelectorAll(".lock .pw-eye")) { b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "Mostra password"); }
  set_meter($("setup-meter"), "", meter_hint);
  show_picked(null);
  show_form(lock_mode);
  refresh_bio_button();
}

async function refresh_bio_button() {
  bio_ready_flag = has_data && (await bio_possible()) && (await bio_on());
  const b = $("bio-unlock");
  b.querySelector(".btn-label").textContent = "Sblocca con " + bio_name();
  b.hidden = !bio_ready_flag;
  $("bio-or").hidden = !bio_ready_flag;
  $("unlock-submit").className = "btn btn-lg btn-wide " + (bio_ready_flag ? "btn-soft" : "btn-primary");
  return bio_ready_flag;
}

async function unlock_with_bio(silent) {
  if (bio_busy || vault.is_open() || !bio_ready_flag) return;
  bio_busy = true;
  const err = $("unlock-error");
  if (!silent) err.textContent = "";
  try {
    const pass = await bio_password();
    await vault.unlock(pass);
    enter_app();
  } catch (e) {
    const m = e && e.message;
    if (m === "bio_broken" || m === "wrong_password" || m === "no_bio") {
      await bio_off();
      await refresh_bio_button();
      err.textContent = bio_name() + " non è più valido. Sblocca con la password e riattivalo da Impostazioni.";
      haptic("error");
    } else if (!silent) {
      err.textContent = bio_error_text(e);
    }
  } finally {
    bio_busy = false;
  }
}

function enter_app() {
  $("lock").hidden = true;
  $("app").hidden = false;
  document.body.classList.remove("locked");
  for (const i of document.querySelectorAll(".lock input")) if (i.type !== "checkbox") i.value = "";
  last_activity = Date.now();
  $("lock-warn").hidden = true;
  reset();
  show_app();
  show_idle();
}

function lock_now() {
  if (!vault.is_open()) return;
  vault.lock();
  close_dialogs();
  clear_clipboard();
  reset();
  show_lock();
}

const meter_hint = "Almeno 8 caratteri, meglio 12 o più";

function busy(form, on) {
  set_busy(form.querySelector("[type=submit]"), on);
  for (const i of form.querySelectorAll("input")) i.readOnly = on;
}

function fail(input, err, text) {
  err.textContent = text;
  haptic("error");
  if (input) {
    input.setAttribute("aria-invalid", "true");
    shake(input.closest(".field, .check") || input);
    if (input.tagName === "INPUT" && input.type !== "checkbox") input.focus();
  }
}

function show_picked(file) {
  const pick = document.querySelector(".file-pick");
  pick.classList.toggle("has-file", !!file);
  pick.querySelector(".file-pick-name").textContent = file ? file.name : "Scegli il file";
  pick.querySelector(".file-pick-hint").textContent = file ? Math.max(1, Math.round(file.size / 1024)) + " KB · tocca per cambiare" : "keep-backup-….json";
}

async function on_setup(ev) {
  ev.preventDefault();
  const form = ev.target;
  const p1 = $("setup-pass").value;
  const p2 = $("setup-pass2").value;
  const err = $("setup-error");
  if (p1.length < 8) { fail($("setup-pass"), err, "Usa almeno 8 caratteri, meglio 12 o più."); return; }
  if (p1 !== p2) { fail($("setup-pass2"), err, "Le due password non coincidono."); return; }
  if (!$("setup-ok").checked) { fail($("setup-ok"), err, "Conferma di aver capito che la password non è recuperabile."); return; }
  busy(form, true);
  try {
    await vault.create(p1);
    has_data = true;
    haptic("success");
    enter_app();
  } catch (e) {
    fail(null, err, error_text(e));
  } finally {
    busy(form, false);
  }
}

async function on_unlock(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = $("unlock-error");
  const pass = $("unlock-pass").value;
  if (!pass) { fail($("unlock-pass"), err, "Scrivi la password master."); return; }
  busy(form, true);
  try {
    await vault.unlock(pass);
    enter_app();
  } catch (e) {
    busy(form, false);
    fail($("unlock-pass"), err, error_text(e));
    $("unlock-pass").select();
  } finally {
    busy(form, false);
  }
}

async function on_restore(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = $("restore-error");
  busy(form, true);
  try {
    const record = vault.parse_backup(await read_file($("restore-file").files[0]));
    const opened = await vault.read_backup(record, $("restore-pass").value);
    await vault.replace_with(opened);
    has_data = true;
    await bio_off();
    haptic("success");
    enter_app();
  } catch (e) {
    const m = e && e.message;
    fail(m === "wrong_password" ? $("restore-pass") : document.querySelector(".file-pick"), err, error_text(e));
  } finally {
    busy(form, false);
  }
}

function track_activity() {
  last_activity = Date.now();
}

function check_idle() {
  if (vault.is_open() && Date.now() - last_activity > idle_limit) lock_now();
}

function show_idle() {
  check_idle();
  if (!vault.is_open()) return;
  const left = Math.max(0, idle_limit - (Date.now() - last_activity));
  const secs = Math.ceil(left / 1000);
  const btn = $("lock-btn");
  btn.style.setProperty("--ring", String(Math.round(100 - (left / idle_limit) * 100)));
  const urgent = secs <= 30;
  btn.classList.toggle("urgent", urgent);
  const when = secs >= 60 ? Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0") : secs + " s";
  btn.title = "Blocca ora · blocco automatico tra " + when;
  btn.setAttribute("aria-label", "Blocca ora. Blocco automatico tra " + when);
  const warn = $("lock-warn");
  if (urgent && !document.querySelector("dialog[open]")) {
    $("lock-warn-text").textContent = "Keep si blocca tra " + secs + " s";
    if (warn.hidden) { warn.hidden = false; haptic(); }
  } else if (!warn.hidden) {
    warn.hidden = true;
  }
}

function hide_splash() {
  const s = $("splash");
  if (!s) return;
  s.classList.add("out");
  setTimeout(() => s.remove(), 320);
}

async function start() {
  setup_ui();
  $("setup-form").addEventListener("submit", on_setup);
  $("unlock-form").addEventListener("submit", on_unlock);
  $("restore-form").addEventListener("submit", on_restore);
  for (const b of document.querySelectorAll("[data-go]")) {
    b.addEventListener("click", () => show_form(b.dataset.go === "restore" ? "restore" : lock_mode));
  }
  $("lock-btn").addEventListener("click", lock_now);
  $("bio-unlock").addEventListener("click", () => unlock_with_bio(false));

  for (const name of ["pointerdown", "keydown", "input", "wheel", "touchstart"]) {
    window.addEventListener(name, track_activity, { passive: true, capture: true });
  }
  window.addEventListener("scroll", track_activity, { passive: true, capture: true });
  setInterval(show_idle, 1000);
  $("lock-warn-stay").addEventListener("click", () => { track_activity(); show_idle(); });
  $("setup-pass").addEventListener("input", (ev) => set_meter($("setup-meter"), ev.target.value, meter_hint));
  $("restore-file").addEventListener("change", (ev) => { show_picked(ev.target.files[0] || null); $("restore-error").textContent = ""; });
  for (const i of document.querySelectorAll(".lock input")) {
    i.addEventListener("input", () => i.removeAttribute("aria-invalid"));
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    check_idle();
    if (!vault.is_open() && lock_mode === "unlock") unlock_with_bio(true);
  });
  window.addEventListener("pageshow", check_idle);

  try {
    has_data = await vault.has_vault();
  } catch (e) {
    has_data = false;
  }
  show_lock();
  hide_splash();
  if (has_data && (await refresh_bio_button())) unlock_with_bio(true);

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
