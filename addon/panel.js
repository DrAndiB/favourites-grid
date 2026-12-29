"use strict";
const $ = (s, at = document) => at.querySelector(s);
const t = (k, ...a) => browser.i18n.getMessage(k, a);
const view = new URLSearchParams(location.search).get("view") || "page";
const send = (m) => browser.runtime.sendMessage({ ...m, view });

document.documentElement.dataset.view = view;
document.documentElement.lang = browser.i18n.getUILanguage();
document.title = t("name");
for (const e of document.querySelectorAll("[data-i18n]")) e.textContent = t(e.dataset.i18n);
for (const e of document.querySelectorAll("[data-ph]")) e.placeholder = t(e.dataset.ph);
for (const e of document.querySelectorAll("[data-label]")) e.setAttribute("aria-label", t(e.dataset.label));

let items = [], settings = { ...Core.DEFAULTS }, editing = false, lifted = null;
const grid = $("#grid"), q = $("#q");

/* ---------- drawing ---------- */

function tile(item) {
  const li = document.createElement("li");
  li.dataset.id = item.id;
  const a = document.createElement("a");
  a.className = "tile";
  a.href = item.url;
  a.draggable = false;
  const pic = document.createElement("span");
  pic.className = "pic";
  if (item.icon) {
    const img = document.createElement("img");
    img.src = item.icon;
    img.alt = "";
    img.draggable = false;
    pic.append(img);
  } else {
    pic.textContent = [...item.title][0].toUpperCase();
    pic.style.background = `hsl(${Core.hue(item.url)} 45% 42%)`;
    pic.setAttribute("aria-hidden", "true");
  }
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = item.title;
  a.append(pic, name);
  const del = document.createElement("button");
  del.type = "button";
  del.className = "remove";
  del.setAttribute("aria-label", t("removeItem", item.title));
  const cross = $("#close svg").cloneNode(true);
  del.append(cross);
  li.append(a, del);
  return li;
}

function draw() {
  if (lifted) return;
  document.documentElement.style.setProperty("--cols", settings.cols);
  const find = q.value.trim().toLowerCase();
  const shown = editing || !find ? items
    : items.filter((i) => i.title.toLowerCase().includes(find) || Core.hostName(i.url).includes(find));
  grid.replaceChildren(...shown.map(tile));
  grid.classList.toggle("editing", editing);
  $("#empty").hidden = items.length > 0;
  $("#nomatch").hidden = !(items.length && !shown.length);
  const address = Core.toUrl(q.value);
  $("#nomatch").textContent = address ? t("willOpen", Core.hostName(address)) : t("noMatch", Core.ENGINES[settings.engine]?.[0] || "Google");
  $("#edit").hidden = !items.length;
  $("#edit").textContent = t(editing ? "done" : "edit");
  $("#add").hidden = editing;
  $("#hint").hidden = !editing;
}

function setEditing(on) {
  editing = on && items.length > 0;
  if (editing) q.value = "";
  draw();
}

async function refresh() {
  const s = await browser.storage.local.get(["items", "settings"]);
  items = s.items || [];
  settings = { ...Core.DEFAULTS, ...s.settings };
  if (!items.length) editing = false;
  draw();
}
browser.storage.onChanged.addListener((c, area) => { if (area === "local") refresh(); });

/* ---------- opening and searching ---------- */

async function done() {
  if (view === "popup") window.close();
  else if (view === "overlay") await send({ t: "close" });
}
async function go(url) {
  await send({ t: "open", url }); // over a web page this also closes the panel
  if (view === "popup") window.close();
}

/* Over a web page, the back button should close the panel, not leave the page.
   The panel's frame gets a history step of its own for that. It belongs to the
   frame, so the page doesn't notice, and it goes away together with the frame. */
if (view === "overlay") {
  const step = () => history.pushState({ panel: true }, "");
  step();
  addEventListener("popstate", () => {
    const dialog = $("dialog[open]");
    if (dialog) dialog.close();
    else if (editing) setEditing(false);
    else { done(); return; }
    step();
  });
}

$("#search").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = q.value.trim();
  if (text) go(Core.toUrl(text) || Core.searchUrl(text, settings.engine));
});
q.addEventListener("input", () => { if (editing) editing = false; draw(); });
$("#close").addEventListener("click", () => {
  if (q.value) { q.value = ""; draw(); } else done();
});
$("#close").hidden = view === "page";
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("dialog[open]")) return;
  if (editing) setEditing(false); else done();
});

let dragged = false;
grid.addEventListener("click", (e) => {
  const li = e.target.closest("li");
  if (!li) return;
  if (!e.target.closest(".remove") && !editing && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
  e.preventDefault();
  if (dragged) { dragged = false; return; }
  const item = items.find((i) => i.id === li.dataset.id);
  if (!item) return;
  if (e.target.closest(".remove")) remove(item);
  else if (editing) itemForm(item);
  else go(item.url);
});

/* ---------- editing ---------- */

$("#edit").addEventListener("click", () => setEditing(!editing));

let snackTimer;
function snack(text, undo) {
  $("#snack span").textContent = text;
  const b = $("#snack button");
  b.hidden = !undo;
  b.onclick = () => { $("#snack").hidden = true; undo?.(); };
  $("#snack").hidden = false;
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => { $("#snack").hidden = true; }, 6000);
}

async function remove(item) {
  const gone = await send({ t: "remove", id: item.id });
  if (gone) snack(t("removed", item.title), () => send({ t: "restore", ...gone }));
}

// Press an icon and move it: the others make room as you go.
grid.addEventListener("pointerdown", (e) => {
  const pic = e.target.closest(".pic");
  if (!editing || !pic || e.button) return;
  dragged = false;
  lifted = { li: pic.closest("li"), x: e.clientX, y: e.clientY, on: false };
  grid.setPointerCapture(e.pointerId);
});
grid.addEventListener("pointermove", (e) => {
  if (!lifted) return;
  if (!lifted.on) {
    if (Math.hypot(e.clientX - lifted.x, e.clientY - lifted.y) < 8) return;
    lifted.on = dragged = true;
    lifted.li.classList.add("lifted");
  }
  const over = document.elementsFromPoint(e.clientX, e.clientY).map((n) => n.closest?.("#grid li")).find((n) => n && n !== lifted.li);
  if (!over) return;
  const r = over.getBoundingClientRect();
  if (Math.abs(e.clientX - (r.left + r.width / 2)) > r.width * 0.36) return;
  const all = [...grid.children];
  if (all.indexOf(lifted.li) < all.indexOf(over)) over.after(lifted.li); else over.before(lifted.li);
});
async function drop() {
  if (!lifted) return;
  const { li, on } = lifted;
  li.classList.remove("lifted");
  if (on) {
    const ids = [...grid.children].map((n) => n.dataset.id);
    await send({ t: "order", ids });
  }
  lifted = null;
  if (on) { await refresh(); setTimeout(() => { dragged = false; }, 50); }
}
// A captured pointer sends its click to the grid itself, so a plain tap is passed on by hand.
grid.addEventListener("pointerup", async () => {
  const tap = lifted && !lifted.on ? lifted.li : null;
  await drop();
  if (tap) { const item = items.find((i) => i.id === tap.dataset.id); if (item) itemForm(item); }
});
grid.addEventListener("pointercancel", drop);

// Keyboard: arrow keys move the focused favourite while editing.
grid.addEventListener("keydown", async (e) => {
  const li = e.target.closest("li");
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -settings.cols, ArrowDown: Number(settings.cols) }[e.key];
  if (!editing || !li || !step) return;
  e.preventDefault();
  const from = items.findIndex((i) => i.id === li.dataset.id), to = from + step;
  if (to < 0 || to >= items.length) return;
  await send({ t: "order", ids: Core.move(items, from, to).map((i) => i.id) });
  await refresh();
  $(`li[data-id="${li.dataset.id}"] a`)?.focus();
});

/* ---------- dialogs ---------- */

for (const b of document.querySelectorAll(".cancel")) b.addEventListener("click", () => b.closest("dialog").close());
for (const d of document.querySelectorAll("dialog")) {
  d.addEventListener("click", (e) => {
    const r = d.getBoundingClientRect();
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (e.target === d && outside) d.close();
  });
}

let formItem = null;
function itemForm(item, start) {
  formItem = item;
  const d = $("#itemDialog");
  $("h2", d).textContent = t(item ? "editItem" : "addItem");
  d.querySelector("[name=title]").value = (item || start)?.title || "";
  d.querySelector("[name=url]").value = (item || start)?.url || "";
  $(".error", d).textContent = "";
  d.showModal();
  if (item || start) document.activeElement?.blur();
}
$("#itemDialog form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const d = $("#itemDialog"), f = new FormData(e.target);
  const data = { title: f.get("title"), url: f.get("url") };
  const r = await send(formItem ? { t: "edit", id: formItem.id, ...data } : { t: "add", ...data });
  if (r?.error) $(".error", d).textContent = t(r.error);
  else d.close();
});
$("#add").addEventListener("click", async () => {
  const page = await send({ t: "current" });
  const known = page && items.some((i) => Core.key(i.url) === Core.key(page.url));
  itemForm(null, known ? null : page);
});

const sd = $("#settingsDialog");
for (const [id, [name]] of Object.entries(Core.ENGINES)) sd.querySelector("[name=engine]").append(new Option(name, id));
$("#settings").addEventListener("click", () => {
  for (const f of sd.querySelectorAll("[name]")) {
    if (f.type === "checkbox") f.checked = settings[f.name]; else f.value = settings[f.name];
  }
  sd.showModal();
});
sd.addEventListener("change", (e) => {
  const f = e.target;
  send({ t: "settings", set: { [f.name]: f.type === "checkbox" ? f.checked : f.name === "cols" ? Number(f.value) : f.value } });
});
$("#copyList").addEventListener("click", async () => {
  const text = Core.formatList(items);
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch {
    // Inside a web page's tab the modern call can be refused; the old one still works after a tap.
    const area = document.createElement("textarea");
    area.value = text;
    sd.append(area);
    area.select();
    ok = document.execCommand("copy");
    area.remove();
  }
  sd.close();
  snack(t(ok ? "copied" : "copyFailed"));
});

const id = $("#importDialog");
function importForm() {
  if (sd.open) sd.close();
  $("textarea", id).value = "";
  $(".error", id).textContent = "";
  id.showModal();
}
$("#openImport").addEventListener("click", importForm);
$("#emptyImport").addEventListener("click", importForm);
$("form", id).addEventListener("submit", async (e) => {
  e.preventDefault();
  const r = await send({ t: "import", text: $("textarea", id).value });
  if (r.bad.length) {
    $("textarea", id).value = r.bad.join("\n");
    $(".error", id).textContent = t("importBad", String(r.bad.length));
  } else if (!r.added && !r.skipped) $(".error", id).textContent = t("badUrl");
  else { id.close(); snack(t("imported", String(r.added))); }
});

refresh();
