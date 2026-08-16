// check-links.js: verify every external href in the blog live.
// External links get a real HTTP check (curl, following redirects, 2xx
// required) via HTTP(S)_PROXY, else the local smart-proxy (127.0.0.1:8888,
// WARP-routes GFW-blocked hosts) if listening, else direct. Transport
// errors (throttle/DNS) WARN; HTTP 4xx/5xx FAILS. Internal links are
// checked by test.js.
// Usage: nub --node check-links.js [repo]
"use strict";
const fs = require("fs");
const path = require("path");
const net = require("net");
const { execFile } = require("child_process");
const { ROOT, load } = require("./dom-stub.js");

const hrefs = new Set();
const pages = ["index.js",
  ...fs.readdirSync(path.join(ROOT, "posts")).filter((f) => f.endsWith(".js")).sort(),
];
for (const page of pages) {
  const files = page === "index.js" ? ["common.js", "index.js"] : ["common.js", "posts/" + page];
  const ctx = load(files);
  const walk = (el) => {
    if (!el) return;
    if (el.tag === "a" && el.attrs.href) hrefs.add(el.attrs.href);
    (el.children || []).forEach(walk);
  };
  ctx.document.body.children.forEach(walk);
}

// Proxy resolution: env wins; else 127.0.0.1:8888 if the smart-proxy is
// listening (checked once at startup); else null (direct).
const PROXY_P = Promise.resolve(
  process.env.HTTPS_PROXY || process.env.HTTP_PROXY ||
  new Promise((r) => { const s = net.connect(8888, "127.0.0.1"); s.once("connect", () => { s.destroy(); r("http://127.0.0.1:8888"); }); s.once("error", () => r(null)); }));

// hit() returns the HTTP code, or "ERR" on a transport failure.
function hit(h) {
  return PROXY_P.then((px) => new Promise((resolve) => {
    const args = ["-4", "-sL", "-o", "/dev/null", "--max-time", "10"];
    if (px) args.push("-x", px);
    args.push("-w", "%{http_code}", h);
    execFile("curl", args, (err, stdout) => resolve(err ? "ERR" : stdout.trim()));
  }));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Per-host pacing. Normal hosts get a 150ms gap; a host that returns a
// transport error escalates to 20s spacing — throttled hosts (codeberg
// drops connections for ~40s after a burst) recover only after a pause.
// Workers for the same host share the lastHit clock, so they serialize.
// A throttled host returns to normal after 3 consecutive successes.
const PACE_NORMAL = 150, PACE_THROTTLED = 20000;
const hostPace = new Map();   // host -> paced interval ms
const hostStreak = new Map(); // host -> consecutive successes
const lastHit = new Map();    // host -> ms of last request
const pace = async (host) => {
  const ms = hostPace.get(host) || PACE_NORMAL;
  const wait = ms - (Date.now() - (lastHit.get(host) || 0));
  if (wait > 0) await sleep(wait);
  lastHit.set(host, Date.now());
};

(async () => {
  let fail = 0, warn = 0;
  const externals = [...hrefs].sort()
    .filter((h) => /^https?:/i.test(h) && !h.startsWith("posts/"));
  for (const h of [...hrefs].sort()) {
    if (!h.startsWith("posts/") && !/^https?:/i.test(h)) console.log("skip " + h); // mailto: etc
  }
  // politeness: parallel ACROSS hosts (6 at a time), serial WITHIN a host
  // (150ms gap) — hosts throttle per-IP, not per-URL.
  const byHost = new Map();
  for (const h of externals) {
    const host = new URL(h).hostname;
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(h);
  }
  const hosts = [...byHost.keys()];
  const CONCURRENCY = 6;
  const batch = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) },
    (_, i) => arr.slice(i * n, i * n + n));
  for (const grp of batch(hosts, CONCURRENCY)) {
    await Promise.all(grp.map(async (host) => {
      const urls = byHost.get(host);
      let i = 0;
      const worker = async () => { // per-host mini-concurrency: proxy/WARP
        while (i < urls.length) {  // pipelines ~3x faster than serial
          const h = urls[i++];
          let code = "ERR";
          for (let attempt = 1; attempt <= 3; attempt++) {
            await pace(host);
            code = await hit(h);
            if (code !== "ERR") break;
            hostPace.set(host, PACE_THROTTLED); // back off for this host
            await sleep(PACE_THROTTLED);
          }
          if (code.startsWith("2")) {
            hostStreak.set(host, (hostStreak.get(host) || 0) + 1);
            if (hostStreak.get(host) >= 3) { hostPace.delete(host); hostStreak.delete(host); }
            console.log("ok   " + code + " " + h);
          } else if (code === "ERR") {
            hostStreak.set(host, 0);
            warn++;
            console.log("WARN " + h + ": transport error (host throttling/DNS?) - re-run to confirm");
          } else {
            fail++;
            console.log("FAIL " + code + " " + h);
          }
          await sleep(150);
        }
      };
      await Promise.all(Array.from({ length: 3 }, worker));
    }));
  }
  if (fail) {
    console.error("FAIL: " + fail + " dead external link(s) (HTTP 4xx/5xx)");
    process.exit(1);
  }
  if (warn) console.log("WARN: " + warn + " unverifiable link(s) - re-run check-links.js after a pause");
  console.log("OK: " + pages.length + " pages, " + hrefs.size + " unique hrefs" + (warn ? ", " + warn + " unverifiable" : ", all external links live"));
})();

