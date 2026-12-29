"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const C = require("../addon/lib/core.js");

test("addresses and searches are told apart", () => {
  assert.equal(C.toUrl("zeit.de"), "https://zeit.de/");
  assert.equal(C.toUrl(" today.rtl.lu/news?a=1 "), "https://today.rtl.lu/news?a=1");
  assert.equal(C.toUrl("http://192.168.1.5:8123/x"), "http://192.168.1.5:8123/x");
  assert.equal(C.toUrl("192.168.1.5:8123"), "http://192.168.1.5:8123/");
  assert.equal(C.toUrl("müller.de"), "https://xn--mller-kva.de/");
  for (const no of ["", "wetter", "wetter luxemburg", "3.5", "what is node.js", "javascript:alert(1)", "javascript://a.b/%0aalert(1)", "file:///etc/passwd", "about:config", "data:text/html,x"])
    assert.equal(C.toUrl(no), null, no);
});
test("search text is escaped", () => {
  assert.equal(C.searchUrl("a&b c", "duckduckgo"), "https://duckduckgo.com/?q=a%26b%20c");
  assert.match(C.searchUrl("x", "gone"), /^https:\/\/www\.google\.com/);
});
test("the same page is recognised", () => {
  assert.equal(C.key("https://www.zeit.de/"), C.key("http://zeit.de#top"));
  assert.notEqual(C.key("https://zeit.de/a"), C.key("https://zeit.de/b"));
});
test("long titles become short names", () => {
  const s = (a, b) => C.shortTitle(a, b);
  assert.equal(s("ZEIT ONLINE | Nachrichten, News, Hintergründe und Debatten", "https://www.zeit.de/"), "ZEIT ONLINE");
  assert.equal(s("News, sport and opinion from the Guardian's global edition | The Guardian", "https://www.theguardian.com/"), "The Guardian");
  assert.equal(s("Golem.de: IT-News für Profis", "https://www.golem.de/"), "Golem.de");
  assert.equal(s("How tiles work - Example News", "https://www.examplenews.com/a/b"), "How tiles work");
  assert.equal(s("", "https://www.wort.lu/"), "wort.lu");
});
test("lists survive a round trip", () => {
  const { good, bad } = C.parseList("ZEIT | zeit.de\n\n- golem.de\r\nnot a site\nA | B | example.org");
  assert.deepEqual(good.map((g) => [g.title, g.url]), [["ZEIT", "https://zeit.de/"], ["", "https://golem.de/"], ["A | B", "https://example.org/"]]);
  assert.deepEqual(bad, ["not a site"]);
  assert.deepEqual(C.parseList(C.formatList([{ title: "A | B", url: "https://example.org/" }])).good, [{ title: "A - B", url: "https://example.org/" }]);
});
test("moving keeps every favourite", () => {
  assert.deepEqual(C.move([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
  assert.deepEqual(C.move([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
});
test("both languages have the same texts, and every used text exists", () => {
  const fs = require("node:fs"), p = __dirname + "/../addon/";
  const en = require(p + "_locales/en/messages.json"), de = require(p + "_locales/de/messages.json");
  assert.deepEqual(Object.keys(en), Object.keys(de));
  const html = fs.readFileSync(p + "panel.html", "utf8");
  for (const m of html.matchAll(/data-(?:i18n|ph|label)="(\w+)"/g)) assert.ok(en[m[1]], m[1]);
});
