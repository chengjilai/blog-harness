// gen-index.js: derive every generated output from posts/ (one-way).
// Posts are self-contained: the publication date is IN the filename
// (posts/YYYY-MM-DD-<slug>.js — the Jekyll convention); modified is read
// from file info (mtime) and shown when it differs. Order: filename date
// desc, slug asc. Generated outputs are never hand-edited:
//   index.js, index.html shell, posts/*.html shells, sitemap.xml,
//   robots.txt, llms.txt, feed.xml
// Usage: nub --node gen-index.js [blogRepo]         (write all outputs)
//        nub --node gen-index.js --check [blogRepo] (exit 1 if any output is stale)
// SITE_URL env var overrides the sitemap/canonical base URL.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("./dom-stub.js");

const BLOG = (process.argv[2] === "--check" ? process.argv[3] : process.argv[2]) ||
  path.join(process.env.HOME, "chengjilai.github.io");
const SITE = (process.env.SITE_URL || "https://chengjilai.github.io").replace(/\/$/, "");
const DATE_RE = /^(\d{4}-\d{2}-\d{2})-(.+)\.js$/;

function postMeta(blog, f) {
  const m = f.match(DATE_RE);
  if (!m) throw new Error("posts/" + f + ": filename must be YYYY-MM-DD-<slug>.js");
  const src = fs.readFileSync(path.join(blog, "posts", f), "utf8");
  const title = src.match(/title\.textContent = "([^"]+)"/);
  if (!title) throw new Error("posts/" + f + ": no title.textContent assignment");
  const st = fs.statSync(path.join(blog, "posts", f));
  const mod = st.mtime.toISOString().slice(0, 10);
  return { slug: m[2], published: m[1], modified: mod, title: title[1] };
}

function esc(s) {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function htmlEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function xmlEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function descriptionFor(blog, f) {
  try {
    const ctx = load(["common.js", "posts/" + f], blog);
    const firstP = (ctx.document.body.children || []).find((c) => c.tag === "p");
    return (firstP ? firstP.textContent : "").replace(/\s+/g, " ").trim().slice(0, 160);
  } catch {
    return "";
  }
}

function urlFor(p) {
  return SITE + "/posts/" + p.published + "-" + p.slug + ".html";
}

function postShell(p) {
  const url = urlFor(p);
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "headline": p.title,
    "datePublished": p.published,
    "dateModified": p.modified,
    "author": { "@type": "Person", "name": "Jilai Cheng" },
    "url": url,
    "mainEntityOfPage": url,
  }).replace(/</g, "\u003c");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlEsc(p.title)}</title>
<meta name="description" content="${htmlEsc(p.description)}">
<link rel="canonical" href="${htmlEsc(url)}">
<meta property="og:site_name" content="Jilai Cheng">
<meta property="og:title" content="${htmlEsc(p.title)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${htmlEsc(url)}">
<meta property="og:description" content="${htmlEsc(p.description)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${htmlEsc(p.title)}">
<meta name="twitter:description" content="${htmlEsc(p.description)}">
<meta property="article:published_time" content="${p.published}">
<meta property="article:modified_time" content="${p.modified}">
<link rel="alternate" type="application/atom+xml" href="${SITE}/feed.xml">
<script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <script src="../common.js"></script>
  <script src="${p.published}-${p.slug}.js"></script>
</body>
</html>
`;
}

function indexShell() {
  const description = "Technical notes on NixOS, Guix, Emacs, linkers, and command-line tools.";
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    "name": "Jilai Cheng",
    "url": SITE + "/",
    "description": description,
  }).replace(/</g, "\u003c");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jilai Cheng</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${SITE}/">
<meta property="og:site_name" content="Jilai Cheng">
<meta property="og:title" content="Jilai Cheng">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}/">
<meta property="og:description" content="${description}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="Jilai Cheng">
<meta name="twitter:description" content="${description}">
<link rel="alternate" type="application/atom+xml" href="${SITE}/feed.xml">
<script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <script src="common.js"></script>
  <script src="index.js"></script>
</body>
</html>
`;
}

function llmsTxt(meta) {
  const lines = ["# Jilai Cheng", "", "> Technical notes on NixOS, Guix, Emacs, linkers, and command-line tools.", "", "## Posts", ""];
  for (const p of meta) {
    lines.push(`- [${p.title}](${urlFor(p)}): ${p.description}`);
  }
  return lines.join("\n") + "\n";
}

function archiveHtml(meta) {
  const lines = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>Jilai Cheng — archive</title>",
    '<link rel="canonical" href="' + SITE + '/archive.html">',
    "</head>",
    "<body>",
    "<h1>Jilai Cheng</h1>",
    '<p>Every post, for crawlers and readers without JavaScript.</p>',
    "<ul>",
  ];
  for (const p of meta) {
    const url = urlFor(p);
    lines.push(
      `  <li><a href="${htmlEsc(url)}">${htmlEsc(p.title)}</a> — ${p.published}<br>${htmlEsc(p.description)}</li>`
    );
  }
  lines.push("</ul>", "</body>", "</html>");
  return lines.join("\n") + "\n";
}

function feedXml(meta) {
  const latest = meta.reduce((acc, p) => (p.modified > acc ? p.modified : acc), meta[0].modified);
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push('<feed xmlns="http://www.w3.org/2005/Atom">');
  lines.push("  <title>Jilai Cheng</title>");
  lines.push(`  <link href="${SITE}/" rel="alternate"/>`);
  lines.push(`  <link href="${SITE}/feed.xml" rel="self"/>`);
  lines.push(`  <id>${SITE}/</id>`);
  lines.push(`  <updated>${latest}T00:00:00Z</updated>`);
  for (const p of meta) {
    const url = urlFor(p);
    lines.push("  <entry>");
    lines.push(`    <title>${xmlEsc(p.title)}</title>`);
    lines.push(`    <link href="${xmlEsc(url)}"/>`);
    lines.push(`    <id>${xmlEsc(url)}</id>`);
    lines.push(`    <updated>${p.modified}T00:00:00Z</updated>`);
    lines.push(`    <summary>${xmlEsc(p.description)}</summary>`);
    lines.push("  </entry>");
  }
  lines.push("</feed>");
  return lines.join("\n") + "\n";
}

function metaFor(blog) {
  return fs.readdirSync(path.join(blog, "posts"))
    .filter((f) => f.endsWith(".js"))
    .map((f) => postMeta(blog, f))
    .sort((a, b) => (a.published === b.published ? a.slug.localeCompare(b.slug) : b.published.localeCompare(a.published)));
}

function generate(blog) {
  const meta = metaFor(blog);
  const links = meta.map((p) => {
    let label = p.title + " — " + p.published;
    if (p.modified > p.published) label += ", updated " + p.modified;
    return '  $("li", {}, [\n' +
      '    $("a", { href: "posts/' + p.published + '-' + p.slug + '.html", textContent: "' + esc(label) + '" }),\n' +
      "  ]),";
  }).join("\n");
  return (
    '"use strict";\n\n' +
    "// Title, per page. common.js sets up the head and stylesheet.\n" +
    'const title = document.createElement("title");\n' +
    'title.textContent = "Jilai Cheng";\n' +
    'document.head.appendChild(title);\n\n' +
    "// The post list, generated from posts/ (nub run gen). Order: filename date desc.\n" +
    'document.body.appendChild($("h1", { textContent: "Jilai Cheng" }));\n\n' +
    'document.body.appendChild($("h2", { textContent: "Posts" }));\n\n' +
    'document.body.appendChild($("ul", {}, [\n' +
    links + "\n" +
    "]));\n\n" +
    'document.body.appendChild($("p", {}, [\n  "Email: ",\n  $("a", { href: "mailto:chengjilai@sjtu.edu.cn", textContent: "chengjilai@sjtu.edu.cn" }),\n]));\n\n' +
    'document.body.appendChild($("p", {}, [\n  "GitHub: ",\n  $("a", { href: "https://github.com/chengjilai", textContent: "github.com/chengjilai" }),\n]));\n\n' +
    'document.body.appendChild($("p", {}, [\n  "Source: ",\n  $("a", { href: "https://github.com/chengjilai/chengjilai.github.io", textContent: "github.com/chengjilai/chengjilai.github.io" }),\n]));\n'
  );
}

function sitemapXml(meta) {
  const latest = meta.reduce((acc, p) => (p.modified > acc ? p.modified : acc), meta[0].modified);
  const urls = [
    { loc: SITE + "/", modified: latest },
    { loc: SITE + "/archive.html", modified: latest },
  ];
  for (const p of meta) urls.push({ loc: `${SITE}/posts/${p.published}-${p.slug}.html`, modified: p.modified });
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  for (const u of urls) {
    lines.push("  <url>");
    lines.push(`    <loc>${u.loc}</loc>`);
    lines.push(`    <lastmod>${u.modified}</lastmod>`);
    lines.push("  </url>");
  }
  lines.push("</urlset>");
  return lines.join("\n") + "\n";
}

function robotsTxt() {
  return "User-agent: *\nAllow: /\n\nSitemap: " + SITE + "/sitemap.xml\n";
}

function generateAll(blog) {
  const meta = metaFor(blog);
  for (const p of meta) p.description = descriptionFor(blog, p.published + "-" + p.slug + ".js");
  const shells = {};
  for (const p of meta) shells[p.published + "-" + p.slug + ".html"] = postShell(p);
  return {
    index: generate(blog),
    indexHtml: indexShell(),
    sitemap: sitemapXml(meta),
    robots: robotsTxt(),
    llms: llmsTxt(meta),
    feed: feedXml(meta),
    archive: archiveHtml(meta),
    shells,
  };
}

if (require.main === module) {
  const all = generateAll(BLOG);
  const targets = [
    [path.join(BLOG, "index.js"), all.index],
    [path.join(BLOG, "index.html"), all.indexHtml],
    [path.join(BLOG, "sitemap.xml"), all.sitemap],
    [path.join(BLOG, "robots.txt"), all.robots],
    [path.join(BLOG, "llms.txt"), all.llms],
    [path.join(BLOG, "feed.xml"), all.feed],
    [path.join(BLOG, "archive.html"), all.archive],
    ...Object.entries(all.shells).map(([name, out]) => [path.join(BLOG, "posts", name), out]),
  ];
  const check = process.argv[2] === "--check";
  if (check) {
    for (const [target, out] of targets) {
      const cur = fs.readFileSync(target, "utf8");
      if (cur !== out) {
        console.error("FAIL: " + path.basename(target) + " is stale — run: nub run fix (or nub --node gen-index.js)");
        process.exit(1);
      }
    }
    console.log("OK: index.js, index.html, post shells, sitemap.xml, robots.txt, llms.txt, feed.xml, archive.html match posts/");
  } else {
    for (const [target, out] of targets) fs.writeFileSync(target, out);
    console.log("wrote index.js, index.html, " + metaCount(BLOG) + " post shells, sitemap.xml, robots.txt, llms.txt, feed.xml, archive.html");
  }
}

function metaCount(blog) {
  return fs.readdirSync(path.join(blog, "posts")).filter((f) => f.endsWith(".js")).length;
}

module.exports = { generate, generateAll, sitemapXml, robotsTxt, llmsTxt, feedXml, archiveHtml, postShell, indexShell };
