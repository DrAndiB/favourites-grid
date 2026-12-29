"use strict";
// Pure helpers, shared by the background script, the panel and the Node tests.
const Core = (() => {
  const ENGINES = {
    google: ["Google", "https://www.google.com/search?q="],
    duckduckgo: ["DuckDuckGo", "https://duckduckgo.com/?q="],
    startpage: ["Startpage", "https://www.startpage.com/do/search?q="],
    ecosia: ["Ecosia", "https://www.ecosia.org/search?q="],
    bing: ["Bing", "https://www.bing.com/search?q="],
    qwant: ["Qwant", "https://www.qwant.com/?q="],
  };
  const DEFAULTS = { engine: "google", button: true, side: "right", bottom: 0.16, cols: 5, newTab: false };

  // Returns a clean http(s) address, or null if the text is not one.
  function toUrl(text) {
    let s = String(text || "").trim();
    if (!s || /\s/.test(s)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      const host = s.split(/[/?#]/)[0];
      const named = /^([a-z0-9\u00a1-\uffff-]+\.)+[a-z\u00a1-\uffff][a-z0-9\u00a1-\uffff-]+(:\d+)?$/i.test(host);
      const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/i.test(host);
      if (!named && !local) return null;
      s = (local ? "http://" : "https://") + s;
    }
    try {
      const u = new URL(s);
      return /^https?:$/.test(u.protocol) && u.hostname ? u.href : null;
    } catch { return null; }
  }

  function searchUrl(text, engine) {
    return (ENGINES[engine] || ENGINES.google)[1] + encodeURIComponent(text.trim());
  }

  // Same page? Ignores http/https, "www.", a trailing slash and the #fragment.
  function key(url) {
    const u = new URL(url);
    return u.host.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search;
  }

  function hostName(url) {
    return new URL(url).hostname.replace(/^(www|m|mobile)\./, "");
  }

  const squash = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

  // "News, sport and opinion … | The Guardian" -> "The Guardian"
  function shortTitle(title, url) {
    const host = hostName(url);
    const parts = String(title || "").replace(/\s+/g, " ").trim()
      .split(/\s+[|–—·•»-]+\s+|:\s+/).map((p) => p.trim()).filter(Boolean);
    if (!parts.length) return host;
    const site = squash(host.split(".").slice(0, -1).join("") || host);
    const isSite = (p) => { const q = squash(p); return q.length > 2 && (q.includes(site) || site.includes(q)); };
    if (new URL(url).pathname.length <= 1) {
      const names = parts.filter(isSite).sort((a, b) => a.length - b.length);
      if (names.length) return names[0];
      return parts[0].length <= 30 ? parts[0] : host;
    }
    return parts.find((p) => !isSite(p)) || parts[0];
  }

  // One favourite per line: "address" or "Name | address".
  function parseList(text) {
    const good = [], bad = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      const line = raw.replace(/^\s*[-*•]\s+/, "").trim();
      if (!line) continue;
      const cut = line.lastIndexOf("|");
      const url = toUrl(cut < 0 ? line : line.slice(cut + 1));
      if (url) good.push({ title: cut < 0 ? "" : line.slice(0, cut).trim(), url });
      else bad.push(line);
    }
    return { good, bad };
  }

  function formatList(items) {
    return items.map((i) => `${i.title.replace(/\s*\|\s*/g, " - ")} | ${i.url}`).join("\n");
  }

  function hue(url) {
    let h = 0;
    for (const c of hostName(url)) h = (h * 31 + c.codePointAt(0)) % 360;
    return h;
  }

  function move(list, from, to) {
    const out = list.slice();
    out.splice(to, 0, out.splice(from, 1)[0]);
    return out;
  }

  return { ENGINES, DEFAULTS, toUrl, searchUrl, key, hostName, shortTitle, parseList, formatList, hue, move };
})();
if (typeof module !== "undefined") module.exports = Core;
