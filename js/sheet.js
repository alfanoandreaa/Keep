import { reduced, haptic } from "./fx.js";

const small = () => window.matchMedia("(max-width: 859px)").matches;

function own(ev, d) {
  return ev.target === d && !ev.pseudoElement;
}

export function open_sheet(d) {
  if (d.cancel_close) d.cancel_close();
  if (d.open) return;
  d.classList.remove("closing", "opened", "snap", "dragging");
  d.style.transform = "";
  d.style.removeProperty("--drag");
  d.showModal();
  const done = (ev) => {
    if (!own(ev, d)) return;
    d.removeEventListener("animationend", done);
    if (d.open && !d.classList.contains("closing")) d.classList.add("opened");
  };
  d.addEventListener("animationend", done);
}

export function close_sheet(d) {
  if (!d.open || d.classList.contains("closing")) return;
  if (reduced()) {
    d.close();
    return;
  }
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    d.removeEventListener("animationend", on_end);
    d.cancel_close = null;
    d.classList.remove("closing", "opened");
    d.style.transform = "";
    d.style.removeProperty("--drag");
    if (d.open) d.close();
  };
  const on_end = (ev) => { if (own(ev, d)) finish(); };
  d.cancel_close = () => {
    over = true;
    d.removeEventListener("animationend", on_end);
    d.cancel_close = null;
    d.classList.remove("closing");
    d.classList.add("opened");
    d.style.transform = "";
  };
  d.classList.remove("opened");
  d.classList.add("closing");
  d.addEventListener("animationend", on_end);
  setTimeout(finish, 340);
}

function drag(d) {
  let start = 0;
  let dy = 0;
  let t0 = 0;
  let id = null;
  const down = (ev) => {
    if (!small() || ev.button > 0 || !d.open) return;
    if (ev.target.closest("button, input, a, textarea, label")) return;
    id = ev.pointerId;
    start = ev.clientY;
    dy = 0;
    t0 = performance.now();
    d.classList.remove("snap");
    d.classList.add("dragging");
    ev.currentTarget.setPointerCapture(id);
  };
  const move = (ev) => {
    if (ev.pointerId !== id) return;
    const raw = ev.clientY - start;
    dy = raw > 0 ? raw : raw / 5;
    d.style.transform = "translateY(" + dy + "px)";
  };
  const up = (ev) => {
    if (ev.pointerId !== id) return;
    id = null;
    d.classList.remove("dragging");
    const speed = dy / Math.max(1, performance.now() - t0);
    if (dy > 120 || (speed > 0.55 && dy > 32)) {
      d.style.setProperty("--drag", dy + "px");
      haptic();
      close_sheet(d);
    } else {
      d.classList.add("snap");
      d.style.transform = "";
      setTimeout(() => d.classList.remove("snap"), 280);
    }
  };
  for (const h of d.querySelectorAll(".sheet-grab, .sheet-head")) {
    h.addEventListener("pointerdown", down);
    h.addEventListener("pointermove", move);
    h.addEventListener("pointerup", up);
    h.addEventListener("pointercancel", up);
  }
}

export function setup_sheets() {
  for (const d of document.querySelectorAll("dialog.sheet")) {
    d.addEventListener("cancel", (ev) => {
      ev.preventDefault();
      close_sheet(d);
    });
    d.addEventListener("click", (ev) => {
      if (ev.target !== d) return;
      const r = d.getBoundingClientRect();
      const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (!inside) close_sheet(d);
    });
    d.addEventListener("close", () => {
      d.classList.remove("closing", "opened", "snap", "dragging");
      d.style.transform = "";
    });
    drag(d);
  }
}
