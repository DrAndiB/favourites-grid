"use strict";
/* Owns the stored data and everything that touches tabs. The panel can run inside
   a web page's tab, where only messaging and storage are available to it. */

const isWeb = (url) => /^https?:\/\//i.test(url || "");

async function load() {
  const { items = [], settings = {} } = await browser.storage.local.get(["items", "settings"]);
  return { items, settings: { ...Core.DEFAULTS, ...settings } };
}

// Changes run one after another so two quick taps can't overwrite each other.
let queue = Promise.resolve();
function change(fn) {
  const run = queue.then(async () => {
    const state = await load();
    const result = await fn(state);
    await browser.storage.local.set({ items: state.items, settings: state.settings });
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

/* ---------- tabs ---------- */

async function targetTab(view, sender) {
  if (view === "popup") return (await browser.tabs.query({ active: true, currentWindow: true }))[0] || null;
  return sender.tab || null;
}

async function openUrl(url, view, sender) {
  if (!isWeb(url)) return;
  const { settings } = await load();
  const tab = await targetTab(view, sender);
  if (tab && view === "overlay") await browser.tabs.sendMessage(tab.id, { t: "close" }).catch(() => {});
  if (tab && !settings.newTab) {
    try { await browser.tabs.update(tab.id, { url }); return; } catch { /* no tab behind the popup */ }
  }
  await browser.tabs.create({ url });
}

async function currentPage(view, sender) {
  if (view === "page") return null;
  const tab = await targetTab(view, sender);
  if (!tab || !isWeb(tab.url)) return null;
  return { url: tab.url, title: Core.shortTitle(tab.title, tab.url) };
}

/* ---------- icons ---------- */

const SIZE = 144;

function iconLinks(doc, base) {
  const found = [];
  for (const link of doc.querySelectorAll("link[rel][href]")) {
    const rel = link.getAttribute("rel").toLowerCase();
    const apple = rel.includes("apple-touch-icon");
    if (!apple && !rel.split(/\s+/).includes("icon")) continue;
    let href;
    try { href = new URL(link.getAttribute("href"), base).href; } catch { continue; }
    const svg = /svg/.test(link.getAttribute("type") || "") || /\.svg($|\?)/i.test(href);
    const size = parseInt(link.getAttribute("sizes"), 10) || (apple ? 180 : svg ? 100 : 32);
    found.push({ href, score: (apple ? 1000 : 0) + Math.min(size, 512) });
  }
  return found.sort((a, b) => b.score - a.score);
}

const get = (url) => fetch(url, {
  credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000),
});

async function drawIcon(url) {
  let blob;
  if (url.startsWith("data:image/")) blob = await (await fetch(url)).blob();
  else {
    const res = await get(url);
    if (!res.ok) return null;
    blob = await res.blob();
  }
  if (!blob.size || blob.size > 1500000 || /text\/|json/.test(blob.type)) return null;
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth || SIZE, h = img.naturalHeight || SIZE;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    const draw = (pad) => {
      const k = Math.min((SIZE - 2 * pad) / w, (SIZE - 2 * pad) / h);
      g.drawImage(img, (SIZE - w * k) / 2, (SIZE - h * k) / 2, w * k, h * k);
    };
    draw(0);
    // Icons with see-through edges get a white tile and some room; solid ones fill it.
    const at = (x, y) => g.getImageData(x, y, 1, 1).data[3];
    const m = SIZE >> 1, e = SIZE - 2;
    const solid = [at(m, 1), at(m, e), at(1, m), at(e, m)].every((a) => a > 240);
    if (!solid) {
      g.clearRect(0, 0, SIZE, SIZE);
      g.fillStyle = "#fff";
      g.fillRect(0, 0, SIZE, SIZE);
      draw(SIZE * 0.14);
    } else {
      g.globalCompositeOperation = "destination-over";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, SIZE, SIZE);
    }
    return { data: canvas.toDataURL("image/png"), size: Math.max(w, h) };
  } catch { return null; } finally { URL.revokeObjectURL(src); }
}

async function findIcon(pageUrl, known = []) {
  let links = known, title = "";
  try {
    const res = await get(pageUrl);
    if (res.ok && /html/.test(res.headers.get("content-type") || "")) {
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      title = doc.querySelector('meta[property="og:site_name"]')?.content?.trim() || doc.title;
      links = links.concat(iconLinks(doc, res.url));
    }
  } catch { /* offline or blocked: fall through to the usual places */ }
  const origin = new URL(pageUrl).origin;
  const urls = [...new Set([...links.map((l) => l.href), origin + "/apple-touch-icon.png", origin + "/favicon.ico"])];
  let best = null;
  for (const url of urls.slice(0, 8)) {
    const icon = await drawIcon(url).catch(() => null);
    if (icon && (!best || icon.size > best.size)) best = icon;
    if (best && best.size >= 90) break;
  }
  return { icon: best && best.data, title };
}

// Fills in the icon, and the name if the person gave none.
async function decorate(item, known) {
  const { icon, title } = await findIcon(item.url, known);
  await change(({ items }) => {
    const mine = items.find((i) => i.id === item.id);
    if (!mine || mine.url !== item.url) return;
    if (icon) mine.icon = icon;
    if (mine.auto) {
      if (title) mine.title = Core.shortTitle(title, mine.url);
      delete mine.auto;
    }
  });
}

/* ---------- requests from the panel and the button ---------- */

const newId = () => crypto.randomUUID();

const handlers = {
  open: (m, s) => openUrl(m.url, m.view, s),
  current: (m, s) => currentPage(m.view, s),

  async close(m, sender) {
    if (sender.tab) await browser.tabs.sendMessage(sender.tab.id, { t: "close" });
  },

  async add(m, sender) {
    const url = Core.toUrl(m.url);
    if (!url) return { error: "badUrl" };
    const title = (m.title || "").trim();
    const item = { id: newId(), url, title: title || Core.hostName(url), ...(title ? {} : { auto: true }) };
    const dup = await change(({ items }) => {
      if (items.some((i) => Core.key(i.url) === Core.key(url))) return true;
      items.push(item);
    });
    if (dup) return { error: "duplicate" };
    // The open page already knows its icons; that also works for sites that refuse a plain download.
    let known = [];
    const tab = await targetTab(m.view, sender).catch(() => null);
    if (tab && m.view !== "page" && isWeb(tab.url) && new URL(tab.url).origin === new URL(url).origin) {
      known = await browser.tabs.sendMessage(tab.id, { t: "icons" }).catch(() => []) || [];
    }
    decorate(item, known);
    return { id: item.id };
  },

  async edit(m) {
    const url = Core.toUrl(m.url);
    if (!url) return { error: "badUrl" };
    let moved = null;
    const error = await change(({ items }) => {
      const item = items.find((i) => i.id === m.id);
      if (!item) return null;
      if (items.some((i) => i !== item && Core.key(i.url) === Core.key(url))) return "duplicate";
      item.title = (m.title || "").trim() || Core.hostName(url);
      delete item.auto;
      if (item.url !== url) { item.url = url; delete item.icon; moved = { ...item }; }
      return null;
    });
    if (moved) decorate(moved);
    return error ? { error } : {};
  },

  remove: (m) => change((state) => {
    const at = state.items.findIndex((i) => i.id === m.id);
    if (at < 0) return null;
    return { at, item: state.items.splice(at, 1)[0] };
  }),

  restore: (m) => change(({ items }) => {
    if (!items.some((i) => i.id === m.item.id)) items.splice(m.at, 0, m.item);
  }),

  order: (m) => change((state) => {
    const rank = new Map(m.ids.map((id, n) => [id, n]));
    state.items.sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6));
  }),

  async import(m) {
    const { good, bad } = Core.parseList(m.text);
    const added = await change(({ items }) => {
      const have = new Set(items.map((i) => Core.key(i.url)));
      const fresh = [];
      for (const g of good) {
        if (have.has(Core.key(g.url))) continue;
        have.add(Core.key(g.url));
        fresh.push({ id: newId(), url: g.url, title: g.title || Core.hostName(g.url), ...(g.title ? {} : { auto: true }) });
      }
      items.push(...fresh);
      return fresh;
    });
    (async () => {
      const todo = added.slice();
      await Promise.all([0, 1, 2].map(async () => { while (todo.length) await decorate(todo.shift()).catch(() => {}); }));
    })();
    return { added: added.length, skipped: good.length - added.length, bad };
  },

  settings: (m) => change((state) => { Object.assign(state.settings, m.set); }),
};

browser.runtime.onMessage.addListener((m, sender) => {
  if (m && Object.hasOwn(handlers, m.t)) return Promise.resolve(handlers[m.t](m, sender));
});

browser.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") browser.tabs.create({ url: browser.runtime.getURL("panel.html?view=page") });
});
