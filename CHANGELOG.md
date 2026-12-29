# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.25.0] - 2026-12-29

### Added

- Add New notebook and New page to the Android create menu in both interface modes.

### Fixed

- Keep Android notes scrolling when swipes begin on table cells, while preserving horizontal scrolling of wide tables.

- Reading notebooks and folding pages or sections no longer changes the notebook file. Each device remembers its own view, including heading and task folds on mobile.

- Restore New notebook in the Files menu on Android with Obsidian's native interface.

## [0.24.0] - 2026-12-23

### Fixed

- Keep equation labels correctly sized in full-width and enlarged diagrams.

- Restore base-theme flowchart node colors and TeX labels in the editor and offline HTML exports.
- Enlarged diagrams keep their colors and readable labels in both light and dark themes.
- Clicking a diagram link to a missing file now shows the path so you can correct the link.

### Added

- Set a progress color and tint individual Kanban columns with the `bg` setting. [Color settings](docs/mermaid-links.md#kanban-colors).
- Kanban boards can show completed cards and a progress bar in the editor and exported pages. [Choose which columns count](docs/mermaid-links.md#kanban-progress).

### Changed

- Release checks for the Node.js export kit now run on Node.js 24 across Linux, Windows and macOS, reducing the number of jobs from nine to three.
- Mermaid diagrams load faster with Pele. Exported diagrams work offline without downloading a renderer.

## [0.23.0] - 2026-12-22

### Changed

- Website exports follow the reader’s system appearance and include a local copy of the active Obsidian theme. Readers can choose Auto, Light or Dark for each page. [Theme resources and limitations](src/export/README.md#local-appearance).

### Fixed

- Website exports share the editor’s folding animation, update the URL when opening a page and enlarge small images in the viewer. Improved flowchart sizing, task checkboxes, dark drawer styling and the moon icon.

- Notebook websites match the editor’s page width, property typography and folded rows. Pages animate when toggled unless reduced motion is enabled. The color scheme menu now shows an icon.

- Full notebook exports from the matching insum CLI now share the plugin’s page folding, navigation and local stylesheet.

### Added

- Open files in the current vault from Mermaid diagrams. [Link a Kanban ticket or diagram node](docs/mermaid-links.md) to an existing file.

---

## [0.22.1] - 2026-12-18

### Changed

- Use allowed description inside manifest

---

## [0.22.0] - 2026-12-17

### Changed

- See the highlighted passage while writing a multiline comment and in each discussion. Press Cmd+Enter or Ctrl+Enter to post or save changes. When comments are open, page navigation moves over the document if there isn’t room for both panels beside it.
- Explore a richer sample notebook and a new visual tour in the README.
- Find GitHub, feedback, and review links in Inscriptum settings; the README now explains notebooks and their format.
- Create notebooks with one action and organize their content into pages. Existing .note files remain supported.
- Notebooks now have a distinctive icon on tabs and when creating a notebook.

---

## [0.21.1] - 2026-12-15

### Fixed

- Select All inside a code block now selects its text for copying.

### Changed

- Website exports now name their local stylesheet `main.css`.

---

## [0.21.0] - 2026-12-11

### Fixed

- Table cells no longer receive a default column width when none is specified.

### Added

- Notepad page profiles are included in the schema used by the plugin and Node export kit.
- The Node export kit upgrades older notepad pages to the current format with the plugin's own migrations, so notebooks saved by earlier versions can be exported by insum.

---

## [0.20.0] - 2026-12-03

### Added

- Wikilinks can point to a specific notepad page and keep working when that page is renamed.
- The Node export kit reports which versions of each notepad page schema it supports.

### Fixed

- Wikilinks report unavailable files and offer a choice before opening hidden files externally.
- Task list text uses the available line width consistently across themes.

---

## [0.19.0] - 2026-11-30

### Added

- System spell checking can be controlled globally and overridden per note or notepad, with settings kept on the device.
- A Node renderer turns .um page data into the same standalone site HTML the plugin writes, without an Obsidian installation — the piece the insum CLI will run.
- The renderer ships as a reproducible kit: one command builds, verifies it in a clean environment and packs it with pinned dependency versions, checksums and a documented contract for CI.

### Fixed

- CI lint accepts the export runner's browser-script test harness.
- The Node export kit reports its actual supported Node versions and excludes machine-specific build metadata from its archive.
- Published user SVG styles are restricted to safe presentation values so external image sources cannot track readers.
- Notepads return to the last reading position after reopening, without focusing the last page during loading.
- Mermaid diagrams in website exports keep their colors instead of turning into black blocks, and clicking a diagram opens the fullscreen viewer just like images.
- On Android, the bottom toolbar and Obsidian's floating navigation remain stable at the end of a long note, including when scroll anchoring follows a changing toolbar reserve.
- Tapping a task checkbox no longer lets the keyboard closing drag the page to wherever your cursor was parked; the toggle happens right where you tapped.

### Changed

- Note, notepad and single-page website exports now use the shared HTML export core, including browser-rendered Mermaid diagrams.
- HTML exports load Mermaid from a pinned CDN and retain source text when scripts or the network are unavailable or rendering fails.
- Shared HTML export core for browser and Node hosts, with portable resource adapters and notebook page diagnostics.

---

## [0.18.0] - 2026-11-28

### Added

- Wikilink suggestions can find files in hidden folders and preserve explicitly entered hidden paths.
- Full notepad website exports now present collapsible pages, with controls to expand or collapse all and remember the reader's choices.

### Fixed

- Wikilink suggestions stay closed after leaving the editor and no longer scan Git internals. Printing a notepad website includes all pages without changing their saved fold state.
- Full notepad exports keep the cover open and match the editor’s folded rows, including page numbers, word counts and update dates; expand and collapse controls now live in the pages menu in both the editor and exports.
- Text copied from a table cell now pastes at the cursor or replaces the selected text without replacing the whole cell.
- Unchecked task checkboxes are easier to see in Obsidian's default light and dark themes.

---

## [0.17.0] - 2026-11-26

### Added

- A quick "New um" action — ribbon, explorer, folder menu, the empty-tab screen and a command with hotkey support create a notepad in one step, named Notepad, Notepad 1 and so on in the folder Obsidian uses for new notes.
- Export any notepad page as a standalone website from its page menu, with only that page’s content and images. The desktop page menu also holds Delete to keep the toolbar compact.

### Added

- Drag a picture or any other file from your desktop straight into a note or notepad page on the computer: pictures insert right where you dropped them, other files attach as chips without opening the file externally. Works for a single dropped file that can be placed in the text; multi-file drops and drops outside the text behave as before.

### Fixed

- Escape closes document search from the search field or editor and returns focus to the editor.
- Page website exports now handle Windows-reserved titles and keep private source paths out of ownership files, including when re-exporting older folders.
- Page website exports now use readable folder names from their titles, with suffixes only when names collide.
- The picture menu again sits right next to the selected picture in themes that add their own margins around images (like Notation 2).
- On phones the editor toolbar now clears Obsidian's floating bottom navigation by its real size, so it no longer hides under the navigation on Android devices with a system bar and no longer leaves a dead gap above it on iPhone.
- Search in notepads now jumps to the right spot in pages that have empty blocks — an empty paragraph or list before a match no longer pulls the highlight above or below it.
- Notepad website exports now include images linked from the vault as well as pictures packed inside the notepad.
- Repeated page exports keep their pictures when started together, and exporting a small page uses less memory in large notepads.

---

## [0.16.0] - 2026-11-19

### Changed

- Mobile editor menus now distinguish the open panel from active formatting.
- Highlight text in one tap and choose its color from the marker menu; your last choice is remembered on desktop and mobile. New highlights start yellow, the palette fits in one row, and on phones the marker sits beside Bold and Italic without hiding the keyboard.
- Comment anchors use a translucent theme accent so they stand apart from text highlights.
- On phones, Bold, Italic and Link now sit right in the editor menu bar — one tap instead of opening a panel first — and the button shows when a mixed selection is only partly formatted.
- Phone menu panels are about a third shorter with the same commands: table actions, borders and styles now fit above the lower half of the screen, so the document stays visible while you work.
- On phones, the editor now groups text, table and media actions in a context-aware bottom menu. Undo and redo are available in the note’s more-options menu.
- Custom colors now work on phones and tablets: tapping the color circle in any palette opens an in-panel grid of shades instead of the system dialog that used to vanish instantly, and hex codes keep working everywhere.
- Paragraphs, lists and quotes now fill the editor column all the way to its right edge — the leftover 60–68-character line caps are gone, so long text no longer leaves an empty gap beside itself in notes and notepad pages.

### Fixed

- Highlight shortcuts now remove an existing highlight regardless of its color; the color picker and mobile menu icons update correctly.
- On phones, the editor keeps the selection or caret visible while menus are open, and selecting a diagram no longer opens the keyboard.
- Phone menu panels now stay aligned and keep the keyboard hidden while applying formatting.
- Long selections keep their formatting menu, right-aligned text stays clear of page controls, and custom color palettes remain usable on touch screens and short windows.
- The selection menus now stay clear of the note toolbar: a selection in the first row opens the menu below itself instead of covering the toolbar, and panels that don't fit on screen scroll inside instead of spilling past the window edge.

---

## [0.15.0] - 2026-11-15

### Added

- Editing a note now guards it against concurrent writers: the insum CLI refuses to touch a file you have unsaved edits in, and your own saves give way to a CLI commit instead of clobbering it. If a note closes while another editor holds the file, your unsaved changes are parked in a recovery copy next to it instead of being lost.
- Search now finds matches hidden inside folded sections: jumping to such a match unfolds just that section, so the hit is on screen and highlighted. What the search unfolded stays unfolded — fold it back whenever you want.

### Changed

- Documents read calmer: headings step through a clearer scale (34/24/20/17) and keep their own text close, paragraphs, lists, quotes and dividers share one 12px rhythm, so block spacing no longer jumps around the page. A horizontal rule is one quiet pause instead of a wall of empty space.
- Selection menus and drag indicators now follow your Obsidian accent color instead of a fixed violet: change the accent in the theme settings and highlights, active states and drop markers all pick it up.
- The little arrow under the floating menus (text, media, table, cells) is gone — it claimed to point at your selection but always landed somewhere else, and the menus sit cleaner without it. Arrows that point to their own buttons in sub-panels are untouched.

### Fixed

- Android: resizing an image no longer opens the app's side panel — the drag on its resize handles is no longer mistaken for a shell swipe, and the width commits as before.
- Tabs for .um notepad files now show an icon — the same notebook-pen as regular notes. The app had been asking Obsidian for an icon name that doesn't exist, so the tab stayed blank.

---

## [0.14.1] - 2026-11-06

### Added

- Table cells copied with the toolbar now paste into Excel, Google Sheets, and other spreadsheets as proper cells (TSV format) — and spreadsheet data copied from those apps pastes into your tables cell by cell, on every platform.

### Fixed

- Android: resizing the edge columns of a table no longer opens the app's side panel — the resize drag is no longer mistaken for a shell swipe, and the new column width applies as before.
- Android: the table toolbar's Copy then Paste now puts the copied values into the target cells instead of raw table markup.

---

## [0.14.0] - 2026-11-05

### Added

- Text blocks can now be aligned left (the default), centered, or right — like in Word or Notion. Pick the alignment in the "Styles & color" layer of the text menu: it works on paragraphs, headings, list items, and text inside table cells, and it carries through saving and the exported website.

### Changed

- Task list checkboxes now follow your Obsidian theme: their colors come from the theme's accent and text tokens instead of hardcoded purples, so they stop looking foreign in third-party and light themes. Checking an item got a small animation too — the checkmark draws itself in and the box gives a slight spring (disabled when the system asks for reduced motion).

### Added

- A new experimental option, "Dependent sub-tasks" (off by default). Turned on, checking a task also checks all of its sub-tasks, and unchecking any sub-task unhooks its parent's checkmark — handy for checklists where a parent is done only when every step under it is. Off (the default), every checkbox stays independent.

### Fixed

- Cmd/Ctrl+X cuts the selected text again: the table feature had claimed the shortcut app-wide, which cancelled the native cut before it could run. Cutting selected table cells keeps its spreadsheet behavior (rows removed, or the rectangle cleared), now on both desktop and mobile.
- Changes made to a notepad file outside the app — a git sync, another agent, another editor — can no longer be silently overwritten by the app's own autosave. The app now notices the external change and asks which version to keep, and when it reloads quietly, your open pages and scroll position stay put.
- Checking a task no longer makes its nested sub-tasks look checked: their checkboxes kept their own state, but the strike-through and the checkmark leaked from the parent onto everything nested under it.
- Selecting text inside a code block no longer shows the text-formatting menu — the floating bar on desktop, the button row above the keyboard on mobile. None of its buttons could change a code block anyway; a selection that starts outside the block keeps the menu as before.
- A quick drag across table cells now ends with the cells selected: the text no longer highlights along the way, and the selection no longer resets when you release the mouse. On mobile, a touch that starts on a table border can no longer summon the text selection either.
- The hidden line ids inside code blocks stay put now: editing a code block no longer silently regenerates them on every keystroke. Your console no longer fills with "repaired block ids" notices while you type in a code block, and external tools can rely on a line's address.

---

## [0.13.0] - 2026-11-03

### Added

- Every block in a note and notebook now carries a small hidden id. It appears automatically and travels with the block as you edit, move or copy it — so a copy of a paragraph is always its own block, never a twin. Invisible in everyday writing, but it lets external tools (the upcoming `um` CLI) point at a specific block and change it without touching anything around it.
- On every start the plugin now writes a machine-readable snapshot of its document schema (`schema.json` next to the plugin) — the foundation for the upcoming `insum` command-line tools, which will read and check .um/.note files against the very same rules the editor enforces. Nothing changes visually; the file updates quietly and never blocks anything.
- Comments for notepads (.um): select text, hit «Comment», and discuss it in a side panel — threads with replies, resolve/unresolve and an Open/Resolved filter. Anchors survive edits and copy-paste; thread data lives inside the .um container, and the website export stays comment-free.
- Internal links like in Obsidian: type «[[» and pick a file from the suggestion popup to link notes and notebooks together. Once picked, the link settles into the note as plain words — no brackets left behind, and editing the words never breaks the link. Clicking a link opens the target right away; a small document icon marks internal links so they stand out from regular ones. A «|» sets the visible text; hovering a link shows a mini menu with Go, Edit and Delete (Delete keeps the words); links to deleted files gray out.
- Undo and Redo buttons in the mobile toolbar — on a phone you can finally take an edit back (or return it) with a tap; buttons dim when there is nothing to undo or redo. On desktop the keyboard shortcuts work as before.
- Table cells get Copy, Cut and Paste buttons in the table toolbar — the cell clipboard finally works on mobile too, where there is no Cmd+C. The buttons also accept a bare caret in a cell (that cell counts as the selection).
- Duplicate Row and Duplicate Column actions: an exact copy appears right next to the original, header row included.
- Select a table cell by holding the mouse button on it for a moment (desktop). The old selection circle is gone — dragging across cells selects them like in Notion.

### Fixed

- Pasting copied cells into another table replaces the selected cells' content instead of nesting a whole table inside a cell and breaking the layout. Pasting copied rows adds them as new rows aligned to the target table's columns, and Cut removes fully selected rows outright, Excel-style.
- The editor looks the same, but link underlines, the wiki-link hover dots and the finished-task strikethrough are now drawn without the CSS properties the Obsidian plugin review dislikes — future reviews stay clean.
- A bundled HTML-sanitizing library (DOMPurify) was updated past a security advisory. Nothing visible changes.

---

## [0.12.1] - 2026-10-22

### Changed

- Inscriptum is now a ~6 MB plugin (the diagram engine is bundled in). Obsidian Sync on the Standard plan does not transfer files that big, so install or update the plugin on each device yourself — the rest of your vault syncs as usual.

### Fixed

- On Obsidian 1.13 and newer the settings screen shows your saved values instead of empty fields.

---

## [0.12.0] - 2026-10-21

### Changed

- A quieter update than it looks: this round clears every community review warning — stricter typing, no deprecated calls — so future updates stay easy to ship.
- Settings are now findable in Obsidian's settings search (1.13+): look for "Export folder" or "Diagnostic log" — both show your saved values right away.

### Security

- Pasting is safer: a crafted snippet pasted into a note can no longer smuggle in active markup.
- Diagrams are rendered by a newer Mermaid engine, which also updates the maths renderer inside it.

---

## [0.11.0] - 2026-10-16

### Added

- Notepad covers get properties: under the title, add any fields you like — a description, tags, status, or any name you type (the editor suggests the common ones). A field holds a line of text or a list of chips — switch from its ⋮⋮ menu — and the old summary line becomes a "description" field on first open, feeding the published page's meta description.
- Pictures open in a viewer: click any picture to browse the note's pictures as a gallery, zoom with the wheel, buttons, double-click or pinch, and drag a zoomed picture around.
- Diagrams get the same viewer: click a Mermaid diagram to enlarge it; clicking the diagram itself keeps it open, clicking around closes it.
- Published sites get the same viewer for pictures and diagrams, without fighting the contents menu for keypresses.
- Mermaid diagrams: insert them from the toolbar, edit the source with live syntax checks, and they render as theme-aware images. They load only when scrolled into view, so large notes open fast.
- Notepads join "Export as website": a whole notepad publishes as one page with a ☰ contents menu and the cover as the site's meta.

### Changed

- Diagrams look like pictures now: no card or frame in the editor, exactly as on a published page.
- Attached files are linked, not copied: vault files are referenced in place, outside files (desktop) ask once whether to copy or link, and removing an attachment never deletes the file.

---

## [0.10.0] - 2026-10-06

### Added

- New document type: notepad (`.um`) — one file, many pages, edited one under another like a single document. Pages can be added, duplicated, deleted (with undo), renamed and reordered by drag & drop; each page can be collapsed, and the notepad remembers which. A "New notepad" command and a Note/Notepad selector in the "New inscriptum" dialog.
- The first page of a notepad is its cover — title and summary, fixed in place. Other pages need no titles: they are named by their first line.
- Notepad: the pages drawer (☰) jumps to any page, and `Cmd/Ctrl+F` searches the whole notepad, collapsed pages included.
- Notepad: images are packed into the `.um` file itself, so a notepad stays self-contained.
- Notepad: folded pages show when they were last updated — "date · word count", with the exact time on hover.
- Notepad on phones: pages run the full screen width, page actions live in a ⋯ menu (or a long-press on a row), the pages drawer slides over the screen, and rows reorder by long-press drag — `Esc` cancels, "Move…" in the menu is the tap-friendly fallback. Desktop is unchanged; tablets follow the phone rules.
- Tables: borders, MS Word style — pick a pen (line style, weight, color) and apply it to the whole table or to the sides of the selected cells. Borders are saved with the note and survive reopen, sync, paste and website export.
- Tables: images inside cells — insert or paste with the caret in a cell, and the picture lands in that cell; its width is then measured against the cell, not the editor.
- Tables: the table controls move into the note toolbar while the caret is inside a table, and selecting several cells opens the usual text-formatting menu for all of them.
- Tables: "Fill & color" is split by purpose — the table panel now holds the cell fill, and the multi-cell menu holds the text color.
- Pages created by a newer version of the plugin open with a notice instead of an editor and are preserved untouched on save.

### Fixed

- The block drag handle appears when hovering the empty area left of a block (not only over the block itself) and hides while the document changes, until the mouse moves again.
- Selecting several table cells no longer crashes the editor.
- Links wrapped in formatting (bold, color, code, …) now open on click — only plain-text links did.
- Notepad: unfolding a page no longer nudges its content down a few pixels, and the drag line now marks the exact spot the page will land in scrolled documents.
- Notepad: image layouts are scoped to their page — "full width" no longer spans the whole window, wrapped images no longer float into the next page, and edits made while a save is in flight are no longer lost.
- Saving a notepad can no longer damage its own contents, and media used by pages this version cannot read stays in the file.
- Opening an oversized `.um` file fails cleanly with a "too large" error instead of exhausting memory.
- Toggling the plugin off and on no longer breaks images and attachments.

---

## [0.9.0] - 2026-09-18

### Added

- "Export as website" command and note pane-menu item: a note becomes a self-contained static page (`index.html`, `note.css` with embedded fonts, `images/`) inside the vault, ready to host anywhere.
- Hide-keyboard button at the right end of the mobile toolbar.

### Fixed

- Every note now ends with an empty paragraph: when the last block is anything else (code block, image, table, heading, list, …) the editor keeps a paragraph below it, so the caret can always be placed at the end of the note. Previously a trailing code block or image left nowhere to put the caret (a stub cursor on desktop; on mobile the note could not be continued at all), and a click near a trailing image selected it, so the next keystroke replaced it.
- iOS: a dead strip between the toolbar and the keyboard — the safe-area inset kept padding the toolbar while the inset area was hidden behind the keyboard (`is-keyboard-open` now zeroes it).
- iOS: toolbar/selection-bar horizontal flings past their edge opened the file/info drawers and dismissed the keyboard (scroll chaining is contained; the toolbar host carries `data-ignore-swipe`, Obsidian's own opt-out from its drawer-swipe gesture).
- iOS: taps on the note periodically did nothing after drawer interactions — WKWebView stopped synthesizing mouse events, so ProseMirror never saw the tap; focus now also recovers on `pointerup` (always delivered), only for real taps, and the editor stays unfocused while a drawer is open (matching native Obsidian — no keyboard floating above it).
- Desktop: switching back to a note pane no longer resets the caret/selection when the file on disk is unchanged; external changes with unsaved local edits now route to the conflict dialog instead of silently reloading.

---

## [0.8.0] - 2026-09-17

### Added

- New code block controls.
- Link button in the note toolbar.

### Fixed

- Notes containing schema-invalid empty text nodes could not be opened at all.
- Mobile: the "Styles & color" menu was broken.

---

## [0.7.2] - 2026-09-16

### Changed

- Update toolbar buttons

### Fixed

- Drag handle beside floated images, both sides of it.
- Mobile: any edit kicked the user out of the note. The 0.7.0 atomic-write fallback replaced a save with remove+rename of the note file; the remove fired a vault "delete" for the OPEN note and Obsidian closed the view. The mobile fallback now overwrites the file in place — the note stays open — while the temp file written beforehand still guards against data loss on a crash mid-write.

---

## [0.7.1] - 2026-09-15

### Changed

- Block drag handle: hover resolution redesigned around line ownership — the hovered unit is the deepest block/list item whose line contains the pointer, so the drag handle appears no matter how far left of the content the pointer is (the whole gutter belongs to the block on that line). A whole-list handle is now always visible while the pointer is anywhere inside a list: it sits on the first item's line, one slot left of the first item's own handle, and drags the entire list with all its items (nested levels included — each list level gets its own handle).

### Fixed

- Prevent floating styles with some blocks.
- Fold chevron ↔ drag interplay (headings, foldable tasks): hovering no longer swaps the chevron for the dots handle — the chevron is force-revealed in the gutter instead; a quick click folds/unfolds as before, pressing and holding swaps the dots handle in, and moving from there drags the unit. Pointer jitter while holding no longer cancels the grab, and a held release without movement still toggles the fold (exactly once — no pointer capture on chevron presses). The chevron is now fully hidden while the dots handle is in its place — even with the pointer hovering it, where Chrome latches :hover to the pressed chevron — and the dots are centered on the chevron's glyph instead of its box edge.
- A list with a single item shows only that item's drag handle — no second whole-list handle for the same move (a single-item list IS its item).
- Block drag handle stayed visible and glued to a stale position after the document changed (typing, adding blocks): the handle is now hidden on any document change while the pointer is idle — it reappears when the mouse moves again and resolves the block under it. An active drag is unaffected.

---

## [0.7.0] - 2026-09-15

### Added

- Optional diagnostic log, off by default: enable it in the plugin settings ("Diagnostic log") or with `localStorage.setItem("inscriptum-write-log", "1")` in the Obsidian console — the plugin then appends one JSON line per event to the hidden file `.inscriptum-log.jsonl` at the vault root (entries carry a `kind` field; note writes are logged first: time, trigger, path, sizes, result, duration).
- Block drag & drop on desktop
- Image positioning and text wrap: a selected image's bubble menu now has layout controls.
- Image resizing: a selected image shows drag handles on its left and right edges. Dragging changes the width live and saves it as a percent of the content width (5–100%, min 80px), so proportions hold on mobile. Undoable as a single step. Handles are hidden for error placeholders, empty image nodes and full-width images.
- Click-to-zoom for images: clicking a selected image opens a fullscreen lightbox with the image at the largest size that fits the screen (file name shown below). Close with a click anywhere or `Esc`. Does nothing for images whose file is missing.

### Fixed

- Note files could be wiped to 0 bytes when a save raced with a plugin reload or app restart: writes used Obsidian's truncate-then-write, so a renderer that died mid-write left an empty file behind.
- Select all with fold sections
- Adding a new line inside folded sections
- Broken images after their attachment files were deleted behind the editor's back. Three fixes:
  - Attachment files are no longer deleted from the vault when an image node leaves the document implicitly (undo/redo, cut, external overwrite). The file is now removed only by the image's explicit delete button, and only when no other image node still references the same file. Previously, deleting an image block and pressing `Cmd/Ctrl+Z` restored the node but left it pointing at a trashed file.
  - A persisted image error state no longer sticks forever: when the attachment file is available again (renamed back, restored from trash/backup), the image is reloaded on the next render. When the file is missing, the error block now explains what happened (`File not found: <file name>`) instead of showing a silent gray box. Image load failures report the file name too.
  - Empty leftover image nodes (from an interrupted paste/upload in a previous session) are removed when the editor opens, instead of staying as unremovable "select a file" placeholders forever.

---

## [0.6.1] - 2026-09-08

### Added

- External change watching for open notes: when a `.note` file is modified outside the editor (e.g. by a git sync), the open document now updates automatically. If the editor has unsaved changes at that moment (conflict), a dialog asks which version wins: "Keep my changes" overwrites the file with the editor content, "Load from disk" reloads the document from disk and discards the unsaved edits. Closing the dialog without a choice changes nothing — local edits stay in the editor and the file stays untouched. The plugin's own autosave writes are never mistaken for external changes.

### Fixed

- Data-loss protection: a note file can no longer be silently wiped with an empty note body. Previously, if the file could not be read/parsed (e.g. a partially hydrated read right after opening the vault with restored tabs, or a truncated sync write), the editor silently fell back to an empty document which was then autosaved over the real content. Now: the note load is retried briefly, on failure an error state is shown instead of an editor (nothing is saved), and a last-resort write guard blocks saving an empty document over a file that still has content.

---

## [0.6.0] - 2026-09-07

### Added

- Nested task items (subtasks): pressing `Tab` inside a task item sinks it under the previous one, `Shift-Tab` lifts it back, and Enter continues the list at the same nesting level. Checking a parent item no longer strikes through its subtasks.
- Folding (collapsing) of subtasks, like native Obsidian outlines: a chevron to the left of a task item with nested content hides its subtasks; the item itself stays visible and editable. Fold state persists per note (like heading folds) and survives edits. Desktop only in this first iteration; on mobile subtasks can still be created and edited, without the fold chevron.
- Heading and task folding now survive aggressive edits correctly: deleting a collapsed section drops its fold instead of silently transferring it to the next section, and the caret is pushed out of a hidden region on *any* edit that lands it there (e.g. sinking a task under a collapsed parent with `Tab`), not only when folding from inside it.

---

## [0.5.0] - 2026-09-03

### Added

- Added folding (collapsing) of sections under headings, like native Obsidian notes: a chevron appears to the left of a heading that has content below it; clicking it hides everything up to the next heading of the same or higher level. The heading itself stays visible and editable, and the caret is moved out of the hidden region. Desktop only in this first iteration; mobile behavior is unchanged.
- Editor keyboard shortcuts are now layout-independent: `Cmd/Ctrl+B`, `I`, `U`, `E`, lists, headings and other formatting shortcuts work on any OS language and keyboard layout, including non-Latin ones.
- Added a trash (remove link) button next to the apply (check) button in the link menu, on both desktop and mobile. Removing a link is undoable with the standard undo.

### Fixed

- Fixed `Failed to reload note content: Cannot read properties of null (reading 'commands')` — a race where the view was unloaded (leaf switch/close) while the note file was being read; the editor is now re-checked after the read before applying external changes.
- Fixed formatting shortcuts (bold, italic, underline, etc.) not working inside notes: Obsidian's own command hotkeys consumed `Cmd/Ctrl` combos before they reached the editor, and ProseMirror bindings never matched layout-transformed keys.
- Fixed `Cmd/Ctrl+Shift+B` toggling bold instead of blockquote on non-Latin layouts.
- Fixed a possible freeze when pressing a shortcut that cannot be applied in the current context (e.g. bold inside a code block).
- Fixed the link menu action buttons (apply check, trash) being flattened into gray 44px squares on mobile by the generic mobile button overrides.

### Changed

- While a note is open, colliding Obsidian commands (Toggle bold/italics, Find in note, Insert link, Toggle preview) route their hotkeys into the note editor; outside notes they behave as before.
- Mobile (phones and tablets): the link menu no longer shows the "Enter apply · Esc cancel" keyboard hints — touch devices have no such keys. Desktop keeps the hints.

---

## [0.4.3] - 2026-08-31

### Fixed

- Fixed the selection frame around selected table cells.
- Fixed color swatches rendering as black squares on mobile.
- Fixed the active color swatch being repainted with the generic active-button fill.

### Changed

- The selection rectangle around table cells is now drawn in the accent color instead of the near-black table border, on both desktop and mobile.
- Mobile: the drag-selection circle in the corner of the selected cell is no longer shown; cell selection is done with a long-press anywhere in the cell.
- Mobile: the column-resize handle is now a wider, purely overlay grip that does not extend the table's scroll area, with a subtle square translucent guide line.
- Mobile: the "Fill & color" panel no longer floats above the toolbar as a popup. It now docks as a full-width row directly above the toolbar actions, like a native menu.

---

## [0.4.2] - 2026-08-28

### Added

- Added long-press cell selection on mobile: press and hold a table cell, then drag to select a rectangular range of cells. A subtle highlight shows the cells being picked while dragging, and a haptic tick confirms the gesture.

### Fixed

- Fixed mobile cell-selection gestures dying after the first move: a re-render during the gesture destroyed the touched element, and the WebView silently dropped the whole touch stream. The gesture now runs on pointer events captured to the editor root and no longer touches the document mid-gesture.
- Fixed the selection circle ignoring touches on its inner dot; the whole circle area (including its enlarged touch zone) now starts the cell-selection drag.
- Fixed column-resize and cell-selection gestures being interrupted by native scrolling: table cells own their touches, and swiping from a cell scrolls the note manually.
- Fixed the freshly built cell selection collapsing right after the finger lifts (the browser's synthetic mouse events no longer revert it to a caret).
- Fixed the first tap on a cell occasionally doing nothing after a cell-selection gesture.

### Changed

- Selection is now applied once, on finger lift; while dragging, the picked range is previewed with a lightweight overlay outside the editor DOM.

---

## [0.4.1] - 2026-08-27

### Fixed

- Fixed tables selection
- Fixed the tablet mobile layout: the editor no longer reserves the phone-only fixed header height (no big empty gap on top), and the top scroll-fade mask is no longer shown; both now apply to phones only. The in-note search bar also keeps its normal position on tablets.

---

## [0.4.0] - 2026-08-25

### Added

- Added in-note document search with highlighted matches and match navigation (previous/next).
- Added a **Find in note** action to the mobile More options (three-dot) menu.
- Added the `inscriptum:find-in-note` command, opened with `Cmd/Ctrl+F`, that opens the in-note search bar.
- Added a **New inscriptum** button next to the standard **New note** button in the file explorer (visible on both desktop and mobile), so notes can be created directly without opening the folder context menu or the hidden ribbon.

### Fixed

- Fixed the mobile new-note dialog stretching to full screen with empty space; it is now a compact card with the fields directly under the title.

---

## [0.3.0] - 2026-08-24

### Added

- Added a folder selector to the new Inscriptum note dialog.
- Added a **New inscriptum** action to folder context menus.

### Changed

- New notes default to the active file's folder, while still allowing another folder to be selected.
- Improved the new note dialog layout and clarified Inscriptum action labels.
- Improved TypeScript typings for commands, callbacks, dispatch, and conditional types.
- Replaced broad CSS selectors with explicit component classes where practical.
- Improved CSS compatibility with older Obsidian versions.

### Fixed

- New `.note` documents now follow the selected folder, including nested folders.
- Removed obsolete custom-element and browser-feature CSS warnings.

---

## [0.2.4] - 2026-08-23

### Fixed

- Improved code styles, fixed some warnings

---

## [0.2.3] - 2026-08-23

### Fixed

- Improved mobile keyboard detection on Android and iOS.
- Fixed mobile toolbar buttons losing the editor selection or focus.
- Fixed mobile note titles being hidden behind Obsidian's fixed view header.
- Fixed Obsidian's mobile navigation not hiding and showing while scrolling custom notes.
- Added a subtle top fade when scrolling content beneath the fixed mobile controls.
- Removed the duplicate file name from the mobile view header.

---

## [0.2.2] - 2026-08-21

### Fixed

- Fixed the mobile toolbar not appearing when the keyboard could not be detected (e.g. in desktop mobile emulation) by showing it on editor focus instead.

---

## [0.2.1] - 2026-08-21

### Changed

- On mobile, replaced the native bottom-menu integration with a dedicated bottom toolbar: on phones it appears only while the keyboard is open (the native menu shows otherwise), and on iPad it is always visible.

---

## [0.2.0] - 2026-08-21

### Added

- Added a dedicated bubble menu for images and attachments (file name, Replace, Delete) instead of the text-formatting menu.

### Changed

- On mobile, the editor toolbar and bubble menus are now integrated into Obsidian's native bottom menu, with a toggle between native controls and the editor toolbar.

### Fixed

- Fixed images not loading after restarting Obsidian (stale resource URL).
- Fixed attachments opening immediately on click instead of being selected first.

---

## [0.1.3] - 2026-08-18

### Changed

- Refactored toolbar and bubble/table menu icons to render from a single shared inline-SVG sprite (injected once at startup) instead of duplicated inline SVG per button.

### Fixed

- Fixed toolbar and bubble-menu icons not showing on iPad (iOS Safari collapsed inline `<svg>` inside flex buttons) by sizing the icons via CSS and rendering them through sprite `<use>` elements.
- Added `xlink:href` alongside `href` on every `<use>` for broader SVG compatibility.

---

## [0.1.2] - 2026-08-17

### Fixed

- Fixed plugin update and reload.

### Changed

- Improved stability and reliability.
- Updated dependencies.

---

## [0.1.1] - 2026-08-10

### Fixed

- Fixed a crash that could prevent the plugin from loading on mobile devices (Android and iOS).
- Improved compatibility with the latest Obsidian versions.
- Various under-the-hood reliability improvements.

---

## [0.1.0] - 2026-08-09

### Added

- Initial release: local-first WYSIWYG rich text editor for Obsidian.
