// chengjilai.github.io harness: execute every page in a vm context with a
// stubbed DOM, then assert structure, link integrity, and highlight().
// Usage: nub --node test.js   (repo at $HOME/chengjilai.github.io)
"use strict";
const fs = require("fs");
const path = require("path");
const { ROOT, load } = require("./dom-stub.js");
const genIndex = require("./gen-index.js");

// posts/ is the single source of truth: slugs come from the directory, the
// index is generated (gen-index.js) — nothing is hand-mirrored here.
const POSTS = fs.readdirSync(path.join(ROOT, "posts"))
  .filter((f) => f.endsWith(".js"))
  .sort()
  .map((f) => f.replace(/\.js$/, ""));

const assert = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exit(1); } };

// ---- index ----
const idx = load(["common.js", "index.js"]);
assert(idx.document.head.children.length === 3, "index head charset+viewport+title");
const idxBody = idx.document.body.children;
assert(idxBody[0].tag === "h1" && idxBody[0].textContent === "Jilai Cheng", "index h1");
assert(idxBody[1].tag === "h2" && idxBody[1].textContent === "Posts", "Posts heading");
const genAll = genIndex.generateAll(ROOT);
const generated = [
  ["index.js", genAll.index],
  ["index.html", genAll.indexHtml],
  ["sitemap.xml", genAll.sitemap],
  ["robots.txt", genAll.robots],
  ["llms.txt", genAll.llms],
  ["feed.xml", genAll.feed],
  ["archive.html", genAll.archive],
  ...Object.entries(genAll.shells).map(([name, out]) => [path.join("posts", name), out]),
];
if (process.argv.includes("--fix")) {
  for (const [name, out] of generated) {
    const target = path.join(ROOT, name);
    if (fs.readFileSync(target, "utf8") !== out) {
      fs.writeFileSync(target, out);
      console.log(name + " regenerated");
    }
  }
} else {
  for (const [name, out] of generated) {
    assert(fs.readFileSync(path.join(ROOT, name), "utf8") === out, name + " is stale — run: nub run fix");
  }
}

// ---- each post ----
for (const slug of POSTS) {
  const ctx = load(["common.js", "posts/" + slug + ".js"]);
  const body = ctx.document.body.children;
  const title = ctx.document.head.children[2].textContent;
  assert(title && title.length > 0, slug + " title set");
  assert(body[0].tag === "h1" && body[0].textContent === title, slug + " h1 == title");
  const h2s = body.filter((c) => c.tag === "h2").map((c) => c.textContent);
  assert(h2s.every((h) => /^[1-9][0-9]*\. /.test(h) || h === "Posts" || h === "References"), slug + " numbered h2s");
  const last = body[body.length - 1];
  assert(last.tag === "p" && last.children[1] && last.children[1].tag === "a", slug + " source link last");
  // References (the aside) must cover every external link in the content;
  // the Source footer (last child) is appended after and excluded.
  const aside = body.find((c) => c.tag === "aside");
  const refHrefs = new Set();
  const collect = (el, into) => {
    if (!el) return;
    if (el.tag === "a" && el.attrs.href) into.push(el.attrs.href);
    (el.children || []).forEach((c) => collect(c, into));
  };
  if (aside) {
    const h = [];
    collect(aside, h);
    h.forEach((u) => refHrefs.add(u));
  }
  const contentLinks = [];
  for (const c of body.slice(0, body.length - 1)) collect(c, contentLinks);
  for (const u of new Set(contentLinks)) {
    if (!/^https?:\/\//.test(u)) continue;
    if (u.startsWith("https://github.com/chengjilai/chengjilai.github.io")) continue;
    assert(refHrefs.has(u), slug + " reference covers " + u);
  }
  if (aside) {
    const h = [];
    collect(aside, h);
    for (const u of h) assert(/^https?:\/\//.test(u), slug + " reference href is external: " + u);
  }
  assert(ctx.__workletUrls.length === 1, slug + " worklet added once");
}

// ---- cringe audit: lexical warnings on prose (code/pre subtrees skipped) ----
// Every pattern is unambiguous cringe in prose; a match is a warning the
// model must review (fix or justify) before committing. The deletion test
// ("does this word add a fact?") catches what this list cannot.
const CRINGE = [
  /\bexactly\b/, /\bactually\b/, /pure-/, /\bhand-rolled\b/,
  /\bdeliberate/, /silent killer/, /the killer detail/, /the demo that matters/,
  /\bthe tell\b/, /behind your back/, /disconnect away/, /\btwo walls\b/,
  /\bperiod\./, /demonstrated:/, /in the same session/, /in this repo/,
  /\s-- (?=[a-z"])/, // ASCII em-dash stand-in; the walk skips code/pre subtrees, the lookahead skips ' -- ' before another dash ("<r> -- --depth")
  /the config here/, /on the machine/, /\bthis machine\b/, /verified in/,
  /\bis deliberate\b/, /nothing to drift/, /length is not content/,
  /\bthis is how\b/, /\bthat is how\b/, /\bthis is why\b/, /\bthat is why\b/,
  /note that/, /worth knowing/, /worth noting/, /\bimportantly\b/,
  /\bcrucially\b/, /\bof course\b/, /\bbasically\b/, /\bessentially\b/,
  /\bsimply\b/, /\bthe reflex\b/, /\(step \d\)/, /one shell gotcha/,
  // classic AI-tell words (delve-class) + transition fillers; no legit use
  // in this blog's technical register. Judgment warnings: keep a word if it
  // carries a fact.
  /\bdelve\b/, /\btapestry\b/, /\blandscape\b/, /\bunlock(s|ed|ing)?\b/,
  /\bunleash\b/, /\bseamless\b/, /\belevate\b/, /\bsupercharge\b/,
  /\btestament\b/, /\bfoster\b/, /\bnavigate\b/, /\brealm\b/, /\bbeacon\b/,
  /\bpoised\b/, /\bunprecedented\b/, /\bbustling\b/, /\bunravel\b/,
  /\bmultifaceted\b/, /\bcutting-edge\b/, /\bgame-?changer\b/,
  /\brevolutioniz\w*\b/, /\bempower\b/, /\bleverage\b/, /\bunderscore\b/,
  /\bembark\b/, /\bshowcase\b/, /\bstreamline\b/, /\bpivotal\b/,
  /\bmeticulous\b/, /\bin conclusion\b/, /\bultimately\b/, /\boverall\b/,
  /\bfurthermore\b/, /\bmoreover\b/, /\bdive into\b/, /\bnew era\b/,
  /\bat its core\b/, /\bdeep dive\b/, /\bever-evolving\b/,
];
let cringe = 0;
for (const slug of POSTS) {
  const ctx = load(["common.js", "posts/" + slug + ".js"]);
  const prose = [];
  const walk = (el) => {
    if (!el) return;
    if (el.tag === "pre" || el.tag === "code" || el.tag === "samp") return;
    if (el.nodeType === 3) { prose.push(el.text || ""); return; }
    // Leaf element with set text (h1/h2/a/code built via {textContent}).
    // Containers aggregate children instead — their textContent would
    // include code/pre subtrees, which must not reach the audit.
    if (el._text !== undefined) { prose.push(el.textContent || ""); return; }
    (el.children || []).forEach(walk);
  };
  ctx.document.body.children.forEach(walk);
  const text = prose.join(" ").toLowerCase();
  for (const re of CRINGE) {
    const m = text.match(re);
    if (m) {
      cringe++;
      const i = m.index;
      const near = text.slice(Math.max(0, i - 20), i + re.source.length + 20).replace(/\s+/g, " ").trim();
      console.log("WARN " + slug + ": cringe /" + re.source + "/ ..." + near + "...");
    }
  }
}
if (cringe) console.log("WARN: " + cringe + " cringe warning(s) - review and fix before commit");

// ---- non-ASCII audit: prose only (code/pre/samp subtrees exempt, same walk as the
// cringe audit — a literal error string inside <samp> keeps its characters) ----
for (const slug of POSTS) {
  const ctx = load(["common.js", "posts/" + slug + ".js"]);
  const prose = [];
  const walk = (el) => {
    if (!el) return;
    if (el.tag === "pre" || el.tag === "code" || el.tag === "samp") return;
    if (el.nodeType === 3) { prose.push(el.text || ""); return; }
    if (el._text !== undefined) { prose.push(el.textContent || ""); return; }
    (el.children || []).forEach(walk);
  };
  ctx.document.body.children.forEach(walk);
  const bad = prose.join(" ").match(/[^\x00-\x7F]/g);
  assert(!bad, slug + ": non-ASCII in prose text: " + JSON.stringify([...new Set(bad)]));
}

// ---- link integrity (every <a> in every page) ----
const hrefs = [];
for (const files of [["common.js", "index.js"], ...POSTS.map((slug) => ["common.js", "posts/" + slug + ".js"])]) {
  const ctx = load(files);
  const walk = (el, path) => {
    if (!el) throw new Error("undefined DOM node at " + path + " in " + files[1]);
    if (el.tag === "a" && el.attrs.href) hrefs.push(el.attrs.href);
    (el.children || []).forEach((c, i) => walk(c, path + ">" + (el.tag || "?") + "[" + i + "]"));
  };
  ctx.document.body.children.forEach((c, i) => walk(c, "body[" + i + "]"));
}
for (const h of new Set(hrefs)) {
  // internal links must exist; external links are verified live by
  // check-links.js (no manual whitelist to drift)
  if (h.startsWith("posts/")) assert(fs.existsSync(path.join(ROOT, h)), "internal exists: " + h);
}

// ---- each post HTML shell's <script src> must resolve to a real file ----
// The harness loads JS directly (never through the shell), so a shell that
// references a renamed/missing JS file would render a blank page unseen by
// every other check. Resolve src against the shell's own directory.
for (const f of fs.readdirSync(path.join(ROOT, "posts")).filter((f) => f.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(ROOT, "posts", f), "utf8");
  // Scripts must sit inside <body>: a classic script in <head> runs before
  // document.body exists, so the post's first body.appendChild throws and
  // the page renders blank. The stub's body exists from the start, so only
  // this shell-level check can see the difference.
  const firstScript = html.indexOf("<script src");
  const bodyTag = html.indexOf("<body>");
  assert(bodyTag !== -1 && bodyTag < firstScript, f + ": script tags must sit inside <body> (head scripts run before document.body exists)");
  // Static <meta charset> before the first body script: common.js's dynamic
  // meta is a no-op in Blink (encoding is fixed before scripts decode), and
  // a header-less host (file://) defaults to windows-1252 — the UTF-8 bytes
  // of a non-ASCII string then decode as one character per byte (mojibake).
  const metaCharset = html.indexOf('<meta charset="utf-8">');
  assert(metaCharset !== -1 && metaCharset < firstScript, f + ": shell needs <meta charset=\"utf-8\"> before the first script");
  assert(html.includes('<link rel="canonical"'), f + ": shell needs a canonical link");
  assert(html.includes('application/ld+json'), f + ": shell needs JSON-LD");
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const target = path.normalize(path.join(path.dirname(path.join("posts", f)), m[1]));
    assert(fs.existsSync(path.join(ROOT, target)), f + ": script src '" + m[1] + "' missing (" + target + ")");
  }
}

// ---- highlight() unit checks ----
const H = load(["common.js"]).highlight;
assert(H("const x = 1; // hi", "js").includes("tk-keyword"), "js keyword");
assert(H("pkill -f \"[k]mscon\" # c", "shell").includes("tk-string"), "shell string");
assert(H("(defun f () ; c", "elisp").includes("tk-keyword"), "elisp keyword");
assert(H("#define HDA_VERB(n) ((n)<<24)", "c").includes("tk-preproc"), "c preproc");
assert(H("def g():\n    return 1  # n", "python").includes("tk-comment"), "python comment");
assert(H("import builtins # c", "nix").includes("tk-keyword"), "nix keyword");
assert(H("x = ''\n  multi\n'' # c", "nix").includes("tk-string"), "nix indented string");
assert(!H("h2 { color: red; }", "css").includes("tk-number"), "css h2 not split");
assert(H("<script src=\"a.js\"></script>", "html").includes("tk-string"), "html attr string");
assert(H("<b>", "nope") === "&lt;b&gt;", "unknown lang escape-only");

// every lang used in posts must have a highlight rule — highlight() silently
// falls back to escape-only for unknown langs, so a typo would render plain
const commonSrc = fs.readFileSync(path.join(ROOT, "common.js"), "utf8");
const LANGS = new Set((commonSrc.match(/const LANGS = \{([\s\S]*?)\n\};/) || [])[1]
  .split("\n").map((l) => l.match(/^\s{2}([a-z0-9]+):/)).filter(Boolean).map((m) => m[1]));
for (const slug of POSTS) {
  const src = fs.readFileSync(path.join(ROOT, "posts", slug + ".js"), "utf8");
  // lazy match to the closing paren: survives commas inside the source string
  for (const m of src.matchAll(/highlight\(\s*[\s\S]*?"([a-z0-9]+)"\s*\)/g)) {
    assert(LANGS.has(m[1]), slug + ": highlight lang '" + m[1] + "' has no rule in common.js LANGS (" + [...LANGS].join(", ") + ")");
  }
}

console.log("OK: " + POSTS.length + " posts, " + new Set(hrefs).size + " unique hrefs, highlight units");
