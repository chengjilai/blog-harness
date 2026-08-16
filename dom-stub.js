// Shared DOM stub for the blog harness: run a page (common.js + its js) in a
// vm with a fake DOM, return the context. Used by test.js (structure),
// check-links.js (href collection) and check-dupe.js (full-text extraction).
// Keep the stub in sync with common.js's DOM surface ($ helper, highlight).
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = process.argv.slice(2).find((a) => !a.startsWith("-")) ||
  path.join(process.env.HOME, "chengjilai.github.io");

function makeEl(tag) {
  const el = {
    tag, className: "", style: {}, attrs: {}, children: [],
    _text: undefined,
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); return c; },
  };
  // textContent: a set value wins (leaf elements get $("h1", {textContent})),
  // otherwise aggregate children (text nodes + nested elements) — so
  // document.body.textContent is the FULL rendered text of a page.
  Object.defineProperty(el, "textContent", {
    get() {
      if (this._text !== undefined) return this._text;
      return this.children.map((c) =>
        c.nodeType === 3 ? (c.text || "") : (c.textContent || "")).join("");
    },
    set(v) { this._text = v; },
  });
  Object.defineProperty(el, "innerHTML", {
    set(v) {
      this._innerHTML = v;
      this._text = v.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    },
    get() { return this._innerHTML; },
  });
  return el;
}

// load(files[, root]): root defaults to the module ROOT (argv[2] or the
// blog dir); callers with a different base (check-dupe's BLOG) pass it.
function load(files, root) {
  const base = root || ROOT;
  const ctx = {
    document: { head: makeEl("head"), body: makeEl("body"), createElement: makeEl,
      createTextNode: (t) => ({ text: t, nodeType: 3 }), adoptedStyleSheets: null },
    CSSStyleSheet: class { replaceSync(css) { this.css = css; } },
    CSS: { paintWorklet: { addModule(u) { ctx.__workletUrls.push(u); } } },
    Blob, URL, console, __workletUrls: [],
  };
  vm.createContext(ctx);
  const code = files.map((f) => fs.readFileSync(path.join(base, f), "utf8")).join("\n;\n");
  vm.runInContext(code, ctx);
  return ctx;
}

module.exports = { ROOT, load };
