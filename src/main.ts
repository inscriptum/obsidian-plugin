import { moveSpellcheckOverride } from "./storage/spellcheck";
import "./styles/editor.css";
import {
  addIcon,
  App,
  Notice,
  normalizePath,
  Plugin,
  PluginSettingTab,
  setIcon,
  Setting,
  type SettingDefinitionItem,
  TFolder,
  WorkspaceLeaf,
} from "obsidian";
import { NoteView, NOTE_VIEW_TYPE } from "./NoteView";
import { NotepadView, NOTEPAD_VIEW_TYPE } from "./NotepadView";
import {
  installIconSprite,
  NEW_UM_ICON_NAME,
  NEW_UM_ICON_SVG,
  UM_ICON_NAME,
  UM_ICON_SVG,
  NOTE_ICON_NAME,
} from "./components/icons/iconSprite";
import {
  ensureEmptyTabActions,
  removeEmptyTabActions,
} from "./ui/emptyTabActions";
import { nextFreeNotepadName } from "./storage/fileNaming";
import { createEmptyNote, setWriteLogEnabled } from "./storage/noteStorage";
import {
  clearCommentAuthorProvider,
  setCommentAuthorProvider,
} from "./notepad/commentAuthor";
import { createUmFile } from "./storage/um/umVault";
import { UmNotepad } from "./storage/um/umNotepad";
import { writeSchemaArtifact } from "./storage/schemaArtifactFile";
import { NewNoteModal } from "./ui/NewNoteModal";
import {
  findCommandsCollidingWith,
  nameToKeyboardEvent,
  type CommandLike,
} from "./tools/isPressedCommand";
import type { JSONContent } from "./texto/core/@types";
import { exportNoteAsWebsite } from "./export/exportWebsite";
import { exportNotepadAsWebsite } from "./export/exportNotepadWebsite";
import { getProfileSchema } from "./texto/editorSchemas";
import { buildSchemaArtifact } from "./texto/schemaArtifact";
import {
  UM_SCHEMA_VERSION_PLAIN,
  UM_SCHEMA_VERSION_TITLE,
} from "./storage/um/umTypes";

interface InscriptumSettings {
  /** Append one JSONL line per note save to .inscriptum-log.jsonl
   *  (diagnostics for storage problems). Off by default. */
  writeLog: boolean;
  /** Vault folder for "Export as website" output, one subfolder per note. */
  exportFolder: string;
  /** Display name signed into new comments (v1 single-user). Empty → "You". */
  commentAuthor: string;
  /** EXPERIMENTAL: checking a task checks its sub-tasks; unchecking any
   *  task unchecks its parent chain. Off — every item toggles alone. */
  dependentSubtasks: boolean;
  spellcheck: boolean;
}

const DEFAULT_SETTINGS: InscriptumSettings = {
  writeLog: false,
  exportFolder: "export",
  commentAuthor: "You",
  dependentSubtasks: false,
  spellcheck: true,
};

/** Runtime shape of the command registry. Obsidian's public typings omit
 *  `App.commands`, but it exists at runtime: `app.commands.commands`
 *  maps command id → Command. */
type CommandRegistry = { commands: Record<string, CommandLike> };

export default class NotesPlugin extends Plugin {
  private fileExplorerObserver: MutationObserver | null = null;
  /** Set from onunload so pending debounces (empty-tab actions, file
   *  explorer button) cannot re-inject UI after the cleanup ran. */
  private unloadFlags: Array<() => void> = [];
  private patchedCommands: Array<{
    command: CommandLike;
    kind: "checkCallback" | "callback" | "editorCallback";
    original: unknown;
  }> = [];

  settings: InscriptumSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();
    // New comments are signed with the configured display name (read live —
    // a settings change applies to the next comment without a reload).
    setCommentAuthorProvider(() => this.settings.commentAuthor);
    this.register(clearCommentAuthorProvider);

    // Runtime schema artifact for the insum CLI (spec §4.7): regenerated
    // from the actual schema on every start, written atomically into the
    // plugin's install directory. Best-effort — a failure never blocks
    // the plugin from loading.
    void this.regenerateSchemaArtifact();

    installIconSprite();
    NoteView.readSpellcheck = NotepadView.readSpellcheck = () =>
      this.settings.spellcheck;
    NoteView.refreshSpellcheck = NotepadView.refreshSpellcheck = () =>
      this.refreshSpellcheck();
    this.register(() => {
      NoteView.readSpellcheck = NotepadView.readSpellcheck = null;
      NoteView.refreshSpellcheck = NotepadView.refreshSpellcheck = null;
    });
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFolder) {
          for (const child of this.app.vault.getFiles()) {
            if (child.path.startsWith(file.path + "/"))
              moveSpellcheckOverride(
                this.app,
                oldPath + child.path.slice(file.path.length),
                child.path,
              );
          }
        } else moveSpellcheckOverride(this.app, oldPath, file.path);
        this.refreshSpellcheck();
      }),
    );

    // The quick "New um" icon is owner-approved artwork (issues/.quick-new-um),
    // registered under a plugin-scoped public addIcon id.
    addIcon(NEW_UM_ICON_NAME, NEW_UM_ICON_SVG);
    addIcon(UM_ICON_NAME, UM_ICON_SVG);

    this.registerExtensions(["note"], NOTE_VIEW_TYPE);

    this.registerView(
      NOTE_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new NoteView(leaf),
    );

    this.registerExtensions(["um"], NOTEPAD_VIEW_TYPE);

    this.registerView(
      NOTEPAD_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new NotepadView(leaf),
    );

    // Obsidian's own command hotkeys (e.g. "Toggle bold" on Mod+b) match by
    // `event.key` and swallow Cmd/Ctrl+letter combos before they reach the
    // editor DOM — on macOS the key under Meta is always Latin, so this hits
    // every layout. Patch the colliding commands: while a NoteView is active
    // they route the combo into our editor, otherwise the original behavior
    // runs. See src/tools/isPressedCommand.ts for the full rationale.
    NoteView.onEditorCreated = (editor) => {
      this.patchCollidingCommands(editor.registeredShortcuts);
    };
    // The experimental dependent sub-tasks setting is read when an editor
    // opens (TaskItemOptions) — a live provider, so the current value is
    // picked up for every newly opened note.
    NoteView.readDependentSubtasks = () => this.settings.dependentSubtasks;
    this.register(() => {
      NoteView.onEditorCreated = null;
      NoteView.readDependentSubtasks = null;
      this.restorePatchedCommands();
    });

    // Notepad page editors participate in the same hotkey routing.
    NotepadView.onEditorCreated = (editor) => {
      this.patchCollidingCommands(editor.registeredShortcuts);
    };
    NotepadView.readDependentSubtasks = () => this.settings.dependentSubtasks;
    this.register(() => {
      NotepadView.onEditorCreated = null;
      NotepadView.readDependentSubtasks = null;
    });

    NoteView.onExportRequested = (view) => void this.exportNoteAsWebsite(view);
    this.register(() => {
      NoteView.onExportRequested = null;
    });

    NotepadView.onExportRequested = (view) =>
      void this.exportNotepadAsWebsite(view);
    NotepadView.onPageExportRequested = (view, pageId) =>
      void this.exportNotepadAsWebsite(view, pageId);
    this.register(() => {
      NotepadView.onExportRequested = null;
      NotepadView.onPageExportRequested = null;
    });

    // Quick "New um" first: the empty-tab order requirement (New um, then
    // New inscriptum) and the ribbon read top-to-bottom in registration order.
    this.addRibbonIcon(NEW_UM_ICON_NAME, "New um", () => {
      void this.createQuickNotepad();
    });

    this.addRibbonIcon(NOTE_ICON_NAME, "New inscriptum", () => {
      this.createNewNote();
    });

    this.addCommand({
      id: "create-new-note",
      name: "New note",
      callback: () => {
        this.createNewNote();
      },
    });

    this.addCommand({
      id: "new-um",
      name: "New um",
      callback: () => {
        void this.createQuickNotepad();
      },
    });

    this.addCommand({
      id: "create-new-notepad",
      name: "New notepad (.um)",
      callback: () => {
        this.createNewNotepad();
      },
    });

    this.addCommand({
      id: "find-in-note",
      name: "Find in current note",
      icon: "search",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(NoteView);
        if (!view) return false;
        if (!checking) view.openSearch();
        return true;
      },
    });

    this.addCommand({
      id: "export-note-as-website",
      name: "Export current note as website",
      icon: "globe",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(NoteView);
        if (!view) return false;
        if (!checking) void this.exportNoteAsWebsite(view);
        return true;
      },
    });

    this.addCommand({
      id: "export-notepad-as-website",
      name: "Export current notepad as website",
      icon: "globe",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(NotepadView);
        if (!view) return false;
        if (!checking) void this.exportNotepadAsWebsite(view);
        return true;
      },
    });

    this.addCommand({
      id: "notepad-add-comment",
      name: "Add comment to selection",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(NotepadView);
        if (!view) return false;
        if (!checking) view.requestComment();
        return true;
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFolder)) return;

        menu.addItem((item) =>
          item
            .setTitle("New um")
            .setIcon(NEW_UM_ICON_NAME)
            .onClick(() => void this.createQuickNotepad(file.path)),
        );

        menu.addItem((item) =>
          item
            .setTitle("New inscriptum")
            .setIcon(NOTE_ICON_NAME)
            .onClick(() => this.createNewNote(file.path)),
        );
      }),
    );

    // Add "New um" / "New inscriptum" buttons next to the standard "New note"
    // button in the file explorer (visible on both desktop and mobile). The
    // ribbon icon is hidden inside the left sidebar on mobile, and the folder
    // context-menu item is only reachable by long-pressing a folder, so a
    // direct button is the discoverable entry point.
    this.app.workspace.onLayoutReady(() => {
      this.ensureFileExplorerButton();
      this.observeFileExplorer();
      this.ensureEmptyTabActions();
      this.observeEmptyTabs();
    });

    this.addSettingTab(new InscriptumSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    // loadData() is `any` by plugin API contract; the cast narrows the merge
    // type so only the known settings keys are visible to the compiler.
    const stored =
      (await this.loadData()) as Partial<InscriptumSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
    setWriteLogEnabled(this.settings.writeLog);
  }

  /** Regenerate schema.json from every actual editor profile. Deterministic
   *  content: the file changes when a profile, its family version, or the
   *  plugin version changes. */
  private async regenerateSchemaArtifact(): Promise<void> {
    try {
      const artifact = await buildSchemaArtifact({
        pluginVersion: this.manifest.version,
        profiles: {
          note: {
            family: null,
            schemaVersion: null,
            schema: getProfileSchema("note"),
          },
          title: {
            family: "title",
            schemaVersion: UM_SCHEMA_VERSION_TITLE,
            schema: getProfileSchema("title"),
          },
          plain: {
            family: "plain",
            schemaVersion: UM_SCHEMA_VERSION_PLAIN,
            schema: getProfileSchema("plain"),
          },
        },
      });
      await writeSchemaArtifact(
        this.app,
        { pluginId: this.manifest.id, pluginDir: this.manifest.dir },
        artifact,
      );
    } catch (err) {
      console.warn("[inscriptum] schema.json generation failed:", err);
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    setWriteLogEnabled(this.settings.writeLog);
  }

  /** Patch every command whose hotkey physically collides with an editor
   *  shortcut so NoteView can handle the combo (idempotent). */
  private patchCollidingCommands(shortcuts: Set<string>): void {
    if (this.patchedCommands.length) return;
    // "Mod-f" (find in note) and "Mod-k" (link layer) are handled by
    // NoteView.handleEditorShortcut but are not extension shortcuts.
    // Obsidian's public typings omit `App.commands`, but it exists at runtime.
    // NOTE: app.commands is the registry wrapper; the id → Command record is
    // app.commands.commands — do not drop the second `.commands`.
    const registry = (this.app as unknown as { commands: CommandRegistry })
      .commands.commands;
    const collisions = findCommandsCollidingWith(registry, [
      ...shortcuts,
      "Mod-f",
      "Mod-k",
    ]);
    for (const [id, ownedNames] of collisions) {
      const command = registry[id];
      if (!command) continue;

      if (typeof command.checkCallback === "function") {
        const original = command.checkCallback;
        command.checkCallback = (checking: boolean): boolean => {
          if (this.routeToNoteView(ownedNames, checking)) return true;
          return original.call(command, checking);
        };
        this.patchedCommands.push({ command, kind: "checkCallback", original });
      } else if (typeof command.callback === "function") {
        const original = command.callback;
        command.callback = (): void => {
          if (!this.routeToNoteView(ownedNames, false)) original.call(command);
        };
        this.patchedCommands.push({ command, kind: "callback", original });
      } else if (typeof command.editorCallback === "function") {
        const original = command.editorCallback;
        command.editorCallback = (editor: unknown, view: unknown): void => {
          if (!this.routeToNoteView(ownedNames, false))
            original.call(command, editor, view);
        };

        this.patchedCommands.push({
          command,
          kind: "editorCallback",
          original,
        });
      }
    }
  }

  /** Route a colliding command into the active NoteView editor. Returns true
   *  when the combo was consumed (or is claimable while checking). */
  private routeToNoteView(ownedNames: string[], checking: boolean): boolean {
    const view = this.app.workspace.getActiveViewOfType(NoteView);
    if (view?.hasEditor) {
      if (checking) return true;
      for (const name of ownedNames) {
        const event = nameToKeyboardEvent(name);
        if (event) view.handleEditorShortcut(event);
      }
      return true;
    }
    const notepad = this.app.workspace.getActiveViewOfType(NotepadView);
    if (notepad?.focusedEditor) {
      if (checking) return true;
      for (const name of ownedNames) {
        const event = nameToKeyboardEvent(name);
        if (event) notepad.handleEditorShortcut(event);
      }
      return true;
    }
    return false;
  }

  private restorePatchedCommands(): void {
    for (const { command, kind, original } of this.patchedCommands) {
      if (kind === "checkCallback")
        command.checkCallback = original as CommandLike["checkCallback"];
      else if (kind === "callback")
        command.callback = original as CommandLike["callback"];
      else if (kind === "editorCallback")
        command.editorCallback = original as CommandLike["editorCallback"];
    }
    this.patchedCommands = [];
  }

  /** Insert (once) the "New um" and "New inscriptum" buttons right after the
   *  file explorer's standard "New note" button, then normalize their order
   *  (native New note, New um, New inscriptum). Re-adds itself if Obsidian
   *  re-renders the bar. */
  private ensureFileExplorerButton(): void {
    document.querySelectorAll<HTMLElement>(".inscriptum-um-file-icon").forEach((icon) => {
      if (!icon.parentElement?.matches('.nav-file-title[data-path$=".um"]')) icon.remove();
    });
    document.querySelectorAll<HTMLElement>(
      '.workspace-leaf-content[data-type="file-explorer"] .nav-file-title[data-path$=".um"]',
    ).forEach((title) => {
      if (title.querySelector(":scope > .inscriptum-um-file-icon")) return;
      const icon = title.createSpan();
      icon.className = "inscriptum-um-file-icon";
      icon.setAttribute("aria-hidden", "true");
      setIcon(icon, UM_ICON_NAME);
      title.prepend(icon);
    });
    const container = document.querySelector<HTMLElement>(
      '.workspace-leaf-content[data-type="file-explorer"] .nav-buttons-container',
    );
    if (!container) return;

    if (!container.querySelector(".inscriptum-nav-new-um")) {
      const button = container.createDiv({
        cls: "clickable-icon nav-action-button inscriptum-nav-new-um",
        attr: { "aria-label": "New um", type: "button" },
      });
      setIcon(button, NEW_UM_ICON_NAME);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        void this.createQuickNotepad();
      });
    }

    if (!container.querySelector(".inscriptum-nav-new-note")) {
      const button = container.createDiv({
        cls: "clickable-icon nav-action-button inscriptum-nav-new-note",
        attr: { "aria-label": "New inscriptum", type: "button" },
      });
      setIcon(button, NOTE_ICON_NAME);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        this.createNewNote();
      });
    }

    const umBtn = container.querySelector<HTMLElement>(
      ".inscriptum-nav-new-um",
    );
    const noteBtn = container.querySelector<HTMLElement>(
      ".inscriptum-nav-new-note",
    );
    if (!umBtn || !noteBtn) return;
    // The native buttons keep their own order; ours sit directly after the
    // first native button (the "New note" action) — um, then inscriptum.
    const nativeNoteBtn = container.querySelector<HTMLElement>(
      ".nav-action-button:not(.inscriptum-nav-new-um):not(.inscriptum-nav-new-note)",
    );
    if (nativeNoteBtn?.nextSibling !== umBtn) {
      container.insertBefore(umBtn, nativeNoteBtn?.nextSibling ?? null);
    }
    if (umBtn.nextSibling !== noteBtn) {
      container.insertBefore(noteBtn, umBtn.nextSibling);
    }
  }

  /** Re-add the file explorer button whenever Obsidian rebuilds the nav bar. */
  private observeFileExplorer(): void {
    if (this.fileExplorerObserver) return;
    let scheduled = false;
    let unloaded = false;
    this.unloadFlags.push(() => {
      unloaded = true;
    });
    this.fileExplorerObserver = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        if (unloaded) return;
        this.ensureFileExplorerButton();
      }, 200);
    });
    this.fileExplorerObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-path"],
    });
  }

  /** Attach the quick-create actions to every empty-tab view. */
  private ensureEmptyTabActions(): void {
    ensureEmptyTabActions(document, [
      {
        cls: "inscriptum-empty-new-um",
        label: "New um",
        icon: NEW_UM_ICON_NAME,
        onClick: () => void this.createQuickNotepad(),
      },
      {
        cls: "inscriptum-empty-new-note",
        label: "New inscriptum",
        icon: NOTE_ICON_NAME,
        onClick: () => this.createNewNote(),
      },
    ]);
  }

  /** Empty tabs appear on new-tab and on closing the last file — both emit
   *  public workspace events. Re-debounced: layout-change can arrive in
   *  bursts while a workspace settles. */
  private observeEmptyTabs(): void {
    let scheduled = false;
    let unloaded = false;
    this.unloadFlags.push(() => {
      unloaded = true;
    });
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        if (scheduled) return;
        scheduled = true;
        window.setTimeout(() => {
          scheduled = false;
          if (unloaded) return;
          this.ensureEmptyTabActions();
        }, 150);
      }),
    );
    this.ensureEmptyTabActions();
  }

  onunload(): void {
    for (const flag of this.unloadFlags) flag();
    this.unloadFlags = [];
    this.fileExplorerObserver?.disconnect();
    this.fileExplorerObserver = null;
    document.querySelectorAll(".inscriptum-um-file-icon").forEach((icon) => icon.remove());
    document.querySelector(".inscriptum-nav-new-note")?.remove();
    document.querySelector(".inscriptum-nav-new-um")?.remove();
    removeEmptyTabActions(document);
    // Drop the in-memory log switch; the persisted setting and the
    // localStorage dev flag remain what they are.
    setWriteLogEnabled(false);
  }

  /** "Export as website": serialize the note into a self-contained static
   *  page (index.html + main.css + images) inside the vault. */
  refreshSpellcheck(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(NOTE_VIEW_TYPE))
      if (leaf.view instanceof NoteView) leaf.view.updateSpellcheck();
    for (const leaf of this.app.workspace.getLeavesOfType(NOTEPAD_VIEW_TYPE))
      if (leaf.view instanceof NotepadView) leaf.view.updateSpellcheck();
  }

  private async exportNoteAsWebsite(view: NoteView): Promise<void> {
    const file = view.file;
    if (!file) return;

    let doc: JSONContent | null = null;
    try {
      doc = await view.getDocForExport();
    } catch (err) {
      console.error("Failed to read note content for export:", err);
    }
    if (doc == null) {
      new Notice("Nothing to export: the note could not be read.");
      return;
    }

    try {
      const result = await exportNoteAsWebsite(
        this.app,
        file,
        doc,
        this.settings.exportFolder,
      );
      new Notice(`Exported to ${result.folder}`);
    } catch (err) {
      new Notice(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      console.error("Website export failed:", err);
    }
  }

  /** "Export as website" for a notepad: every page flows into one static
   *  page (index.html + main.css + images), meta from the title page. */
  private async exportNotepadAsWebsite(
    view: NotepadView,
    pageId?: string,
  ): Promise<void> {
    const file = view.file;
    if (!file) return;

    const notepad = view.getNotepadForExport();
    if (notepad == null) {
      new Notice("Nothing to export: the notepad could not be read.");
      return;
    }

    try {
      const result = await exportNotepadAsWebsite(
        this.app,
        file,
        notepad,
        this.settings.exportFolder,
        { pageId },
      );
      new Notice(`Exported to ${result.folder}`);
    } catch (err) {
      new Notice(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      console.error("Notepad website export failed:", err);
    }
  }

  private createNewNote(initialFolderPath?: string) {
    const activeFile = this.app.workspace.getActiveFile();
    const defaultFolder =
      initialFolderPath !== undefined
        ? (this.app.vault.getFolderByPath(initialFolderPath) ??
          this.app.vault.getRoot())
        : (activeFile?.parent ??
          this.app.fileManager.getNewFileParent("", "Untitled.note"));
    const defaultFolderPath = defaultFolder?.path ?? "";

    new NewNoteModal(
      this.app,
      this.app.vault.getAllFolders(true),
      defaultFolderPath,
      async (result) => {
        if (!result) return;

        const { name, folderPath, kind } = result;
        try {
          if (kind === "notepad") {
            await this.createNotepadFile(name, folderPath);
          } else {
            await this.createNoteFile(name, folderPath);
          }
        } catch (error) {
          new Notice(
            `Failed to create: ${error instanceof Error ? error.message : String(error)}`,
          );
          console.error("Failed to create note/notepad:", error);
        }
      },
    ).open();
  }

  /** "New notepad (.um)": the creation modal with Notepad preselected. */
  private createNewNotepad() {
    const activeFile = this.app.workspace.getActiveFile();
    const defaultFolder =
      activeFile?.parent ??
      this.app.fileManager.getNewFileParent("", "Untitled.um");

    new NewNoteModal(
      this.app,
      this.app.vault.getAllFolders(true),
      defaultFolder?.path ?? "",
      async (result) => {
        if (!result) return;
        try {
          if (result.kind === "notepad") {
            await this.createNotepadFile(result.name, result.folderPath);
          } else {
            await this.createNoteFile(result.name, result.folderPath);
          }
        } catch (error) {
          new Notice(
            `Failed to create: ${error instanceof Error ? error.message : String(error)}`,
          );
          console.error("Failed to create note/notepad:", error);
        }
      },
      { kind: "notepad", namePlaceholder: "Notepad name" },
    ).open();
  }

  /** Create a plain `.note` with the title filled from the name, then open it. */
  private async createNoteFile(
    name: string,
    folderPath: string,
  ): Promise<void> {
    const path = normalizePath(
      folderPath ? `${folderPath}/${name}.note` : `${name}.note`,
    );
    const file = await this.app.vault.create(
      path,
      JSON.stringify(createNoteWithTitle(name), null, 2),
    );
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /** "New um": create a valid notepad without any dialog and open it. The
   *  folder comes from Obsidian's own location settings (public
   *  FileManager.getNewFileParent with the active file as context); an
   *  explicit folderPath (folder context menu) wins over the settings. The
   *  file name is the first free "Notepad", "Notepad 1", … — an existing
   *  file is never overwritten. Rapid repeated invocations are serialized,
   *  so each press sees the previous file and picks the next free name. */
  private async createQuickNotepad(initialFolderPath?: string): Promise<void> {
    this.quickCreateQueue = this.quickCreateQueue
      .catch(() => {
        /* a failed earlier creation must not block the next one */
      })
      .then(() => this.createQuickNotepadInner(initialFolderPath));
    await this.quickCreateQueue;
  }

  private quickCreateQueue: Promise<void> = Promise.resolve();

  private async createQuickNotepadInner(
    initialFolderPath?: string,
  ): Promise<void> {
    try {
      const explicitFolder =
        initialFolderPath !== undefined
          ? (this.app.vault.getFolderByPath(initialFolderPath) ??
            this.app.vault.getRoot())
          : null;
      const activeFile = this.app.workspace.getActiveFile();
      // Public resolution honoring the "default location for new notes"
      // setting; empty sourcePath when no file is open.
      const settingsFolder = this.app.fileManager.getNewFileParent(
        activeFile?.path ?? "",
        "Notepad.um",
      );
      const folder = explicitFolder ?? settingsFolder;
      // getNewFileParent reports the vault root as "/" — keep "" as the
      // root marker so the path building below stays single-slash.
      const folderPath = folder?.path && folder.path !== "/" ? folder.path : "";
      const name = nextFreeNotepadName(
        (candidate) =>
          this.app.vault.getAbstractFileByPath(
            folderPath ? `${folderPath}/${candidate}.um` : `${candidate}.um`,
          ) != null,
      );
      await this.createNotepadFile(name, folderPath, { focusTitle: true });
    } catch (error) {
      new Notice(
        `Failed to create: ${error instanceof Error ? error.message : String(error)}`,
      );
      console.error("Quick notepad creation failed:", error);
    }
  }

  /** Create a `.um` container with one starter note whose manifest title
   *  matches the notepad name, then open it. */
  private async createNotepadFile(
    name: string,
    folderPath: string,
    options?: { focusTitle?: boolean },
  ): Promise<void> {
    const notepad = UmNotepad.empty();
    notepad.addNote(undefined, name);
    // The starter page lands expanded (persisted in the manifest).
    notepad.setExpanded(notepad.notes()[0]?.id, true);
    const path = normalizePath(
      folderPath ? `${folderPath}/${name}.um` : `${name}.um`,
    );
    const file = await createUmFile(this.app.vault, path, notepad);
    await this.app.workspace.getLeaf("tab").openFile(file);
    if (options?.focusTitle) {
      const view = this.app.workspace.getActiveViewOfType(NotepadView);
      if (view) await view.focusStartPage();
    }
  }
}

/**
 * Creates a new note document with a filled title (noteTitle),
 * so the file name and the title inside the note stay in sync.
 */
function createNoteWithTitle(name: string): JSONContent {
  const doc = createEmptyNote();
  const title = doc.content?.find((node) => node.type === "noteTitle");
  if (title) {
    title.content = [{ type: "text", text: name }];
  }
  return doc;
}

class InscriptumSettingTab extends PluginSettingTab {
  plugin: NotesPlugin;

  constructor(app: App, plugin: NotesPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** Declarative settings (Obsidian 1.13.0+): rows become searchable and
   *  render from these definitions. Kept in sync with `display()`, which
   *  older runtimes (minAppVersion 1.6.6) render instead — on 1.13.0+ the
   *  framework skips `display()` when this returns a non-empty array. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        control: {
          type: "text",
          key: "exportFolder",
          defaultValue: DEFAULT_SETTINGS.exportFolder,
        },
        name: "Export folder",
        desc: "Vault folder where the 'export as website' command writes its output. Each note becomes a self-contained subfolder (index.html, main.css, images) that can be hosted anywhere or opened directly from disk.",
      },
      {
        control: {
          type: "text",
          key: "commentAuthor",
          defaultValue: DEFAULT_SETTINGS.commentAuthor,
        },
        name: "Comment author",
        desc: "The name signed into new comments in notepads (.um). It is stored with each comment and shown in the comments panel. Keep the default or set your own display name.",
      },
      {
        control: {
          type: "toggle",
          key: "spellcheck",
          defaultValue: DEFAULT_SETTINGS.spellcheck,
        },
        name: "Spell check",
        desc: "Use the system spell checker in notes and notepads. Individual files can override this setting in their more options menu.",
      },
      {
        control: {
          type: "toggle",
          key: "dependentSubtasks",
          defaultValue: DEFAULT_SETTINGS.dependentSubtasks,
        },
        name: "Dependent sub-tasks (experimental)",
        desc: "EXPERIMENTAL — off by default. When on, checking a task also checks all of its sub-tasks, and unchecking any task (a sub-task or the parent) unchecks its parent chain. When off, every checkbox toggles on its own. Applies to notes opened after the change.",
      },
      {
        control: {
          type: "toggle",
          key: "writeLog",
          defaultValue: DEFAULT_SETTINGS.writeLog,
        },
        name: "Diagnostic log",
        desc: "When turned on, inscriptum keeps a technical journal of its note-saving activity in a hidden file named .inscriptum-log.jsonl in your vault. If a note is ever damaged or lost, this journal helps figure out what happened. Leave it off in everyday use and turn it on when troubleshooting a problem.",
      },
    ];
  }

  /** Read the current value for a control key (Obsidian 1.13.0+ calls this
   *  on every render of a `control`-type definition). The base class reads
   *  the app's own config storage; the plugin keeps its settings in
   *  `plugin.settings` (defaults merged with the stored data), so read them
   *  from there — otherwise the field would render empty and the next save
   *  would write the default over the user's value. */
  getControlValue(key: string): unknown {
    const settings = this.plugin.settings as unknown as Record<string, unknown>;
    return settings[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    // Same normalize-on-write semantics the imperative display() applies.
    if (key === "exportFolder") {
      if (typeof value === "string") {
        this.plugin.settings.exportFolder = normalizePath(
          value.trim() || DEFAULT_SETTINGS.exportFolder,
        );
      }
    } else if (key === "commentAuthor" && typeof value === "string") {
      this.plugin.settings.commentAuthor = value.trim();
    } else if (key === "writeLog" && typeof value === "boolean") {
      this.plugin.settings.writeLog = value;
    } else if (key === "spellcheck" && typeof value === "boolean") {
      this.plugin.settings.spellcheck = value;
      this.plugin.refreshSpellcheck();
    } else if (key === "dependentSubtasks" && typeof value === "boolean") {
      this.plugin.settings.dependentSubtasks = value;
    }
    await this.plugin.saveSettings();
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Export folder")
      .setDesc(
        "Vault folder where the 'export as website' command writes its output. Each note becomes a self-contained subfolder (index.html, main.css, images) that can be hosted anywhere or opened directly from disk.",
      )
      .addText((text) =>
        text
          .setValue(this.plugin.settings.exportFolder)
          .onChange(async (value) => {
            this.plugin.settings.exportFolder = normalizePath(
              value.trim() || DEFAULT_SETTINGS.exportFolder,
            );
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Comment author")
      .setDesc(
        "The name signed into new comments in notepads (.um). It is stored with each comment and shown in the comments panel. Keep the default or set your own display name.",
      )
      .addText((text) =>
        text
          .setValue(this.plugin.settings.commentAuthor)
          .onChange(async (value) => {
            this.plugin.settings.commentAuthor = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Spell check")
      .setDesc(
        "Use the system spell checker in notes and notepads. Individual files can override this setting in their more options menu.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.spellcheck)
          .onChange(async (value) => {
            this.plugin.settings.spellcheck = value;
            this.plugin.refreshSpellcheck();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Dependent sub-tasks (experimental)")
      .setDesc(
        "Experimental — off by default. When on, checking a task also checks all of its sub-tasks, and unchecking any task (a sub-task or the parent) unchecks its parent chain. When off, every checkbox toggles on its own. Applies to notes opened after the change.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.dependentSubtasks)
          .onChange(async (value) => {
            this.plugin.settings.dependentSubtasks = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Diagnostic log")
      .setDesc(
        "When turned on, inscriptum keeps a technical journal of its note-saving activity in a hidden file named .inscriptum-log.jsonl in your vault. If a note is ever damaged or lost, this journal helps figure out what happened. Leave it off in everyday use and turn it on when troubleshooting a problem.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.writeLog)
          .onChange(async (value) => {
            this.plugin.settings.writeLog = value;
            await this.plugin.saveSettings();
          }),
      );
  }
}
