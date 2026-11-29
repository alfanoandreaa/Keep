import * as vault from "./vault.js";
import { setup_ui, show_app, reset, close_dialogs, clear_clipboard, read_file, error_text, bio_error_text } from "./ui.js";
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
  show_form(lock_mode);
  refresh_bio_button();
}

async function refresh_bio_button() {
  bio_ready_flag = has_data && (await bio_possible()) && (await bio_on());
  const b = $("bio-unlock");
  b.textContent = "Sblocca con " + bio_name();
  b.hidden = !bio_ready_flag;
  $("bio-or").hidden = !bio_ready_flag;
  $("unlock-submit").className = "btn btn-wide " + (bio_ready_flag ? "btn-soft" : "btn-primary");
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
  reset();
  show_app();
}

function lock_now() {
  if (!vault.is_open()) return;
  vault.lock();
  close_dialogs();
  clear_clipboard();
  reset();
  show_lock();
}

function busy(form, on, text) {
  const b = form.querySelector("[type=submit]");
  b.disabled = on;
  if (on) { b.dataset.label = b.textContent; b.textContent = text; }
  else if (b.dataset.label) b.textContent = b.dataset.label;
}

async function on_setup(ev) {
  ev.preventDefault();
  const form = ev.target;
  const p1 = $("setup-pass").value;
  const p2 = $("setup-pass2").value;
  const err = $("setup-error");
  if (p1.length < 8) { err.textContent = "Usa almeno 8 caratteri, meglio 12 o più."; return; }
  if (p1 !== p2) { err.textContent = "Le due password non coincidono."; return; }
  if (!$("setup-ok").checked) { err.textContent = "Conferma di aver capito che la password non è recuperabile."; return; }
  busy(form, true, "Creo il vault…");
  try {
    await vault.create(p1);
    has_data = true;
    enter_app();
  } catch (e) {
    err.textContent = error_text(e);
  } finally {
    busy(form, false);
  }
}

async function on_unlock(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = $("unlock-error");
  const pass = $("unlock-pass").value;
  if (!pass) { err.textContent = "Scrivi la password master."; return; }
  busy(form, true, "Sblocco…");
  try {
    await vault.unlock(pass);
    enter_app();
  } catch (e) {
    err.textContent = error_text(e);
    $("unlock-pass").select();
  } finally {
    busy(form, false);
  }
}

async function on_restore(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = $("restore-error");
  busy(form, true, "Ripristino…");
  try {
    const record = vault.parse_backup(await read_file($("restore-file").files[0]));
    const opened = await vault.read_backup(record, $("restore-pass").value);
    await vault.replace_with(opened);
    has_data = true;
    await bio_off();
    enter_app();
  } catch (e) {
    err.textContent = error_text(e);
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
  setInterval(check_idle, 5000);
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
  if (has_data && (await refresh_bio_button())) unlock_with_bio(true);

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
