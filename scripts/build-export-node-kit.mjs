#!/usr/bin/env node
/**
 * build-export-node-kit.mjs — the reproducible Node renderer kit
 * (issue export-node-release).
 *
 * Assembles dist/export-node-kit/: the built renderer and page-migrations
 * bundles, a pinned dependency manifest (package.json + generated
 * package-lock.json), a schema artifact for the consuming CLI, a
 * version-checking entry point, a README, and MANIFEST.json with per-file
 * SHA-256 checksums. The kit never contains node_modules or a full Mermaid
 * bundle — dependencies are installed from the lockfile by the consumer
 * (insum CI).
 *
 * Unless --skip-verify, the script then proves the kit in a clean
 * environment: a fresh temp directory OUTSIDE this repository, `npm ci`
 * from the kit's own lockfile, and a test export (images + Mermaid source
 * fallback + a legacy-shape page) run through the kit entry point. Before
 * the dependencies exist, the page migrations already have to migrate the
 * legacy pages of tests/fixtures/legacy-pages to the plugin's pinned
 * results, in plain Node with code generation from strings disabled.
 *
 * Finally packs the kit into dist/inscriptum-export-node-kit-<version>.tar.gz
 * (the compressed form insum CI attaches to a release) and writes its
 * SHA-256 next to it.
 *
 * Usage: node scripts/build-export-node-kit.mjs [--skip-verify] [--schema <path>]
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const skipVerify = args.includes("--skip-verify");
const schemaFlagIndex = args.indexOf("--schema");
const schemaOverride = schemaFlagIndex >= 0 ? args[schemaFlagIndex + 1] : null;

const repoPackage = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
const kitDeps = {
  jsdom: repoPackage.devDependencies.jsdom,
  dompurify: repoPackage.devDependencies.dompurify,
};
for (const [name, version] of Object.entries(kitDeps)) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Dependency ${name} must be pinned exactly in package.json, found "${version}".`);
  }
}

// CONTRACT: jsdom's supported Node versions, kept in sync with the entry check.
const NODE_ENGINES = "^22.22.2 || ^24.15.0 || >=26.0.0";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repo,
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed${options.capture ? `:\n${result.stderr}` : ""}`);
  }
  return result;
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// 1. Fresh renderer bundle. The plugin build (npm run build) empties dist/
// and wipes dist/export-node — rebuilding here keeps the kit self-contained
// regardless of what ran before.
console.log("[kit] Building the renderer bundle…");
run("npm", ["run", "build:export-node"]);
const bundleDir = join(repo, "dist", "export-node");
const bundleFiles = readdirSync(bundleDir).filter((name) => name.endsWith(".mjs"));
for (const entry of ["renderer.mjs", "page-migrations.mjs"]) {
  if (!bundleFiles.includes(entry)) {
    throw new Error(`dist/export-node/${entry} missing after the build`);
  }
}

// The kit's page-migration contracts come from the built bundle, so the
// manifest cannot drift from the code the consumer runs.
const { PAGE_MIGRATIONS_INPUT_CONTRACT, PAGE_MIGRATIONS_OUTPUT_CONTRACT } = await import(
  `file://${join(bundleDir, "page-migrations.mjs")}`
);

// 2. Schema artifact for the consuming CLI (validates .um input outside a
// vault). Generated headlessly from the editor schema by the built
// schema-artifact bundle — the same content the running plugin writes (the
// schema_hash in the manifest is the coordination point; CI needs no
// Obsidian). --schema <path> substitutes a pre-generated file.
let schemaText;
let schemaSource;
const { generateSchemaArtifact, supportedPageSchemaVersions, schemaArtifactVersion } = await import(
  `file://${join(bundleDir, "schema-artifact.mjs").split("file://").join("")}`
);
if (schemaOverride != null) {
  if (!existsSync(schemaOverride)) throw new Error(`--schema file not found: ${schemaOverride}`);
  schemaText = readFileSync(schemaOverride, "utf8");
  schemaSource = "provided schema artifact";
} else {
  console.log("[kit] Generating the schema artifact headlessly…");
  schemaText = `${JSON.stringify(await generateSchemaArtifact(repoPackage.version), null, 2)}\n`;
  schemaSource = "generated headlessly from all editor profile schemas";
}

const schema = JSON.parse(schemaText);

if (!schema.schema_id || !schema.schema_hash || !schema.plugin_version ||
    schema.schema_version !== schemaArtifactVersion || !schema.profiles?.note || !schema.profiles?.title || !schema.profiles?.plain) {
  throw new Error(`Schema artifact (${schemaSource}) lacks contract v${schemaArtifactVersion} profile schemas or schema identity fields.`);
}

for (const [family, version] of Object.entries(supportedPageSchemaVersions)) {
  if (schema.profiles[family]?.schema_version !== version || schema.profiles[family]?.family !== family) {
    throw new Error(`Schema artifact profile "${family}" does not match supported page version ${version}.`);
  }
}

// 3. Assemble the kit.
const kitDir = join(repo, "dist", "export-node-kit");
rmSync(kitDir, { recursive: true, force: true });
mkdirSync(kitDir, { recursive: true });
for (const name of bundleFiles) copyFileSync(join(bundleDir, name), join(kitDir, name));
writeFileSync(join(kitDir, "schema.json"), schemaText);

writeFileSync(
  join(kitDir, "package.json"),
  `${JSON.stringify(
    {
      name: "inscriptum-export-node",
      private: true,
      version: repoPackage.version,
      type: "module",
      engines: { node: NODE_ENGINES },
      // Pinned exact versions, mirrored from the repo's own devDependencies:
      // the kit installs only these two packages and nothing else.
      dependencies: kitDeps,
    },
    null,
    2,
  )}\n`,
);

  writeFileSync(
    join(kitDir, "entry.mjs"),
    `/**
 * inscriptum-export-node kit entry.
 *
 * Checks the Node version first (a clear diagnostic beats a cryptic
 * jsdom/bundle crash on an unsupported runtime) and works even with the
 * dependencies not installed yet. The renderer loads lazily on the first
 * renderNodeExport call; the consuming CLI imports renderNodeExport from
 * here and feeds the input contract (see README.md). An unsupported
 * document rejects with an UnsupportedNodeError whose .code is
 * "unsupported-node" — match by code, not by instanceof, across this
 * boundary. migratePageDocument brings one stored page to the current
 * version of its schema family through the plugin's own migrations; it
 * needs no dependency and no DOM.
 */
import { readFileSync } from "node:fs";
// Plain fs + JSON.parse instead of a JSON import attribute: the friendly
// version diagnostic must work on any Node the kit could realistically
// meet, before anything else loads — import attributes would throw a
// SyntaxError on older runtimes first.
const MANIFEST = JSON.parse(readFileSync(new URL("./MANIFEST.json", import.meta.url), "utf8"));

// Runs at entry load, before the lazy renderer import below: on an
// unsupported Node the diagnostic fires even with dependencies missing.
const [major, minor, patch] = process.versions.node.split(".").map(Number);
const supported = (major === 22 && (minor > 22 || (minor === 22 && patch >= 2))) ||
  (major === 24 && minor >= 15) || major >= 26;
if (!supported) {
  throw new Error(
    "inscriptum-export-node requires Node.js " + MANIFEST.nodeEngines.range +
    ", found " + process.versions.node + ". Install a supported Node.js " +
    "version (see MANIFEST.json nodeEngines) and retry.",
  );
}

const load = () => import("./renderer.mjs");
export const renderNodeExport = (...args) => load().then((m) => m.renderNodeExport(...args));
export const NODE_RENDERER_INPUT_CONTRACT = MANIFEST.inputContract;
export const NODE_RENDERER_OUTPUT_CONTRACT = MANIFEST.outputContract;
export const KIT_MANIFEST = MANIFEST;
export const SUPPORTED_PAGE_SCHEMA_VERSIONS = MANIFEST.supportedPageSchemaVersions;
const loadPageMigrations = () => import("./page-migrations.mjs");
export const migratePageDocument = (...args) => loadPageMigrations().then((m) => m.migratePageDocument(...args));
export const PAGE_MIGRATIONS_INPUT_CONTRACT = MANIFEST.pageMigrations.inputContract;
export const PAGE_MIGRATIONS_OUTPUT_CONTRACT = MANIFEST.pageMigrations.outputContract;
`,
  );

writeFileSync(
  join(kitDir, "README.md"),
  `# inscriptum-export-node kit ${repoPackage.version}

Renders \`.um\` page data into the same standalone site HTML the Obsidian
plugin writes — without an Obsidian installation. Produced by the
obsidian-plugin repo (scripts/build-export-node-kit.mjs) from source
revision \`${"${MANIFEST.sourceRevision}"}\`.

## Requirements

- Node.js ${"${MANIFEST.nodeEngines.range}"} (checked by entry.mjs with a clear diagnostic).
- Network access for \`npm ci\` (installs exactly the lockfile tree —
  jsdom ${kitDeps.jsdom} and dompurify ${kitDeps.dompurify} with their
  pinned transitives, derived from the repository lockfile) and, at render
  time, for the reader's browser to load Mermaid from the pinned CDN
  (documents render as readable source text without it — no Mermaid
  bundle ships inside the kit).

## Usage

\`\`\`js
import { renderNodeExport, NODE_RENDERER_INPUT_CONTRACT } from "./entry.mjs";

const output = await renderNodeExport({
  contract: NODE_RENDERER_INPUT_CONTRACT,
  title, created, modified,
  pages: [{ order: 0, title: "Page", document: noteDocJson }],
  images: [{ id: "media/pic.png", data: base64Bytes }],
});
// output.files: [{ name, mime, data(base64) }] — write them relative to
// the site root; output.warnings: image-missing / svg-unsafe diagnostics;
// UnsupportedNodeError stops the export (fail-closed) on unknown nodes.
\`\`\`

schema.json is the plugin's editor schema artifact (schema_id/schema_hash
in MANIFEST.json), generated headlessly from every editor profile — the
same content the running plugin writes. \`profiles\` includes note, title,
and plain with each profile's real node/mark inventory, top node, content
expressions, and page-family version. Top-level \`nodes\` and \`marks\` remain
title-profile aliases. Consumers should select a profile from page metadata
before validating. Rebuild the kit when any profile changes so the artifact
and its hash stay compatible.

MANIFEST.json also exposes supportedPageSchemaVersions: a map from each
.um page schema family to the maximum version known by this build. The
same map is exported by entry.mjs as SUPPORTED_PAGE_SCHEMA_VERSIONS.
Missing metadata cannot be ordered; comparing versions does not migrate
older documents or guarantee that every node can be rendered.

## Page migrations

Older pages reach the current version of their schema family through the
plugin's own migrations, before they are validated and rendered:

\`\`\`js
import { migratePageDocument, PAGE_MIGRATIONS_INPUT_CONTRACT } from "./entry.mjs";

const result = await migratePageDocument({
  contract: PAGE_MIGRATIONS_INPUT_CONTRACT,
  order: page.order, schema: page.schema, schemaVersion: page.schemaVersion,
  document: pageDocumentJson,
});
// result.ok === true: render result.document — it is at result.toVersion.
// result.ok === false: result.reason is "unsupported-version",
// "unknown-family" or "migration-failed"; result.message says which.
\`\`\`

The call needs no dependency and no DOM, never modifies the input and
never executes document content. A page already at the current version is
returned untouched. Repairing a page the way the editor does on open, and
validating it against schema.json, remain the caller's steps.

## Reproducibility

MANIFEST.json pins the source revision, dependency versions with licenses,
and the SHA-256 of every shipped file. \`npm ci\` + the checksums reproduce
the exact dependency tree; the kit itself never ships node_modules.
`,
);

// 4. Kit lockfile derived from the repository's own package-lock.json —
// the transitive tree is a pure function of the source revision, not of
// the registry state at build time. The closure walks the two pinned
// dependencies through the lockfile's package graph (nested entries are
// kept when their parent is in the closure).
const rootLock = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8"));
function buildKitLockfile() {
  const lockPackages = rootLock.packages ?? {};
  const out = {
    name: "inscriptum-export-node",
    version: repoPackage.version,
    lockfileVersion: rootLock.lockfileVersion,
    requires: true,
    packages: {
      // npm ci validates the kit package.json against this root entry.
      "": {
        name: "inscriptum-export-node",
        version: repoPackage.version,
        dependencies: { ...kitDeps },
      },
    },
  };
  const include = (name, parentPrefix) => {
    const nestedKey = parentPrefix ? `${parentPrefix}/node_modules/${name}` : `node_modules/${name}`;
    const key = lockPackages[nestedKey] != null ? nestedKey : `node_modules/${name}`;
    if (out.packages[key] != null) return;
    const entry = lockPackages[key];
    if (entry == null) throw new Error(`Dependency "${name}" not found in the repository lockfile`);
    out.packages[key] = entry;
    for (const depName of Object.keys(entry.dependencies ?? {})) include(depName, key);
    for (const depName of Object.keys(entry.optionalDependencies ?? {})) include(depName, key);
    for (const depName of Object.keys(entry.peerDependencies ?? {})) {
      // npm 7+ installs peers; only include what the lockfile actually
      // resolved for this subtree.
      if (lockPackages[key.startsWith("node_modules/") && lockPackages[`${key}/node_modules/${depName}`] != null ? `${key}/node_modules/${depName}` : `node_modules/${depName}`] != null) {
        include(depName, key);
      }
    }
  };
  for (const name of Object.keys(kitDeps)) include(name, "");
  return out;
}
const lockfile = buildKitLockfile();
writeFileSync(join(kitDir, "package-lock.json"), `${JSON.stringify(lockfile, null, 2)}\n`);
const lockPackages = Object.keys(lockfile.packages ?? {}).filter((key) => key.startsWith("node_modules/"));
const lockVersions = {};
for (const key of lockPackages) {
  const pkg = lockfile.packages[key];
  if (pkg.version != null) lockVersions[key.replace("node_modules/", "")] = pkg.version;
}

// 5. MANIFEST.json last: versions, revision, schema identity, checksums of
// everything shipped. No timestamps — same sources produce the same manifest.
const manifest = {
  kit: "inscriptum-export-node",
  kitVersion: repoPackage.version,
  sourceRevision: run("git", ["rev-parse", "HEAD"], { capture: true }).stdout.trim(),
  inputContract: "inscriptum.node-renderer/input@1",
  outputContract: "inscriptum.node-renderer/output@1",
  nodeEngines: { range: NODE_ENGINES },
  dependencies: {
    jsdom: { version: kitDeps.jsdom, license: "MIT" },
    dompurify: { version: kitDeps.dompurify, license: "MPL-2.0 OR Apache-2.0" },
  },
  schema: { schema_id: schema.schema_id, schema_version: schema.schema_version, schema_hash: schema.schema_hash, plugin_version: schema.plugin_version, profiles: Object.keys(schema.profiles).sort(), source: schemaSource },
  supportedPageSchemaVersions,
  pageMigrations: {
    inputContract: PAGE_MIGRATIONS_INPUT_CONTRACT,
    outputContract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
  },
  lockfilePackages: lockVersions,
  checksums: {},
};
for (const name of readdirSync(kitDir)) {
  if (name === "MANIFEST.json" || name === "node_modules" || name === "package-lock.json") continue;
  manifest.checksums[name] = `sha256:${sha256(join(kitDir, name))}`;
}
manifest.checksums["package-lock.json"] = `sha256:${sha256(join(kitDir, "package-lock.json"))}`;
writeFileSync(join(kitDir, "MANIFEST.json"), `${JSON.stringify(manifest, null, 2)}\n`);

// 6. Pack deterministically: a minimal ustar writer pins every header
// field (mtime epoch, uid/gid 0, mode 0644, sorted entries) and the gzip
// stream carries no timestamp — the same revision produces a byte-identical
// tarball on any machine. The sidecar uses the standard checksum format
// shasum -a 256 -c accepts.
function ustarHeader(name, size, typeflag, mode) {
  const header = Buffer.alloc(512);
  header.write(name.slice(0, 100), 0, 100, "utf8");
  header.write(`${mode}\0`, 100, 8, "utf8");
  header.write("0000000\0", 108, 8, "utf8"); // uid
  header.write("0000000\0", 116, 8, "utf8"); // gid
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12, "utf8");
  header.write("00000000000\0", 136, 12, "utf8"); // mtime = epoch
  header.write("        ", 148, 8, "utf8"); // checksum placeholder (spaces)
  header.write(typeflag, 156, 1, "utf8");
  header.write("ustar\0", 257, 6, "utf8");
  header.write("00", 263, 2, "utf8");
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");
  return header;
}
function packTarGz(dir, outPath) {
  // Every entry carries the export-node-kit/ prefix so unpacking stays
  // inside one directory; the directory itself is traversable (0755).
  const names = readdirSync(dir).sort();
  const chunks = [ustarHeader("export-node-kit/", 0, "5", "0000755")];
  for (const name of names) {
    const data = readFileSync(join(dir, name));
    chunks.push(ustarHeader(`export-node-kit/${name}`, data.length, "0", "0000644"), data);
    const padding = (512 - (data.length % 512)) % 512;
    if (padding > 0) chunks.push(Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024)); // two zero blocks terminate the archive
  const gzipped = gzipSync(Buffer.concat(chunks), { mtime: 0 });
  writeFileSync(outPath, gzipped);
}
const tarball = join(repo, "dist", `inscriptum-export-node-kit-${repoPackage.version}.tar.gz`);
packTarGz(kitDir, tarball);
const tarballHash = sha256(tarball);
writeFileSync(`${tarball}.sha256`, `${tarballHash}  inscriptum-export-node-kit-${repoPackage.version}.tar.gz\n`);
// 7. End-to-end verification: the PACKED TARBALL is extracted into a temp
// directory outside this repository, dependencies installed strictly from
// the kit lockfile, then a real export runs from the extracted kit — what
// ships is what gets tested, not a pre-pack copy.
if (!skipVerify) {
  console.log("[kit] Verifying in a clean environment…");
  const tempRoot = mkdtempSync(join(tmpdir(), "inscriptum-kit-verify-"));
  const envDir = join(tempRoot, "kit");
  mkdirSync(envDir, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", envDir, "--strip-components", "1"]);
  // The shipped MANIFEST must describe exactly what arrived: recompute
  // every checksum from the extracted files.
  const extractedManifest = JSON.parse(readFileSync(join(envDir, "MANIFEST.json"), "utf8"));
  for (const [name, expected] of Object.entries(extractedManifest.checksums)) {
    const actual = `sha256:${sha256(join(envDir, name))}`;
    if (actual !== expected) {
      throw new Error(`Checksum mismatch in the packed tarball: ${name} (${actual} != ${expected})`);
    }
  }
  console.log(`[kit] Tarball checksums verified (${Object.keys(extractedManifest.checksums).length} files).`);

  // Page migrations come first, before a single dependency exists: they are
  // plain Node code, and the legacy pages must come out exactly as the
  // plugin's own migration leaves them (the pins come from the plugin source).
  const fixtureDir = join(repo, "tests", "fixtures", "legacy-pages");
  mkdirSync(join(envDir, "legacy-pages"));
  for (const name of readdirSync(fixtureDir)) {
    if (name.endsWith(".json")) copyFileSync(join(fixtureDir, name), join(envDir, "legacy-pages", name));
  }
  writeFileSync(
    join(envDir, "verify-migrations.mjs"),
    `import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migratePageDocument, PAGE_MIGRATIONS_INPUT_CONTRACT, PAGE_MIGRATIONS_OUTPUT_CONTRACT, KIT_MANIFEST } from "./entry.mjs";

const expect = (condition, message) => {
  if (!condition) {
    console.error("[kit-verify] FAIL:", message);
    process.exit(1);
  }
  console.log("[kit-verify] ok:", message);
};
const migrate = (page) =>
  migratePageDocument({
    contract: PAGE_MIGRATIONS_INPUT_CONTRACT,
    order: page.order,
    schema: page.schema,
    schemaVersion: page.schemaVersion,
    document: page.document,
  });

// Code generation from strings is disabled in this process (node flag), so
// a migration that evaluated anything from the document would throw here.
const payload = "globalThis.__inscriptumExecuted = true;";
const hostile = await migrate({
  order: 0,
  schema: "title",
  schemaVersion: 2,
  document: {
    type: "noteDoc",
    content: [
      { type: "noteTitle", content: [{ type: "text", text: "Cover" }] },
      { type: "noteSummary", content: [{ type: "text", text: payload }] },
      { type: "paragraph" },
    ],
  },
});
expect(hostile.ok === true && hostile.migrated === true, "legacy cover migrates");
expect(hostile.document.content[1].content[1].content[0].text === payload, "summary text is carried as data, verbatim");
expect(globalThis.__inscriptumExecuted === undefined, "no document text was executed");
expect(typeof globalThis.window === "undefined", "page migrations need no DOM");

const canonical = (value) =>
  Array.isArray(value)
    ? "[" + value.map(canonical).join(",") + "]"
    : value !== null && typeof value === "object"
      ? "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
      : JSON.stringify(value);
const pin = (document) => "sha256:" + createHash("sha256").update(canonical(document)).digest("hex");
const pins = JSON.parse(readFileSync("legacy-pages/expected.json", "utf8"));
for (const [name, expected] of Object.entries(pins)) {
  const page = JSON.parse(readFileSync("legacy-pages/" + name + ".json", "utf8"));
  const result = await migrate(page);
  expect(
    result.contract === PAGE_MIGRATIONS_OUTPUT_CONTRACT && result.ok === true &&
      result.family === expected.family && result.fromVersion === expected.fromVersion &&
      result.toVersion === expected.toVersion && result.migrated === expected.migrated,
    name + ": " + expected.family + " " + expected.fromVersion + " -> " + expected.toVersion +
      (expected.migrated ? " (migrated)" : " (kept)"),
  );
  expect(pin(result.document) === expected.document, name + ": document equals the plugin's migration");
  if (!expected.migrated) expect(result.document === page.document, name + ": current page returned untouched");
}

const supportedTitle = KIT_MANIFEST.supportedPageSchemaVersions.title;
const newer = await migrate({ order: 0, schema: "title", schemaVersion: supportedTitle + 1, document: hostile.document });
expect(newer.ok === false && newer.reason === "unsupported-version" && newer.supportedVersion === supportedTitle, "a newer page version is refused");
const unknown = await migrate({ order: 1, schema: "mindmap", schemaVersion: 1, document: hostile.document });
expect(unknown.ok === false && unknown.reason === "unknown-family", "an unknown page family is refused");
console.log("[kit-verify] MIGRATIONS PASS");
`,
  );
  run("node", ["--disallow-code-generation-from-strings", "verify-migrations.mjs"], { cwd: envDir });

  run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: envDir });

  writeFileSync(
    join(envDir, "verify.mjs"),
    `import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderNodeExport, NODE_RENDERER_INPUT_CONTRACT, SUPPORTED_PAGE_SCHEMA_VERSIONS, KIT_MANIFEST, migratePageDocument, PAGE_MIGRATIONS_INPUT_CONTRACT } from "./entry.mjs";

// Legacy .um page shape (title page with a noteSummary, the pre-property
// era) plus a modern one — both must render from the same kit.
const legacyPage = {
  type: "noteDoc",
  content: [
    { type: "noteTitle", content: [{ type: "text", text: "Legacy title" }] },
    { type: "noteSummary", attrs: { "data-label": "Summary" }, content: [{ type: "text", text: "Legacy summary" }] },
    { type: "paragraph", content: [{ type: "text", text: "Legacy body" }] },
    {
      type: "table",
      attrs: { data: { rowsCount: 1, colsCount: 2 } },
      content: [
        { type: "tableRow", content: [
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
        ] },
      ],
    },
    { type: "image", attrs: { data: { id: "media/pic.png", filename: "pic" } } },
  ],
};
const modernPage = {
  type: "noteDoc",
  content: [
    { type: "noteTitle", content: [{ type: "text", text: "Modern" }] },
    { type: "mermaid", attrs: { code: "graph TD; A-->B" } },
  ],
};

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const out = await renderNodeExport({
  contract: NODE_RENDERER_INPUT_CONTRACT,
  title: "Kit verify",
  created: "2026-11-30T00:00:00.000Z",
  modified: "2026-11-30T00:00:00.000Z",
  options: { showContents: true },
  pages: [
    { order: 0, title: "Legacy title", document: legacyPage },
    { order: 1, title: "Modern", document: modernPage },
  ],
  images: [{ id: "media/pic.png", data: png.toString("base64") }],
});

const expect = (condition, message) => {
  if (!condition) {
    console.error("[kit-verify] FAIL:", message);
    process.exit(1);
  }
  console.log("[kit-verify] ok:", message);
};

expect(JSON.stringify(SUPPORTED_PAGE_SCHEMA_VERSIONS) === JSON.stringify(${JSON.stringify(supportedPageSchemaVersions)}), "page schema versions match the build source");
expect(JSON.stringify(SUPPORTED_PAGE_SCHEMA_VERSIONS) === JSON.stringify(KIT_MANIFEST.supportedPageSchemaVersions), "entry exposes manifest page schema versions");
expect(out.contract === "inscriptum.node-renderer/output@1", "output contract");
expect(out.stats.pages === 2 && out.stats.skippedPages === 0, "both pages rendered");
expect(out.stats.removedAttachments === 0, "no attachments in the fixture");
expect(out.warnings.length === 0, "no warnings: " + JSON.stringify(out.warnings));
expect(out.html.includes("Legacy summary"), "legacy noteSummary renders");
expect(out.html.includes("toc-drawer"), "notepad navigation ships");
expect(out.html.includes('src="images/pic.png"'), "image referenced");
expect(out.html.includes('class="mermaid-source"'), "mermaid source preserved");
expect(out.html.includes("cdn.jsdelivr.net/npm/mermaid@12.4.0"), "pinned CDN runner ships");
expect(out.html.includes("integrity="), "SRI on the CDN script");
expect(out.html.includes("function figureFrom"), "lightbox script ships");
expect(out.html.includes("<table"), "tables render");
const imageFile = out.files.find((file) => file.name === "images/pic.png");
expect(imageFile != null && Buffer.from(imageFile.data, "base64").equals(png), "image bytes round-trip");
expect(out.files.some((file) => file.name === "note.css"), "stylesheet ships");

// The legacy cover as the CLI handles it: migrated by the kit first, then
// rendered. The summary line became the description property and feeds the
// page's meta description.
const titleV2 = JSON.parse(readFileSync("legacy-pages/title-v2.json", "utf8"));
const cover = await migratePageDocument({
  contract: PAGE_MIGRATIONS_INPUT_CONTRACT,
  order: titleV2.order,
  schema: titleV2.schema,
  schemaVersion: titleV2.schemaVersion,
  document: titleV2.document,
});
expect(cover.ok === true && cover.toVersion === SUPPORTED_PAGE_SCHEMA_VERSIONS.title, "legacy cover migrated to the current title version");
const coverOut = await renderNodeExport({
  contract: NODE_RENDERER_INPUT_CONTRACT,
  title: "Inscriptum — Project Brief",
  created: "2026-11-30T00:00:00.000Z",
  modified: "2026-11-30T00:00:00.000Z",
  pages: [{ order: 0, title: "Inscriptum — Project Brief", document: cover.document }],
  images: [{ id: "images/editor-preview.png", data: png.toString("base64") }],
});
expect(coverOut.stats.pages === 1 && coverOut.warnings.length === 0, "migrated cover renders without warnings: " + JSON.stringify(coverOut.warnings));
expect(coverOut.html.includes('<meta name="description" content="A small local-first workspace for personal knowledge.">'), "migrated summary is the page's meta description");
expect(coverOut.html.includes('src="images/editor-preview.png"'), "image inside a table cell is referenced");

mkdirSync("verify-output/images", { recursive: true });
for (const file of out.files) {
  writeFileSync("verify-output/" + file.name, Buffer.from(file.data, "base64"));
}
writeFileSync("verify-output/html.json", JSON.stringify(out.html));
console.log("[kit-verify] PASS");
`,
  );
  run("node", ["verify.mjs"], { cwd: envDir });
  console.log(`[kit] End-to-end verification passed (extracted tarball at ${envDir}).`);
  rmSync(tempRoot, { recursive: true, force: true });
}
console.log("[kit] Ready:", kitDir);
console.log("[kit] Files:", readdirSync(kitDir).sort().join(", "));
console.log("[kit] Packed:", tarball);
console.log("[kit] Tarball SHA-256:", tarballHash, "(sha256sum -c ready)");
console.log("[kit] Source revision:", manifest.sourceRevision);
