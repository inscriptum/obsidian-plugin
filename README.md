# <img src="assets/identity/D1-notebook.svg" width="48" height="48" align="absmiddle" alt=""> Inscriptum

**A comfortable editor for multi-page rich text documents.**

*Structure your thoughts. Make sense of complexity.*

[![Obsidian plugin](https://img.shields.io/badge/Obsidian-plugin-blueviolet?logo=obsidian&logoColor=white)](https://community.obsidian.md/plugins/inscriptum)
[![Latest release](https://img.shields.io/github/v/release/inscriptum/obsidian-plugin?logo=github)](https://github.com/inscriptum/obsidian-plugin/releases/latest)
[![License](https://img.shields.io/github/license/inscriptum/obsidian-plugin)](LICENSE)

![Inscriptum: one file, many pages, with a project notebook open in Obsidian](demo/cover.png)

## One file. Many pages. A clearer picture.

Complex ideas are easier to understand when you can see how their parts fit together.

Organize a technical report, research project, business plan, or personal journal into pages. Highlight what matters, visualize relationships, and explore details at your own pace.

Each notebook lives in a single `.um` file inside your vault.

**[Install Inscriptum](https://community.obsidian.md/plugins/inscriptum)** · **[Explore the sample notebook](#try-it-in-a-minute)** · **[Share feedback](https://github.com/inscriptum/obsidian-plugin/issues)**

## A notebook that grows with your ideas

**Read at your own pace.** Start with an overview, then open the page that interests you. Fold sections to focus on the essentials and search the whole notebook, even inside folded sections.

**Write naturally.** Format as you go with headings, checklists, tables, images, links, code blocks, and Mermaid diagrams. Select text for quick formatting or use the toolbar to add a block.

**Pick up where you left off.** The same notebook works on desktop and mobile. On your phone, the toolbar puts text, lists, tables, and media within reach.

![Desktop project plan with tasks, a table and a diagram alongside the notebook and text menu on mobile](demo/workspace.png)

**Keep your work local.** Your pages and embedded assets stay in your vault. No account or cloud service is required.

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

<details>
<summary>Install via BRAT</summary>

1. Install and enable [BRAT](https://obsidian.md/plugins?id=obsidian42-brat).
2. Run **BRAT → Add Beta Plugin**.
3. Enter `inscriptum/obsidian-plugin` and install Inscriptum.
4. Enable **Inscriptum** under **Settings → Community plugins**.

</details>

<details>
<summary>Install manually</summary>

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/inscriptum/obsidian-plugin/releases/latest).
2. Create `.obsidian/plugins/inscriptum/` inside your vault and copy all three files into it.
3. Reload Obsidian and enable **Inscriptum** under **Settings → Community plugins**.

</details>

<details>
<summary>Using Obsidian Sync with .um notebooks</summary>

On each device, open **Settings → Sync → Selective sync**, enable **Sync all other types**, and restart Obsidian. This allows Sync to include `.um` files.

Embedded images and attachments count toward the size of each notebook. [Obsidian Sync limits](https://help.obsidian.md/sync/settings) each file to **5 MB on Standard** or **200 MB on Plus**. A notebook over your plan’s limit won’t sync. Check that your latest edits have arrived before switching devices.

On Standard, install and update Inscriptum separately on each device. The plugin’s `main.js` alone is about 6 MB.

</details>

## FAQ

**Can I edit my existing Markdown files with Inscriptum?**

Inscriptum edits `.um` notebooks. Your existing `.md` files stay unchanged and open in Obsidian as usual.

**What’s inside a `.um` file?**

Each notebook is a ZIP archive containing page data in JSON and embedded assets such as images.

**Can I access my content without Inscriptum?**

Yes. Make a copy of the notebook, rename the copy from `.um` to `.zip`, and extract it to access the data. To read the formatted pages in a browser, export the notebook as a website while Inscriptum is installed.

**Does Inscriptum work on mobile?**

Yes. Install the plugin on your phone or tablet and open the same notebook there. If you use Obsidian Sync, enable **Sync all other types** on each device.

**How can I share a notebook with someone who doesn’t use Obsidian?**

Choose **Export as website** and send the entire exported folder as a ZIP. The recipient can extract it and open `index.html` in a browser.

## Support Inscriptum

Inscriptum is free and open source. If it helps you structure your thoughts and make sense of complexity, consider supporting the project.

- ⭐ **[Star on GitHub](https://github.com/inscriptum/obsidian-plugin)** — help others discover Inscriptum.
- 💜 **[Rate & review on ObsidianStats](https://www.obsidianstats.com/plugins/inscriptum)** — share your experience.
- 💬 **[Share feedback](https://github.com/inscriptum/obsidian-plugin/issues)** — help shape its future.

## Contributing

Development setup, tests and the release process are described in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT © 2026
