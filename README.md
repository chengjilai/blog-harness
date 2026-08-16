# blog-harness

The generator and test harness for `chengjilai.github.io` — a JS-built
blog whose posts are the single source of truth.

`posts/*.js` render paragraphs, headings, code blocks, and references
through a small DOM helper; this harness turns the same directory into
the site's other output files.

## What it generates

From `posts/*.js`:

- `index.js` — generated post list, sorted by filename date
- `index.html` — static metadata shell
- `posts/*.html` — generated metadata shells, one per post
- `sitemap.xml`
- `robots.txt`
- `llms.txt`
- `feed.xml`
- `archive.html`

Each post shell carries title, description, canonical URL, Open Graph
and Twitter tags, article publication/modified times, Atom autodiscovery,
and `BlogPosting` JSON-LD. The article content is still built at runtime
by `common.js` and the post script.

## Usage

```sh
nub install           # first use only; installs node-html-parser
nub run gen           # write every generated output
nub run check         # structure, generated outputs, links, notes
nub run fix           # regenerate outputs, then fix structure issues
nub run dupe -- note-or-draft   # semantic duplicate-topic gate
SITE_URL=... nub run gen         # override the canonical/sitemap base
```

`gen-index.js` also runs standalone:

```sh
node gen-index.js /path/to/blog
node gen-index.js --check /path/to/blog
```

## Layout

- `gen-index.js` — generator
- `test.js` — DOM/structure/cringe/ASCII checks
- `check-links.js` — external link verification
- `check-notes.js` — source-note to post mapping
- `check-dupe.js` — title/content duplicate gate
- `dom-stub.js` — minimal DOM used by the harness

## Source

This was extracted from the private `chengjilai/nixos` configuration so
the blog tooling can live in the open.

Licensed under Apache-2.0.
