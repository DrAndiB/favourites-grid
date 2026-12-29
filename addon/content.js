"use strict";
/* The floating button on web pages, and the full-screen panel it opens.
   The favourites themselves are only ever shown inside the add-on's own frame,
   so the web page can't read them. */
(() => {
  if (window !== window.top || !(document.documentElement instanceof HTMLElement)) return;

  const SIZE = 48, EDGE = 12;
  let host, root, button, frame, conf = null;

  const css = `
    :host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; width: 0 !important; height: 0 !important;
      z-index: 2147483647 !important; display: block !important; }
    button { all: initial; position: fixed; box-sizing: border-box; width: ${SIZE}px; height: ${SIZE}px; border-radius: 16px;
      background: #24272ce6; border: 1px solid #ffffff38; box-shadow: 0 2px 10px #0006; cursor: pointer; touch-action: none;
      display: grid; place-items: center; transform-origin: 0 0; -webkit-tap-highlight-color: transparent; user-select: none; }
    button[hidden] { display: none; }
    button:focus-visible { outline: 3px solid #8ab8ff; outline-offset: 2px; }
    button.drag { background: #3b4048; }
    svg { width: 22px; height: 22px; fill: #fff; pointer-events: none; }
    iframe { all: initial; position: fixed; border: 0; background: Canvas; transform-origin: 0 0; }
    @media print { :host { display: none !important; } }
  `;

  function build() {
    host = document.createElement("div");
    root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = css;
    button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", browser.i18n.getMessage("openPanel"));
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 22 22");
    for (const [x, y] of [[1, 1], [12, 1], [1, 12], [12, 12]]) {
      const r = document.createElementNS(ns, "rect");
      for (const [k, v] of Object.entries({ x, y, width: 9, height: 9, rx: 2.8 })) r.setAttribute(k, v);
      svg.append(r);
    }
    button.append(svg);
    root.append(style, button);
    drag();
    document.documentElement.append(host);
  }

  /* Pinch zoom and desktop-width pages change the size of a CSS pixel. The visual
     viewport tells us by how much, so the button and panel keep their real size. */
  function place() {
    if (!host) return;
    const v = window.visualViewport;
    const s = v ? v.scale : 1;
    const plain = Math.abs(s - 1) < 0.05;
    const vw = plain ? document.documentElement.clientWidth || innerWidth : v.width * s;
    const vh = plain ? innerHeight : v.height * s;
    const ox = plain ? 0 : v.offsetLeft, oy = plain ? 0 : v.offsetTop, k = plain ? 1 : 1 / s;
    if (!button.classList.contains("drag")) {
      const x = conf.side === "left" ? EDGE : vw - SIZE - EDGE;
      const y = Math.max(EDGE, Math.min(vh - SIZE - EDGE, vh * (1 - conf.bottom) - SIZE));
      Object.assign(button.style, { left: ox + x * k + "px", top: oy + y * k + "px", transform: plain ? "none" : `scale(${k})` });
    }
    if (frame) {
      Object.assign(frame.style, plain
        ? { left: 0, top: 0, width: "100%", height: "100%", transform: "none" }
        : { left: ox + "px", top: oy + "px", width: vw + "px", height: vh + "px", transform: `scale(${k})` });
    }
  }

  function drag() {
    let start = null, moved = false;
    button.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      const r = button.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width };
      moved = false;
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener("pointermove", (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < start.w / 5) return;
      moved = true;
      button.classList.add("drag");
      button.style.left = start.left + dx + "px";
      button.style.top = start.top + dy + "px";
    });
    const end = (e) => {
      if (!start) return;
      start = null;
      if (!moved) return;
      const v = window.visualViewport, plain = Math.abs(v.scale - 1) < 0.05;
      const w = plain ? innerWidth : v.width, h = plain ? innerHeight : v.height;
      const ox = plain ? 0 : v.offsetLeft, oy = plain ? 0 : v.offsetTop;
      const r = button.getBoundingClientRect();
      conf.side = r.left + r.width / 2 - ox < w / 2 ? "left" : "right";
      conf.bottom = Math.max(0, Math.min(1, 1 - (r.bottom - oy) / h));
      button.classList.remove("drag");
      place();
      send({ t: "settings", set: { side: conf.side, bottom: conf.bottom } });
    };
    button.addEventListener("pointerup", end);
    button.addEventListener("pointercancel", end);
    button.addEventListener("click", (e) => {
      if (e.isTrusted && !moved) open();
      moved = false;
    });
  }

  // After the add-on is updated or removed, old copies of this script lose their connection.
  function send(m) {
    try { return browser.runtime.sendMessage(m).catch(() => {}); } catch { teardown(); }
  }

  function open() {
    if (frame) return;
    let src;
    try { src = browser.runtime.getURL("panel.html?view=overlay"); } catch { return teardown(); }
    frame = document.createElement("iframe");
    frame.src = src;
    frame.title = browser.i18n.getMessage("name");
    root.append(frame);
    button.hidden = true;
    place();
    frame.addEventListener("load", () => frame && frame.focus(), { once: true });
  }

  function close() {
    if (!frame) return;
    frame.remove();
    frame = null;
    typing();
    if (!conf.button) teardown();
  }

  function teardown() {
    host?.remove();
    host = root = button = frame = undefined;
  }

  // The button would sit on top of the keyboard, so it steps aside while typing.
  function typing() {
    if (!button) return;
    const a = document.activeElement;
    const edits = a && (a.isContentEditable || a.tagName === "TEXTAREA" || a.tagName === "SELECT" ||
      (a.tagName === "INPUT" && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/.test(a.type)));
    button.hidden = Boolean(frame || edits);
  }

  function icons() {
    const out = [];
    for (const l of document.querySelectorAll('link[rel~="icon"], link[rel*="apple-touch-icon"]')) {
      if (!l.href) continue;
      const apple = /apple/.test(l.rel);
      out.push({ href: l.href, score: (apple ? 1000 : 0) + (parseInt(l.getAttribute("sizes"), 10) || (apple ? 180 : 32)) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 4);
  }

  browser.runtime.onMessage.addListener((m) => {
    if (m.t === "close") close();
    if (m.t === "icons") return Promise.resolve(icons());
  });

  function apply(settings = {}) {
    conf = { button: true, side: "right", bottom: 0.16, ...settings };
    if (conf.button && !host) build();
    if (!conf.button && host && !frame) teardown();
    if (host) { place(); typing(); }
  }

  browser.storage.local.get("settings").then(({ settings }) => apply(settings));
  browser.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.settings) apply(c.settings.newValue);
  });

  window.visualViewport?.addEventListener("resize", place);
  window.visualViewport?.addEventListener("scroll", place);
  window.addEventListener("resize", place);
  document.addEventListener("focusin", typing);
  document.addEventListener("focusout", () => setTimeout(typing, 150));
  window.addEventListener("pagehide", close);
})();
