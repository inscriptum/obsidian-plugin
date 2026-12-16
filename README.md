# <img src="assets/identity/D1-notebook.svg" width="48" height="48" align="absmiddle" alt=""> Inscriptum

**Multi-page documents for Obsidian.**

[![Obsidian plugin](https://img.shields.io/badge/Obsidian-plugin-blueviolet?logo=obsidian&logoColor=white)](https://community.obsidian.md/plugins/inscriptum)
[![Latest release](https://img.shields.io/github/v/release/inscriptum/obsidian-plugin?logo=github)](https://github.com/inscriptum/obsidian-plugin/releases/latest)
[![License](https://img.shields.io/github/license/inscriptum/obsidian-plugin)](LICENSE)

![Inscriptum: one file, many pages, with a project notebook open in Obsidian](demo/cover.png)

## One project. All its pages. One file.

Turn a collection of related notes into a notebook you can actually navigate. Keep the plan, meeting notes, decisions, and resources together; fold away what you don't need and search the whole project when you do.

**[Install Inscriptum](https://community.obsidian.md/plugins/inscriptum)** · **[Explore the sample notebook](#try-it-in-a-minute)** · **[Share feedback](https://github.com/inscriptum/obsidian-plugin/issues)**

## A notebook that grows with your ideas

**Write naturally.** Format as you go with headings, checklists, tables, images, links, code blocks, and Mermaid diagrams. Select text for quick formatting or use the toolbar to add a block.

**Keep the big picture.** Give each part of your project a page, navigate from the pages menu, and search across the whole notebook — even inside folded sections.

**Pick up where you left off.** The same notebook works on desktop and mobile. On your phone, the toolbar puts text, lists, tables, and media within reach.

![Desktop project plan with tasks, a table and a diagram alongside the notebook and text menu on mobile](demo/workspace.png)

**Keep your work local.** Notebooks live in your vault as `.um` files; there is no account or cloud service. An `.um` file is a ZIP container with its pages and embedded assets, not a Markdown file, and requires Inscriptum to edit. Your existing `.md` notes keep working in Obsidian as usual. Export a notebook as a self-contained website when you want to share it.

## Try it in a minute

1. [Install and enable Inscriptum](https://community.obsidian.md/plugins/inscriptum) in Obsidian.
2. [Download Project.um](demo/Project.um?raw=1) into the root of your vault and open it to explore a sample project. Its example page link assumes that location.
3. Start your own with **New notebook** in the file explorer or command palette. Add pages, write, and make it yours.

## More to explore

- **Cover properties** for descriptions, tags, status, and other fields.
- **Comments** with replies and resolved threads; internal links to other vault files and pages.
- **Tables** with cell colors, borders, images, and copy/paste with spreadsheets.
- **Headings and nested tasks** that fold, plus optional dependent subtasks.
- **Images and attachments**, Mermaid diagrams, syntax-highlighted code, and theme-aware formatting.
- **Safer editing** that detects external changes rather than silently overwriting them.

## Installation

### Via Community Plugins (recommended)

1. Open **Settings → Community plugins** in Obsidian.
2. Disable Restricted mode if it is on.
3. Click **Browse** and search for **Inscriptum**.
4. Install and enable it.

Alternatively, open the plugin page directly: [Inscriptum on Obsidian Plugins](https://community.obsidian.md/plugins/inscriptum).

### Via BRAT

If you want to try the latest development versions before they are released, install Inscriptum using [BRAT](https://obsidian.md/plugins?id=obsidian42-brat).

1. Install **BRAT** in Obsidian.

2. Open **BRAT → Add Beta Plugin**.

3. Add:

   `inscriptum/obsidian-plugin`

4. Install and enable **Inscriptum**.

### Manually

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/inscriptum/obsidian-plugin/releases).
2. Create the plugin directory:

   `.obsidian/plugins/inscriptum/`
3. Copy the downloaded files into it.
4. Reload Obsidian.
5. Enable **Inscriptum** under **Settings → Community plugins**.

### A note on Obsidian Sync

The plugin ships as a single `main.js` of about 6 MB (the Mermaid engine for
diagrams is bundled in). Obsidian Sync does not transfer files above 5 MB on
the Standard plan, so the plugin folder is **not synced** there: on your other
devices, install or update Inscriptum yourself (community list or a manual
copy). Everything else in the vault syncs as usual.

## Contributing

Development setup, tests and the release process are described in [CONTRIBUTING.md](CONTRIBUTING.md).

If Inscriptum is useful to you, consider [starring the project](https://github.com/inscriptum/obsidian-plugin) or leaving a [rating and review](https://www.obsidianstats.com/plugins/inscriptum). Questions and feedback are welcome in [Issues](https://github.com/inscriptum/obsidian-plugin/issues).

## License

MIT © 2026
