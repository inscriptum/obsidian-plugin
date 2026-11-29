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
- `package.json` + `package-lock.json` — exactly two runtime dependencies,
  pinned exact and mirrored from the repo's own devDependencies (jsdom,
  dompurify). The lockfile pins the whole transitive tree.
- `entry.mjs` — version-gated re-export: checks Node against
  `MANIFEST.json` nodeEngines before anything loads and rejects with a
  clear diagnostic (works even before `npm ci`).
- `schema.json` — the plugin's editor schema artifact (schema_id /
  schema_hash / plugin_version recorded in MANIFEST.json): the CLI
  validates `.um` documents against it before rendering. Rebuild the kit
  from a plugin run whenever the editor schema changes.
- `MANIFEST.json` — source revision, contracts, dependency versions with
  licenses, lockfile package versions, SHA-256 of every shipped file. No
  timestamps: the same source revision produces the same manifest.
- `README.md` — the consumer-facing usage notes.

`node_modules` is never part of the kit or the tarball.

## Build (insum CI)

From a fixed revision of this repository, on a build machine with Node ≥ 22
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

By default the script verifies the kit in a clean environment before
packing: a fresh temp directory outside the repository, `npm ci` strictly
from the kit lockfile, then a real export through `entry.mjs` — a legacy
`.um` page shape (noteSummary-era title page), a modern one, tables,
navigation, an image round-trip, and the Mermaid source + pinned CDN + SRI
assertions. Any failure exits non-zero. `--skip-verify` exists for CI that
runs the verification as a separate pipeline step.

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

The render is SERIAL ONLY (it installs jsdom browser globals for its
duration) — one export at a time per process.

## Reproducibility

- Source: pin the git revision; `MANIFEST.json.sourceRevision` records it.
- Dependencies: `npm ci` inside the unpacked kit installs exactly the
  lockfile tree; versions are also echoed in `MANIFEST.json` (with
  licenses for the direct deps).
- Integrity: verify every kit file against `MANIFEST.json.checksums` and
  the tarball against its `.sha256` before use.
- Input compatibility: the input contract is versioned
  (`inscriptum.node-renderer/input@1`); a renderer only accepts documents
  valid against its bundled `schema.json` — a future editor schema change
  requires a new kit build, and the schema hash in the manifest is the
  coordination point.
