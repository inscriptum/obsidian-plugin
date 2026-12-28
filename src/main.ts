import { textForLocale } from "./ui/locale";
import { installMobileCreateMenu } from "./ui/mobileCreateMenu";
import { moveSpellcheckOverride } from "./storage/spellcheck";
import "./styles/editor.css";
import {
  addIcon,
  App,
  type ItemView,
  Notice,
  normalizePath,
  Platform,
  Plugin,
  PluginSettingTab,
  setIcon,
  Setting,
  type SettingDefinitionItem,
  TFolder,
  WorkspaceLeaf,
} from "obsidian";
import { NoteView, NOTE_VIEW_TYPE } from "./NoteView";
import { UmView, UM_VIEW_TYPE } from "./UmView";
import {
  installIconSprite,
  NEW_UM_ICON_NAME,
  NEW_UM_ICON_SVG,
  UM_ICON_NAME,
  UM_ICON_SVG,
} from "./components/icons/iconSprite";
import {
  ensureEmptyTabActions,
  removeEmptyTabActions,
} from "./ui/emptyTabActions";
import { nextFreeUmName } from "./storage/fileNaming";
import { setWriteLogEnabled } from "./storage/noteStorage";
import {
  clearCommentAuthorProvider,
  setCommentAuthorProvider,
} from "./um-editor/commentAuthor";
import { createUmFile } from "./storage/um/umVault";
import { UmDocument } from "./storage/um/umDocument";
import { writeSchemaArtifact } from "./storage/schemaArtifactFile";
import {
  findCommandsCollidingWith,
  nameToKeyboardEvent,
  type CommandLike,
} from "./tools/isPressedCommand";
import type { JSONContent } from "./texto/core/@types";
import { exportNoteAsWebsite } from "./export/exportWebsite";
import { exportUmAsWebsite } from "./export/exportUmWebsite";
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
  private nativeExplorerActions = new Map<ItemView, HTMLElement>();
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
    NoteView.readSpellcheck = UmView.readSpellcheck = () =>
      this.settings.spellcheck;
    NoteView.refreshSpellcheck = UmView.refreshSpellcheck = () =>
      this.refreshSpellcheck();
    this.register(() => {
      NoteView.readSpellcheck = UmView.readSpellcheck = null;
      NoteView.refreshSpellcheck = UmView.refreshSpellcheck = null;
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

    addIcon(NEW_UM_ICON_NAME, NEW_UM_ICON_SVG);
    addIcon(UM_ICON_NAME, UM_ICON_SVG);

    this.registerExtensions(["note"], NOTE_VIEW_TYPE);

    this.registerView(
      NOTE_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new NoteView(leaf),
    );

    this.registerExtensions(["um"], UM_VIEW_TYPE);

    this.registerView(
      UM_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new UmView(leaf),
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
    UmView.onEditorCreated = (editor) => {
      this.patchCollidingCommands(editor.registeredShortcuts);
    };
    UmView.readDependentSubtasks = () => this.settings.dependentSubtasks;
    this.register(() => {
      UmView.onEditorCreated = null;
      UmView.readDependentSubtasks = null;
    });

    NoteView.onExportRequested = (view) => void this.exportNoteAsWebsite(view);
    this.register(() => {
      NoteView.onExportRequested = null;
    });

    UmView.onExportRequested = (view) =>
      void this.exportUmAsWebsite(view);
    UmView.onPageExportRequested = (view, pageId) =>
      void this.exportUmAsWebsite(view, pageId);
    this.register(() => {
      UmView.onExportRequested = null;
      UmView.onPageExportRequested = null;
    });

    this.addRibbonIcon(NEW_UM_ICON_NAME, textForLocale("New notebook", "Новый блокнот"), () => {
      void this.createQuickUm();
    });

    this.addCommand({
      id: "new-um",
      name: textForLocale("New notebook", "Новый блокнот"),
      callback: () => { void this.createQuickUm(); },
    });

    this.addCommand({
      id: "notepad-new-page",
      name: textForLocale("Add page", "Добавить страницу"),
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(UmView);
        if (!view) return false;
        if (!checking) view.addNote();
        return true;
      },
    });

    if (Platform.isAndroidApp) {
      // These mobile menu APIs are internal; the adapter checks their shape so
      // unsupported Obsidian versions retain their original create menu.
      const mobile = this.app as unknown as {
        mobileNavbar?: Parameters<typeof installMobileCreateMenu>[0];
        nativeChrome?: Parameters<typeof installMobileCreateMenu>[1];
      };
      const menu = installMobileCreateMenu(mobile.mobileNavbar, mobile.nativeChrome, [
        {
          id: "inscriptum:new-notebook", title: textForLocale("New notebook", "Новый блокнот"),
          icon: NEW_UM_ICON_NAME, symbol: "menu_book", available: () => true,
          run: () => { void this.createQuickUm(); },
        },
        {
          id: "inscriptum:new-page", title: textForLocale("New page", "Новая страница"),
          icon: "file-plus", symbol: "note_add",
          available: () => !!this.app.workspace.getActiveViewOfType(UmView),
          run: () => this.app.workspace.getActiveViewOfType(UmView)?.addNote(),
        },
      ], textForLocale("New tab", "Новая вкладка"));
      this.registerEvent(this.app.workspace.on("active-leaf-change", menu.refresh));
      this.register(menu.dispose);
    }

    this.addCommand({
      id: "notepad-search",
      name: textForLocale("Search in document", "Поиск в документе"),
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(UmView);
        if (!view) return false;
        if (!checking) view.openUmSearch();
        return true;
      },
    });

    this.addCommand({
      id: "find-in-note",
      name: textForLocale("Search in document", "Поиск в документе"),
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
      name: textForLocale("Export document as website", "Экспортировать документ как сайт"),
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
      name: textForLocale("Export notebook", "Экспортировать блокнот"),
      icon: "globe",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(UmView);
        if (!view) return false;
        if (!checking) void this.exportUmAsWebsite(view);
        return true;
      },
    });

    this.addCommand({
      id: "notepad-add-comment",
      name: "Add comment to selection",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(UmView);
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
            .setTitle(textForLocale("New notebook", "Новый блокнот"))
            .setIcon(NEW_UM_ICON_NAME)
            .onClick(() => void this.createQuickUm(file.path)),
        );

      }),
    );

    this.app.workspace.onLayoutReady(() => {
      this.ensureFileExplorerButton();
      this.observeFileExplorer();
      this.ensureEmptyTabActions();
      this.observeEmptyTabs();
    });
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.ensureFileExplorerButton();
    }));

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
    const um = this.app.workspace.getActiveViewOfType(UmView);
    if (um?.focusedEditor) {
      if (checking) return true;
      for (const name of ownedNames) {
        const event = nameToKeyboardEvent(name);
        if (event) um.handleEditorShortcut(event);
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

  private ensureFileExplorerButton(): void {
    const ensureLegacyButton = (container: HTMLElement): void => {
      if (!container.querySelector(".inscriptum-nav-new-um")) {
        const button = container.createDiv({
          cls: "clickable-icon nav-action-button inscriptum-nav-new-um",
          attr: { "aria-label": textForLocale("New notebook", "Новый блокнот"), type: "button" },
        });
        setIcon(button, NEW_UM_ICON_NAME);
        button.addEventListener("click", (event) => {
          event.preventDefault();
          void this.createQuickUm();
        });
      }

      const umBtn = container.querySelector<HTMLElement>(
        ".inscriptum-nav-new-um",
      );
      if (!umBtn) return;
      const nativeNoteBtn = container.querySelector<HTMLElement>(
        ".nav-action-button:not(.inscriptum-nav-new-um):not(.inscriptum-nav-new-note)",
      );
      if (nativeNoteBtn?.nextSibling !== umBtn) {
        container.insertBefore(umBtn, nativeNoteBtn?.nextSibling ?? null);
      }
    };

    // Newer mobile explorers expose actions even when their toolbar lives in
    // a separate WebView. Older versions still need the legacy DOM button.
    if (Platform.isMobile || document.body.classList.contains("has-native-chrome")) {
      const views = this.app.workspace.getLeavesOfType("file-explorer")
        .map((leaf) => leaf.view as ItemView);
      for (const [view, button] of this.nativeExplorerActions) {
        if (!views.includes(view) || !button.isConnected || typeof view.addAction !== "function") {
          button.remove();
          this.nativeExplorerActions.delete(view);
        }
      }
      // Remove stale DOM buttons only where every explorer in that document
      // supports view actions; a legacy explorer may still need its button.
      const documents = new Set([document, ...views.map((view) => view.containerEl.ownerDocument)]);
      for (const doc of documents) {
        if (!views.some((view) => view.containerEl.ownerDocument === doc && typeof view.addAction !== "function")) {
          doc.querySelectorAll(".inscriptum-nav-new-um").forEach((button) => button.remove());
        }
      }
      for (const view of views) {
        if (typeof view.addAction !== "function") {
          const container = view.containerEl.querySelector<HTMLElement>(".nav-buttons-container");
          if (container) ensureLegacyButton(container);
          continue;
        }
        view.containerEl.querySelectorAll(".inscriptum-nav-new-um").forEach((button) => button.remove());
        let button = this.nativeExplorerActions.get(view);
        if (!button) {
          button = view.addAction(
            NEW_UM_ICON_NAME,
            textForLocale("New notebook", "Новый блокнот"),
            () => void this.createQuickUm(),
          );
          this.nativeExplorerActions.set(view, button);
        }
        const first = view.containerEl.querySelector<HTMLElement>(
          ".nav-buttons-container .nav-action-button",
        );
        if (button && first?.parentElement && first.previousElementSibling !== button) {
          first.parentElement.insertBefore(button, first);
        }
      }
      return;
    }

    for (const button of this.nativeExplorerActions.values()) button.remove();
    this.nativeExplorerActions.clear();
    const container = document.querySelector<HTMLElement>(
      '.workspace-leaf-content[data-type="file-explorer"] .nav-buttons-container',
    );
    if (container) ensureLegacyButton(container);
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
    });
  }

  /** Attach the quick-create actions to every empty-tab view. */
  private ensureEmptyTabActions(): void {
    ensureEmptyTabActions(document, [
      {
        cls: "inscriptum-empty-new-um",
        label: textForLocale("New notebook", "Новый блокнот"),
        icon: NEW_UM_ICON_NAME,
        onClick: () => void this.createQuickUm(),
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
    for (const button of this.nativeExplorerActions.values()) button.remove();
    this.nativeExplorerActions.clear();
    document.querySelectorAll(".inscriptum-um-file-icon").forEach((icon) => icon.remove());
    document.querySelector(".inscriptum-nav-new-note")?.remove();
    document.querySelector(".inscriptum-nav-new-um")?.remove();
    removeEmptyTabActions(document);
    // Drop the in-memory log switch; the persisted setting and the
    // localStorage dev flag remain what they are.
    setWriteLogEnabled(false);
  }

  /** "Export as website": serialize the document into a self-contained static
   *  page (index.html + main.css + images) inside the vault. */
  refreshSpellcheck(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(NOTE_VIEW_TYPE))
      if (leaf.view instanceof NoteView) leaf.view.updateSpellcheck();
    for (const leaf of this.app.workspace.getLeavesOfType(UM_VIEW_TYPE))
      if (leaf.view instanceof UmView) leaf.view.updateSpellcheck();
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
      new Notice("Nothing to export: the document could not be read.");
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
  private async exportUmAsWebsite(
    view: UmView,
    pageId?: string,
  ): Promise<void> {
    const file = view.file;
    if (!file) return;

    const um = view.getUmForExport();
    if (um == null) {
      new Notice(textForLocale("Nothing to export: the notebook could not be read.", "Нечего экспортировать: не удалось прочитать блокнот."));
      return;
    }

    try {
      const result = await exportUmAsWebsite(
        this.app,
        file,
        um,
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

  /** Create a notebook without a dialog and open it. The
   *  folder comes from Obsidian's own location settings (public
   *  FileManager.getNewFileParent with the active file as context); an
   *  explicit folderPath (folder context menu) wins over the settings. The
   *  file name is the first free "Untitled", "Untitled 1", … — an existing
   *  file is never overwritten. Rapid repeated invocations are serialized,
   *  so each press sees the previous file and picks the next free name. */
  private async createQuickUm(initialFolderPath?: string): Promise<void> {
    this.quickCreateQueue = this.quickCreateQueue
      .catch(() => {
        /* a failed earlier creation must not block the next one */
      })
      .then(() => this.createQuickUmInner(initialFolderPath));
    await this.quickCreateQueue;
  }

  private quickCreateQueue: Promise<void> = Promise.resolve();

  private async createQuickUmInner(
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
        "Untitled.um",
      );
      const folder = explicitFolder ?? settingsFolder;
      // getNewFileParent reports the vault root as "/" — keep "" as the
      // root marker so the path building below stays single-slash.
      const folderPath = folder?.path && folder.path !== "/" ? folder.path : "";
      const name = nextFreeUmName(
        (candidate) =>
          this.app.vault.getAbstractFileByPath(
            folderPath ? `${folderPath}/${candidate}.um` : `${candidate}.um`,
          ) != null,
      );
      await this.createUmFile(name, folderPath, { focusTitle: true });
    } catch (error) {
      new Notice(
        `Failed to create: ${error instanceof Error ? error.message : String(error)}`,
      );
      console.error("Quick notepad creation failed:", error);
    }
  }

  /** Create a `.um` container with one starter note whose manifest title
   *  matches the notebook name, then open it. */
  private async createUmFile(
    name: string,
    folderPath: string,
    options?: { focusTitle?: boolean },
  ): Promise<void> {
    const um = UmDocument.empty();
    um.addNote(undefined, name);
    // The starter page lands expanded (persisted in the manifest).
    um.setExpanded(um.notes()[0]?.id, true);
    const path = normalizePath(
      folderPath ? `${folderPath}/${name}.um` : `${name}.um`,
    );
    const file = await createUmFile(this.app.vault, path, um);
    await this.app.workspace.getLeaf("tab").openFile(file);
    if (options?.focusTitle) {
      const view = this.app.workspace.getActiveViewOfType(UmView);
      if (view) await view.focusStartPage();
    }
  }
}

function supportLinks(): DocumentFragment {
  const fragment = createFragment();
  for (const [index, [label, url]] of [
    ["Star on GitHub", "https://github.com/inscriptum/obsidian-plugin"],
    ["Feedback and issues", "https://github.com/inscriptum/obsidian-plugin/issues"],
    ["Rate & review", "https://www.obsidianstats.com/plugins/inscriptum"],
  ].entries()) {
    if (index) fragment.append(" · ");
    const link = createEl("a");
    link.href = url;
    link.textContent = label;
    link.className = "external-link";
    fragment.append(link);
  }
  return fragment;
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
      { name: "Support", desc: supportLinks() },
      {
        control: {
          type: "text",
          key: "exportFolder",
          defaultValue: DEFAULT_SETTINGS.exportFolder,
        },
        name: "Export folder",
        desc: "Vault folder where the 'export as website' command writes its output. Each document becomes a self-contained subfolder (index.html, main.css, images) that can be hosted anywhere or opened directly from disk.",
      },
      {
        control: {
          type: "text",
          key: "commentAuthor",
          defaultValue: DEFAULT_SETTINGS.commentAuthor,
        },
        name: "Comment author",
        desc: "The name signed into new comments in notebooks. It is stored with each comment and shown in the comments panel. Keep the default or set your own display name.",
      },
      {
        control: {
          type: "toggle",
          key: "spellcheck",
          defaultValue: DEFAULT_SETTINGS.spellcheck,
        },
        name: "Spell check",
        desc: "Use the system spell checker in documents and notebooks. Individual files can override this setting in their more options menu.",
      },
      {
        control: {
          type: "toggle",
          key: "dependentSubtasks",
          defaultValue: DEFAULT_SETTINGS.dependentSubtasks,
        },
        name: "Dependent sub-tasks (experimental)",
        desc: "EXPERIMENTAL — off by default. When on, checking a task also checks all of its sub-tasks, and unchecking any task (a sub-task or the parent) unchecks its parent chain. When off, every checkbox toggles on its own. Applies to documents opened after the change.",
      },
      {
        control: {
          type: "toggle",
          key: "writeLog",
          defaultValue: DEFAULT_SETTINGS.writeLog,
        },
        name: "Diagnostic log",
        desc: "When turned on, inscriptum keeps a technical journal of its document-saving activity in a hidden file named .inscriptum-log.jsonl in your vault. If a document is ever damaged or lost, this journal helps figure out what happened. Leave it off in everyday use and turn it on when troubleshooting a problem.",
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

    new Setting(containerEl).setName("Support").setDesc(supportLinks());

    new Setting(containerEl)
      .setName("Export folder")
      .setDesc(
        "Vault folder where the 'export as website' command writes its output. Each document becomes a self-contained subfolder (index.html, main.css, images) that can be hosted anywhere or opened directly from disk.",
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
        "The name signed into new comments in notebooks. It is stored with each comment and shown in the comments panel. Keep the default or set your own display name.",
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
        "Use the system spell checker in documents and notebooks. Individual files can override this setting in their more options menu.",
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
        "Experimental — off by default. When on, checking a task also checks all of its sub-tasks, and unchecking any task (a sub-task or the parent) unchecks its parent chain. When off, every checkbox toggles on its own. Applies to documents opened after the change.",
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
        "When turned on, inscriptum keeps a technical journal of its document-saving activity in a hidden file named .inscriptum-log.jsonl in your vault. If a document is ever damaged or lost, this journal helps figure out what happened. Leave it off in everyday use and turn it on when troubleshooting a problem.",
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
