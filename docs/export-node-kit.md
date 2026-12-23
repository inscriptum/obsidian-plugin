# export-node-kit — contract for insum CI

How insum builds, verifies and consumes the Node renderer kit (issues
export-node-release → html-export-renderer-artifact). The kit lets insum
render `.um` documents to the site HTML without an Obsidian installation.

## Build and verify

Run `npm ci` and `npm run build:export-node-kit` on a build machine with a
supported Node version. The build emits `dist/insum-render-kit-<version>.tgz`
and a SHA-256 sidecar. The package version comes from the plugin version.

The npm tarball includes the renderer, page migrations, export schema,
`MANIFEST.json`, the lockfile and bundled runtime dependencies. Consumers
need a compatible Node runtime; they do not need npm install or the source
repository. The browser loads the versioned CSS from jsDelivr. Diagram pages embed Pele for offline rendering.
The manifest includes the exact CSS URL and SHA-384 SRI for the packaged bytes.
The renderer references the packaged `main.css` through that URL.

The build extracts the tarball in a temporary directory and checks its kit
file checksums, contracts, legacy migrations, and exports with images. CI
runs the same verification across supported OS and Node versions.

## Consuming (insum CLI, html-export-command)

```bash
<unpack the tarball>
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

The migrations load no dependency and need no DOM, and never execute document content: the document is transformed
as JSON and returned with its text verbatim.

## Reproducibility and integrity

`MANIFEST.json` records the source revision, contracts, schema identity,
lockfile versions, dependency licenses, and checksums for the kit files.
The build derives the dependency closure from the repository lockfile and
uses npm to pack the installed runtime tree. Verify the tarball against its
`.sha256` sidecar. Byte-for-byte reproducibility across npm versions and
platforms has not yet been established.
