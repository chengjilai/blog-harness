// check-notes.js: read the session-recap register DIRECTLY — the note->blog
// mapping lives in each note's HTML (`<!-- blog: <slug|pending|shelved> -->`,
// plus `<!-- review: yes|no -->` for whether the note needs review next
// close-out). No MAPPING table to keep in sync.
// Strict rules:
//   - exactly one blog: marker per note (one note -> at most one blog)
//   - blog: <slug> must exist as a post; pending|shelved need no post
//   - review: must be yes|no (missing = yes, with a warning)
//   - every post must have >= 1 source note (provenance)
// Prints the REVIEW list (notes to read next close-out).
// Usage: cd <skill>/scripts && nub install && nub --node check-notes.js [blogRepo] [notesDir]
"use strict";
const fs = require("fs");
const path = require("path");
const { parse } = require("node-html-parser");

const BLOG = process.argv[2] || path.join(process.env.HOME, "chengjilai.github.io");
const NOTES = process.argv[3] || path.join(process.env.HOME, "session-recap");

// post identity is the slug; filenames carry a YYYY-MM-DD- prefix (published)
const postFiles = new Set(fs.readdirSync(path.join(BLOG, "posts"))
  .filter((f) => f.endsWith(".js"))
  .map((f) => f.replace(/\.js$/, "").replace(/^\d{4}-\d{2}-\d{2}-/, "")));
const noteFiles = fs.readdirSync(NOTES).filter((f) => f.endsWith(".html")).sort();

let errors = 0, warnings = 0;
const err = (msg) => { errors++; console.error("FAIL: " + msg); };
const warn = (msg) => { warnings++; console.log("WARN: " + msg); };

function markers(file) {
  const html = fs.readFileSync(path.join(NOTES, file), "utf8");
  const doc = parse(html, { comment: true });
  const comments = [];
  const walk = (n) => {
    if (n.nodeType === 8) comments.push(n.rawText.trim());
    (n.childNodes || []).forEach(walk);
  };
  walk(doc);
  const blog = comments.filter((c) => /^blog:\s*\S/.test(c)).map((c) => c.replace(/^blog:\s*/, "").trim());
  const review = comments.filter((c) => /^review:\s*\S/.test(c)).map((c) => c.replace(/^review:\s*/, "").trim());
  return { blog, review };
}

const byNote = {};
const reviewNeeded = [];
let mapped = 0, pending = 0, shelved = 0;

for (const f of noteFiles) {
  const m = markers(f);
  const b = m.blog[0];
  const r = (m.review[0] || "yes").toLowerCase();
  if (m.blog.length !== 1) err(f + ": exactly one 'blog:' marker required (got " + m.blog.length + ")");
  if (m.review.length > 1) err(f + ": at most one 'review:' marker (got " + m.review.length + ")");
  if (!["yes", "no"].includes(r)) err(f + ": review: must be yes|no (got '" + r + "')");
  if (m.review.length === 0) warn(f + ": no 'review:' marker (defaulting to yes)");
  byNote[f] = { blog: b, review: r };
  if (b === "pending" || b === "shelved") {
    if (b === "shelved") shelved++; else pending++;
  } else if (b) {
    if (!postFiles.has(b)) err(f + ": blog target '" + b + "' has no posts/" + b + ".js");
    else mapped++;
  }
  if (r === "yes") reviewNeeded.push(f);
}

// strict provenance: one blog can relate to > 0 session-recap notes
for (const p of [...postFiles].sort()) {
  if (!noteFiles.some((f) => byNote[f].blog === p)) err("post " + p + " has no source note in session-recap");
}

// semantic dupe gate: a pending note (would-be new post) whose topic matches
// an existing post is BLOCKED — the agent must update that post instead.
// Fail-open when lab (the embedder host) is unreachable.
const { check, titleOf, bodyOf, existingPosts } = require("./check-dupe.js");
const pendingNotes = noteFiles.filter((f) => byNote[f].blog === "pending" && byNote[f].review === "yes");
const dupeCands = [];
for (const f of pendingNotes) {
  try {
    const nf = path.join(NOTES, f);
    dupeCands.push({ file: f, title: titleOf(nf), body: bodyOf(nf) });
  }
  catch (e) { warn(f + ": no h1 — dupe gate skipped for this note"); }
}

const skipped = noteFiles.filter((f) => byNote[f].review !== "yes");
(async () => {
const dupePosts = existingPosts(BLOG);
if (dupeCands.length) {
  try {
    const r = await check(dupeCands, dupePosts, { log: () => {}, error: () => {} });
    if (r.status === "fail") {
      r.results.forEach((res, i) => {
        const f = dupeCands[i].file;
        const hits = (res.tHits || []).concat(res.cHits || []);
        for (const h of hits) err(f + ": topic duplicates posts/" + h.slug + ".js (" + (h.t != null ? h.t.toFixed(2) : h.c.toFixed(2)) + ") \"" + h.title + "\" — update that post and mark this note blog: " + h.slug.replace(/^\d{4}-\d{2}-\d{2}-/, "") + " + review: no; do NOT create a new post");
      });
    } else if (r.status === "ok") {
      r.results.forEach((res, i) => {
        if (res.near.length) warn(dupeCands[i].file + ": topic possibly overlaps " + res.near.map((n) => "posts/" + n.slug + ".js (" + (n.t != null ? n.t.toFixed(2) : n.c.toFixed(2)) + ")").join(", ") + " — verify before creating a new post");
      });
    }
  } catch (e) {
    warn(dupeCands.length + " pending note(s): dupe check skipped (lab unreachable: " + e.message.slice(0, 40) + ")");
  }
}
console.log("notes: " + noteFiles.length + " (mapped " + mapped + ", pending " + pending + ", shelved " + shelved + "); posts: " + postFiles.size);
if (reviewNeeded.length) console.log("REVIEW (" + reviewNeeded.length + "): " + reviewNeeded.join(" "));
else console.log("REVIEW: none");
console.log("SKIP (" + skipped.length + "): " + skipped.join(" "));
if (errors) { console.error("FAILED: " + errors + " error(s)"); process.exit(1); }
console.log("OK" + (warnings ? " (" + warnings + " warning(s))" : ""));
})();
