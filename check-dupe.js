// check-dupe.js: semantic duplicate-topic gate for the blog (v3, two signals).
// A new topic (a note's h1 / draft title) is BLOCKED when it duplicates an
// existing post: the agent must update that post and mark the note to it
// (blog: <slug>, review: no) — never create a new post.
//
// Signals (calibrated on the real note/post corpus + adversarial cases):
//   1. TITLE (nomic-embed-text-v1.5, CPU, ~/embed/embed.py): HARD >= 0.70,
//      WARN 0.55–0.70. True dups 0.72–0.96, different topics <= 0.57.
//   2. CONTENT (Qwen3-Embedding-0.6B on lab's RTX 3050, warm systemd
//      service ~/embed/server.py, port 8700): HARD >= 0.85, WARN 0.75–0.85.
//      Full-document embedding: literal copies score 0.97+, same-topic
//      paraphrases (shared jargon) 0.85–0.90 (also caught by title),
//      different topics <= 0.75. Not a standalone topical signal.
//
// Reference: Qwen3-Embedding-8B-Q4 (llama.cpp) was measured — dup floor
// 0.79 vs 0.74, fresh baseline 0.49 vs 0.60, but the emacs near-miss still
// overlaps at 0.86 and the 8B cannot coexist with the 0.6B server on the
// 6GB card — 0.6B remains the production model.
//
// Fallback: if the Qwen3 server is down the content signal is skipped
// (warn); if nomic is also unreachable the check fails OPEN.
// Usage: nub --node check-dupe.js <note.html|post.js> [blogRoot]
"use strict";
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { ROOT, load } = require("./dom-stub.js");

const T_HARD = 0.70, T_WARN = 0.55;       // title signal (nomic)
const C_HARD = 0.85, C_WARN = 0.75;       // content signal (qwen3 GPU)
const SSH_HOST = "lab";
const BLOG = process.argv[3] || path.join(process.env.HOME, "chengjilai.github.io");

function titleOf(file) {
  const src = fs.readFileSync(file, "utf8");
  if (file.endsWith(".html")) {
    const m = src.match(/<h1>([^<]+)/);
    if (!m) throw new Error(file + ": no <h1>");
    return m[1].trim();
  }
  const m = src.match(/title\.textContent = "([^"]+)"/);
  if (!m) throw new Error(file + ": no title.textContent");
  return m[1];
}

function bodyOf(file) {
  // note: strip HTML; draft post: render via the dom-stub and take textContent
  const src = fs.readFileSync(file, "utf8");
  if (file.endsWith(".html")) {
    return src.replace(/<!--[\s\S]*?-->/g, " ").replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 12000);
  }
  try {
    const ctx = load(["common.js", file.replace(/^.*?posts\//, "posts/")], BLOG);
    return ((ctx.document.head.children[2] ? ctx.document.head.children[2].textContent : "") + " " + (ctx.document.body.textContent || "")).replace(/\s+/g, " ").trim().slice(0, 12000);
  } catch (e) { return titleOf(file); }
}

function existingPosts(blog, excludeFile) {
  const b = blog || BLOG;
  const out = [];
  const exSlug = excludeFile ? path.basename(excludeFile).replace(/\.(js|html)$/, "") : null;
  for (const f of fs.readdirSync(path.join(b, "posts")).filter((x) => x.endsWith(".js")).sort()) {
    if (exSlug && f.replace(/\.js$/, "") === exSlug) continue; // don't check a draft against itself
    const src = fs.readFileSync(path.join(b, "posts", f), "utf8");
    const m = src.match(/title\.textContent = "([^"]+)"/);
    if (!m) continue;
    let body;
    try {
      const ctx = load(["common.js", "posts/" + f], b);
      body = ((ctx.document.head.children[2] ? ctx.document.head.children[2].textContent : "") + " " + (ctx.document.body.textContent || "")).replace(/\s+/g, " ").trim().slice(0, 12000);
    } catch (e) { body = m[1]; }
    out.push({ slug: f.replace(/\.js$/, ""), title: m[1], body });
  }
  return out;
}

// run a remote embedder; returns scores array (flat for 1 candidate, nested for many)
function remote(hostCmd, payload) {
  return new Promise((resolve, reject) => {
    const p = spawn("ssh", [SSH_HOST, hostCmd], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", errOut = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error("embedder timeout")); }, 120000);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (errOut += d));
    p.stdin.on("error", () => {});
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("ssh exit " + code + " " + errOut.trim().slice(0, 50)));
      let parsed;
      try { parsed = JSON.parse(out); } catch (e) { return reject(new Error("bad response")); }
      if (parsed.error) return reject(new Error(parsed.error.slice(0, 50)));
      resolve(parsed.scores);
    });
    p.stdin.write(JSON.stringify(payload));
    p.stdin.end();
  });
}

const NOMIC = "cd ~/embed && ./.venv/bin/python embed.py";
const QWEN = "curl -s -m 60 -X POST localhost:8700/embed -H 'Content-Type: application/json' -d @/dev/stdin";

async function titleScores(cands, targets) {
  return remote(NOMIC, cands.length > 1 ? { candidates: cands, targets } : { candidate: cands[0], targets });
}
async function contentScores(cands, targets) {
  return remote(QWEN, cands.length > 1 ? { candidates: cands, targets } : { candidate: cands[0], targets });
}

async function check(cands, posts, out) {
  const log = (s) => { (out || console).log(s); };
  const fail = (s) => { (out || console).error(s); };
  const titleCands = cands.map((c) => c.title);
  const bodyCands = cands.map((c) => c.body);
  const titleTargets = posts.map((p) => p.title);
  const bodyTargets = posts.map((p) => p.body);

  let ts = null, cs = null;
  try { ts = await titleScores(titleCands, titleTargets); }
  catch (e) { log("WARN: title embedder unreachable (" + e.message.slice(0, 40) + ")"); }
  try { cs = await contentScores(bodyCands, bodyTargets); }
  catch (e) { log("WARN: content embedder (qwen3 GPU) unreachable (" + e.message.slice(0, 40) + ") — content signal skipped"); }
  if (!ts && !cs) { log("WARN: no embedder reachable — dupe check skipped (fail-open)"); return { status: "skip" }; }

  const tMat = ts ? (Array.isArray(ts[0]) ? ts : [ts]) : [];
  const cMat = cs ? (Array.isArray(cs[0]) ? cs : [cs]) : [];
  const results = [];
  for (let i = 0; i < cands.length; i++) {
    const rows = [];
    for (let j = 0; j < posts.length; j++) {
      rows.push({ slug: posts[j].slug, title: posts[j].title, t: tMat[i] ? tMat[i][j] : null, c: cMat[i] ? cMat[i][j] : null });
    }
    const tHits = rows.filter((r) => r.t != null && r.t >= T_HARD).sort((a, b) => b.t - a.t);
    const cHits = rows.filter((r) => r.c != null && r.c >= C_HARD).sort((a, b) => b.c - a.c);
    const near = rows.filter((r) =>
      (r.t != null && r.t >= T_WARN && r.t < T_HARD) || (r.c != null && r.c >= C_WARN && r.c < C_HARD));
    log("candidate: \"" + cands[i].title + "\" vs " + posts.length + " posts" +
      (ts ? " (title)" : "") + (cs ? " + content" : ""));
    if (tHits.length || cHits.length) {
      fail("FAIL: same topic as existing post(s):");
      for (const h of tHits) fail("  [title]   posts/" + h.slug + ".js  (" + h.t.toFixed(2) + ")  \"" + h.title + "\"");
      for (const h of cHits) fail("  [content] posts/" + h.slug + ".js  (" + h.c.toFixed(2) + ")  \"" + h.title + "\"");
      const first = (tHits[0] || cHits[0]);
      fail("Do NOT create a new post. Update posts/" + first.slug + ".js with the new content" +
        (out ? "" : "\n  and mark the note") + "\n" +
        "  blog: " + first.slug.replace(/^\d{4}-\d{2}-\d{2}-/, "") + "  +  review: no  (or shelve it).");
      results.push({ status: "fail", tHits, cHits });
    } else {
      const tNear = near.filter((r) => r.t != null && r.t >= T_WARN && r.t < T_HARD);
      const cNear = near.filter((r) => r.c != null && r.c >= C_WARN && r.c < C_HARD);
      if (near.length) {
        log("WARN: possibly overlapping topic:");
        for (const n of tNear) log("  [title]   posts/" + n.slug + ".js  (" + n.t.toFixed(2) + ")  \"" + n.title + "\"");
        for (const n of cNear) log("  [content] posts/" + n.slug + ".js  (" + n.c.toFixed(2) + ")  \"" + n.title + "\"");
        log("WARN: read the listed post(s) in full before deciding; a WARN is not");
        log("      resolved by ignoring it. Real overlap: update that post. Topics");
        log("      differ: create the new post and state the one-line distinction");
        log("      in its commit message.");
      }
      log("OK: no same-topic duplicate");
      results.push({ status: "ok", near });
    }
  }
  return { status: results.some((r) => r.status === "fail") ? "fail" : "ok", results };
}

async function main() {
  const candFile = process.argv[2];
  if (!candFile) { console.error("usage: nub --node check-dupe.js <note.html|post.js> [blogRoot]"); process.exit(2); }
  const posts = existingPosts(process.argv[3], candFile);
  const cands = [{ title: titleOf(candFile), body: bodyOf(candFile) }];
  const r = await check(cands, posts);
  if (r.status === "fail") process.exit(1);
}

if (require.main === module) main();
module.exports = { check, titleOf, bodyOf, existingPosts, T_HARD, T_WARN, C_HARD, C_WARN };
