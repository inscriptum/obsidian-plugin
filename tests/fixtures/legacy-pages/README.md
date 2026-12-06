# Notepad pages by schema version

Pages as older plugin builds stored them, one file per page. Each file holds
the manifest fields the page migrations read (`order`, `schema`,
`schemaVersion`) and the stored `document`.

| File | Family and version | Stored by | Needs a migration |
| --- | --- | --- | --- |
| `title-v1.json` | title@1 | development builds before 0.10.0 | yes, to title@4 |
| `title-v2.json` | title@2 | 0.10.0 until 0.11.0 | yes, to title@4 |
| `plain-v1.json` | plain@1 | development builds before 0.10.0 | yes, to plain@3 |
| `plain-v2.json` | plain@2 | 0.10.0 until 0.13.0 | yes, to plain@3 |
| `title-v4.json` | title@4 | 0.13.0 and later | no — current |
| `plain-v3.json` | plain@3 | 0.13.0 and later | no — current |

A page keeps the version it was stored with until the plugin reopens and
resaves it, so a notebook can hold pages of several ages at once.

## Where the content comes from

The body is the public demo document
[`demo/Inscriptum — Project Brief.note`](../../../demo/Inscriptum%20—%20Project%20Brief.note),
written by an early plugin build and unchanged since 2026-08-23. The pages
here put that document into the header and version shapes of their time:

- **title@1 and title@2** — the cover of the summary era: the title, the
  summary line (`noteSummary`) holding the document's bold lead sentence,
  then the content blocks. The real summary-line pages of that era are
  private notebook content, so the header is reconstructed to the documented
  shape and the body is real.
- **plain@1 and plain@2** — a regular page: a level-1 heading as the first
  line, then the content blocks.
- The version 2 pages carry a table with an image inside a cell, the feature
  that raised both families to version 2 (0.10.0). The version 1 pages have
  none: a version 1 document cannot hold one.
- The version 1 and 2 pages carry no block ids, text alignment or comment
  anchors — those arrived with the next versions. The table keeps the
  `dataColor: []` quirk the demo document really has; the editor repairs it
  when it opens the page, which is not a migration.

## `expected.json`

What the plugin's own migration (`migrateNoteDoc` in
`src/storage/um/umSchemas.ts`) makes of each page: the outcome fields and
the SHA-256 of the document in canonical JSON (object keys sorted at every
level). `tests/export/page-migrations.test.ts` checks the pages against the
plugin and against these pins, and the packed-kit verification in
`scripts/build-export-node-kit.mjs` compares the kit's output with them.

The pins change only when the plugin's migrations do. After a deliberate
change, rewrite them and review the diff:

```bash
UPDATE_MIGRATION_PINS=1 npx vitest run tests/export/page-migrations.test.ts
```
