# export-node-kit — contract for insum CI

How insum builds, verifies and consumes the Node renderer kit (issues
export-node-release → html-export-renderer-artifact). The kit lets insum
render `.um` documents to the site HTML without an Obsidian installation.

## What the kit is

`dist/export-node-kit/` — sources, not a dependency tree:

- `renderer.mjs` (+ small chunks) — the renderer bundle built from
  `src/export/adapters/nodeRenderer.ts`; Mermaid is **not** bundled
  (rendering happens in the reader's browser from the pinned CDN with a
  readable-source fallback).
- `page-migrations.mjs` — the plugin's page migrations, built from
  `src/export/adapters/nodePageMigrations.ts` over
  `src/storage/um/umSchemas.ts`: brings a stored page of an older schema
  version to the current one. Plain JSON→JSON code — no dependency, no DOM.
- `package.json` + `package-lock.json` — exactly two runtime dependencies,
  pinned exact and mirrored from the repo's own devDependencies (jsdom,
  dompurify). The kit lockfile is DERIVED from the repository's own
  package-lock.json (dependency closure walk), so the transitive tree is
  a function of the source revision, not of the registry state at build
  time.
- `entry.mjs` — version-gated re-export: checks Node against
  `MANIFEST.json` nodeEngines before anything loads and rejects with a
  clear diagnostic (works even before `npm ci`).
- `schema.json` — the plugin's editor schema artifact (schema_id /
  schema_hash / plugin_version recorded in MANIFEST.json), generated
  headlessly from all editor profiles by `schema-artifact.mjs`. Its
  `profiles` map describes note, title, and plain from their actual
  ProseMirror schemas, including top nodes and family versions. Top-level
  `nodes` and `marks` remain title-profile aliases. Consumers should select
  the profile from page metadata before validation. Rebuild the kit whenever
  any profile changes; `--schema <path>` accepts only the current artifact
  contract. Older consumers that use only top-level `nodes` / `marks` can
  still reject unknown roots, and must also enforce their supported page
  versions before editing a page.
- `MANIFEST.json` — source revision, contracts, dependency versions with
  licenses, lockfile package versions, SHA-256 of every shipped file. No
  timestamps: the same source revision produces the same manifest.
- `supportedPageSchemaVersions` in `MANIFEST.json` maps each `.um` page
  family to the maximum version known by this build. It is derived from the
  editor's storage constants and agrees with the versions in `schema.json`'s
  profile entries. The same map
  is exported by `entry.mjs` as `SUPPORTED_PAGE_SCHEMA_VERSIONS`.
  Missing page metadata cannot be ordered by a version comparison alone;
  the page migrations below resolve such a page the way the plugin does.
- `README.md` — the consumer-facing usage notes.

`node_modules` is never part of the kit or the tarball.

## Build (insum CI)

From a fixed revision of this repository, on a build machine with Node
`^22.22.2 || ^24.15.0 || >=26.0.0`
and network access:

```bash
git checkout <fixed-revision>
npm ci
node scripts/build-export-node-kit.mjs
```

The script rebuilds the renderer bundle itself (safe to run after
`npm run build`, which wipes `dist/`), assembles the kit, generates the
lockfile, and packs `dist/inscriptum-export-node-kit-<version>.tar.gz` with
its `sha256` file. Attach the tarball and the checksum to the insum release
(`html-export-renderer-artifact`).

## Verification

After packing, the script verifies the PACKED TARBALL end-to-end in a
clean environment: a fresh temp directory outside the repository, extract
the tarball, recompute every MANIFEST checksum from the extracted files.
The page migrations run next, before a single dependency is installed, in
plain Node with code generation from strings disabled: every page of
`tests/fixtures/legacy-pages` must come out as the plugin's own migration
leaves it (pinned in `expected.json`), document text must pass through as
data, and newer or unknown versions must be refused. Then `npm ci` strictly
from the kit lockfile and a real export through `entry.mjs` — a legacy
`.um` page shape (noteSummary-era title page), a modern one, tables,
navigation, an image round-trip, the Mermaid source + pinned CDN + SRI
assertions, and the migrated legacy cover rendered from the kit's own
output. What ships is what gets tested. Any failure exits non-zero.
`--skip-verify` exists for CI that runs the verification as a separate
pipeline step.

## Consuming (insum CLI, html-export-command)

```bash
<unpack the tarball>
npm ci --ignore-scripts   # inside the kit directory
node -e "import('./entry.mjs')"   # version gate; throws on old Node
```

```js
import { renderNodeExport, NODE_RENDERER_INPUT_CONTRACT } from "./entry.mjs";

const output = await renderNodeExport({
  contract: NODE_RENDERER_INPUT_CONTRACT,
  title, created, modified,
  pages: [{ order: 0, title: "Page", document: noteDocJson }],
  images: [{ id: "media/pic.png", data: base64 }],
  options: { showContents: true },
});
// write output.files relative to the site root; surface output.warnings.
```

Failure modes the CLI must handle:

- old/missing Node → `entry.mjs` throws with the required version in the
  message (before any dependency loads);
- unsupported node/mark → the promise rejects with
  `UnsupportedNodeError`, `error.code === "unsupported-node"` — match by
  code across this boundary; the export produced nothing (fail-closed);
- missing image payloads and un-sanitizable SVG → `output.warnings`
  (`image-missing` / `svg-unsafe` with the resource id), the export
  completes without them.

User SVG CSS is restricted to a safe subset of presentation properties and
values. Unsupported styling, including at-rules and external image sources,
is removed; some SVG artwork may consequently render differently.

The render is SERIAL ONLY (it installs jsdom browser globals for its
duration) — one export at a time per process.

## Page migrations

A page stored at an older schema version reaches the current one through
the plugin's own migrations (`src/storage/um/umSchemas.ts`), so nothing
about them is duplicated in insum. `migratePageDocument` takes one page's
manifest fields and document and returns the page to render:

```js
import { migratePageDocument, PAGE_MIGRATIONS_INPUT_CONTRACT } from "./entry.mjs";

const page = await migratePageDocument({
  contract: PAGE_MIGRATIONS_INPUT_CONTRACT,
  order: note.order,               // the manifest descriptor fields
  schema: note.schema,             // null when the container predates them
  schemaVersion: note.schemaVersion,
  document: noteDocJson,
});
```

The result carries `inscriptum.page-migrations/output@1`
(`PAGE_MIGRATIONS_OUTPUT_CONTRACT`):

- `ok: true` — render `page.document`: it is at `page.toVersion`, the
  current version of `page.family` in this build. `page.migrated` is false
  when the page was already current; its document is then the input object,
  untouched. A page without schema metadata gets its family from `order`
  and is treated as current, as the plugin does on load.
- `ok: false` — the page was not changed. `reason` is
  `unsupported-version` (a known family above `supportedVersion`: the
  reader needs a newer insum and kit), `unknown-family` (a family this
  build does not know) or `migration-failed` (the chain failed on an older
  page). `message` names the family and the versions.

Order per page: migrate, validate the returned document against
`schema.json`, render. The migrations neither replace that validation nor
repeat the repairs the editor applies when it opens a page — a document
that is still defective at its current version is reported by validation,
not repaired. Malformed `order`, `schema`, `schemaVersion` or `document`
values throw a `TypeError`: the plugin refuses such a container outright.

The migrations load no dependency and need no DOM — they work before
`npm ci` — and never execute document content: the document is transformed
as JSON and returned with its text verbatim.

## Reproducibility

- Source: pin the git revision; `MANIFEST.json.sourceRevision` records it.
- Dependencies: the kit lockfile is derived from the repository lockfile,
  so `npm ci` inside the unpacked kit installs exactly the tree the
  revision pinned; versions are also echoed in `MANIFEST.json` (with
  licenses for the direct deps).
- Integrity: verify every kit file against `MANIFEST.json.checksums` and
  the tarball against its `.sha256` (`shasum -a 256 -c
  inscriptum-export-node-kit-<version>.tar.gz.sha256`). The tarball is
  packed with pinned header fields (epoch mtime, uid/gid 0, sorted
  entries, timestamp-free gzip), so the same revision reproduces it
  byte-for-byte.
- Input compatibility: the input contract is versioned
  (`inscriptum.node-renderer/input@1`); a renderer only accepts documents
  valid against its bundled `schema.json` — a future editor schema change
  requires a new kit build, and the schema hash in the manifest is the
  coordination point. The page-migrations contracts are versioned the same
  way (`inscriptum.page-migrations/input@1` and `output@1`, recorded in
  `MANIFEST.json` under `pageMigrations`), and the migrations, the schema
  and `supportedPageSchemaVersions` always come from one plugin revision —
  the one the kit was built from.
