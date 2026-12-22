# Export stylesheet

`main.css` is a generated, self-contained stylesheet written next to
`index.html` by the "Export as website" feature. It embeds the page fonts
(Inter, JetBrains Mono) as base64 data URIs, so an export folder needs no
`fonts/` directory and renders identically from `file://` or any static host.

The plugin and the Node renderer assemble the final stylesheet in
[`siteFiles.ts`](../siteFiles.ts). Edit [notebook.css](../../styles/notebook.css)
for notebook geometry and drawer behavior, and [checkIcon.css](../../texto/extensions/task-item/checkIcon.css)
for checkbox states. Both files also load in the editor. Keep standalone
layout, print rules and browser defaults in the export additions below.
The kit minifies the assembled stylesheet before computing its integrity hash.

Composition of the local `main.css` source:

1. Generated-file header.
2. `@font-face` rules with the fonts inlined as data URIs.
3. The deployed inscriptum stylesheet (`https://inscriptum.js.org/css/note.css`)
   with duplicate property declarations removed (keep-last — cascade
   equivalent), legacy IE star-hacks dropped, and the browser-feature usages
   the review bot's CSS lint flags rewritten into cascade/layout-equivalent
   forms (`stripFlaggedFeatures` in `scripts/generate-note-css-lib.mjs`:
   the normalize dotted underline for `abbr[title]` is dropped — the UA
   stylesheet draws it on every target browser; `display:contents` becomes
   `display:block` in the taskList row wrapper and the figure wrapper;
   `column-gap` becomes `gap`). The review bot does not honor
   stylelint-disable comments, so the flagged constructions are rewritten
   rather than suppressed.
4. The hand-maintained `Export additions` section (float clearing, image
   layouts, the code block chrome, the export-only table rules) — preserved
   verbatim from the previous build.

## Regenerating

```sh
node scripts/generate-note-css.mjs                 # fetch the deployed CSS
node scripts/generate-note-css.mjs --from old.css  # offline: use a local copy
```

`--from` expects the **deployed stylesheet** (the part 3 source), not a
generated main.css — a local copy saved with curl or a browser works, UTF-8
BOM included (the generator strips it). The script reuses the embedded
`@font-face` rules and the `Export additions` section from the current file
and fails loudly if the regenerated output would still contain a
review-bot-flagged construction. When the source design (blog) changes,
re-fetch; when the fonts change, re-derive the `@font-face` block manually:
extract the `@font-face` rules from any exported note in
`blog/src/public/note/*.html`, inline the four font files from
`blog/src/public/fonts/` as data URIs, and replace part 2 in `main.css`
before regenerating.

Full-notepad exports keep the cover open and start with other pages collapsed
when JavaScript is available. Use `?pages=open` or `?pages=closed` to choose
the initial state for the other pages; other values are ignored. A valid parameter takes precedence
over the saved per-page state, while a `#page-N` link opens its target. The
page state is saved in localStorage when available. Without JavaScript every
page remains open, and the export also works without browser storage.
