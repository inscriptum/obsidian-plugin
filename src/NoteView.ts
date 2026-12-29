import { SaveStatus } from "./storage/saveStatus";
import { addSpellcheckMenu, applySpellcheck, readSpellcheckOverride } from "./storage/spellcheck";
import {
  FileView,
  WorkspaceLeaf,
  TFile,
  Notice,
  Platform,
  Menu,
} from "obsidian";
import { CellSelection, isInTable } from "prosemirror-tables";
import { NodeSelection } from "prosemirror-state";
import { Editor, isTextSelection } from "./texto/core";
import {
  readNote,
  readNoteWithRaw,
  writeNote,
  parseNoteDoc,
  isEmptyNoteDoc,
  logWriteBlocked,
  logDiagEvent,
} from "./storage/noteStorage";
import { FileChangedModal } from "./ui/FileChangedModal";
import {
  detectNodeLockHost,
  EditorLease,
  isInsumSidecarPath,
  resolveUmLockGate,
  type LockGateDecision,
} from "./storage/umLock";
import { NOTE_ICON_NAME } from "./components/icons/iconSprite";
import { BUILD_TAG, TAG_VERSION } from "./tags";
import { getDesiredFileName } from "./storage/fileNaming";
import { deleteAttachmentFile } from "./storage/attachments";
import {
  attachSelectedFile,
  openAttachmentFile,
} from "./tools/attachment";
import { getExtensions, type ExtensionHooks } from "./texto/getExtensions";
import { openDiagramLink } from "./tools/diagramLink";
import { createWikiHooks } from "./tools/wikiHooks";
import {
  assignBlockIds,
  BLOCK_IDS_EXTERNAL_CONTENT,
  ensureUniqueBlockIds,
} from "./texto/extensions/block-ids";
import { notifyBlockIdsRepaired } from "./tools/blockIdFixNotice";
import {
  createFoldPersistence,
  type FoldPersistence,
} from "./storage/foldPersistence";
import {
  handleAddImg,
  imageOnSetViewProps,
  isImageIdReferenced,
  type ImageToolContext,
} from "./tools/image";
import { collectGalleryItems } from "./ui/imageLightbox";
import { createNavbarClearanceTracking } from "./tools/navbarClearance";
import { mobileNavMirrorAction } from "./tools/mobileNavMirror";
import type { JSONContent } from "./texto/core/@types";
import "./styles/bubble-menu.css";
import "./components/note/note.element";
import "./components/toolbar/toolbar.element";
import "./components/search/search.element";
import { NoteElement } from "./components/note/note.element";
import { ToolbarElement } from "./components/toolbar/toolbar.element";
import { MenuDockElement } from "./components/toolbar/menu-dock.element";
import { SearchElement } from "./components/search/search.element";
import { setupScrollShadows } from "./components/toolbar/scrollShadow";
import {
  bubbleMenuPlugin,
  type BubbleMenuView,
  type ShouldShowProps,
} from "./texto/extensions/bubble-menu";
import { BubbleMenuBarElement } from "./components/bubble-menu-bar/bubble-menu-bar.element";
import { selectionInWikiContext } from "./texto/extensions/wikilink";
import { selectionInCodeBlock } from "./texto/extensions/code-block-hljs";
import { TableBubbleMenuElement } from "./components/bubble-menu-bar/table-bubble-menu-bar.element";
import { TableCellsBubbleMenuElement } from "./components/bubble-menu-bar/table-cells-bubble-menu-bar.element";
import { MediaBubbleMenuElement } from "./components/bubble-menu-bar/media-bubble-menu-bar.element";
import { isMediaNodeSelection } from "./components/bubble-menu-bar/mediaMenuState";
import { getTableMenuState } from "./components/bubble-menu-bar/tableMenuState";
import {
  createPhysicalShortcutPlugin,
  isForwardedShortcut,
  markForwardedShortcut,
  matchPressedCommand,
  nameToKeyboardEvent,
} from "./tools/isPressedCommand";
import { setHighlightTheme } from "./theme/hljsTheme";
import { createDocumentSearchPlugin } from "./search/documentSearch";

export const NOTE_VIEW_TYPE = "note-view";

let saveTimer: number | null = null;
const AUTOSAVE_DELAY = 500;

/** Coalescing window for vault "modify" events: git sync and similar tools
 *  often touch a file several times in quick succession. */
const EXTERNAL_CHANGE_DEBOUNCE = 300;

function isLightTheme(): boolean {
  return document.body.classList.contains("theme-light");
}

setHighlightTheme(isLightTheme());

const themeObserver = new MutationObserver(() => {
  setHighlightTheme(isLightTheme());
});
themeObserver.observe(document.body, {
  attributes: true,
  attributeFilter: ["class"],
});

/** True while a forwarded `editor.commands.keyboardShortcut()` dispatch is in
 *  flight; see NoteView.handleEditorShortcut for the re-entrancy rationale. */
let dispatchingEditorShortcut = false;

export class NoteView extends FileView {
  private editor: Editor | null = null;

  /** Whether the editor is created. The host plugin routes hotkey combos
   *  only through views with a live editor (see main.ts routeToNoteView). */
  get hasEditor(): boolean {
    return this.editor != null;
  }

  /** Called whenever an editor is created; lets the plugin host sync the set
   *  of physically intercepted shortcut keys (see main.ts and
   *  src/tools/isPressedCommand.ts). */
  static onEditorCreated: ((editor: Editor) => void) | null = null;

  /** Installed by the plugin host (main.ts): reads the plugin setting for
   *  the experimental dependent sub-tasks mode at editor-creation time —
   *  the editor picks the value up when it opens, a settings change
   *  applies to newly opened notes (see TaskItemOptions). */
  static readDependentSubtasks: (() => boolean) | null = null;

  static readSpellcheck: (() => boolean) | null = null;
  static refreshSpellcheck: (() => void) | null = null;

  /** Called by the "Export as website" pane-menu item; the plugin host
   *  installs the actual export action (see main.ts). */
  static onExportRequested: ((view: NoteView) => void) | null = null;

  private _skipNextReload = true;

  // ── Mobile: our own bottom toolbar (native-styled) ──
  // Our toolbar is always a separate docked bar. On phones it is shown only
  // while the soft keyboard is open; on iPad it stays visible.
  private scrollShadowCleanup: (() => void) | null = null;
  private navbarClearance: ReturnType<
    typeof createNavbarClearanceTracking
  > | null = null;
  private mobileScrollCleanup: (() => void) | null = null;
  private mobileNavWasHidden: boolean | null = null;
  private lastEditorPointer: { x: number; y: number; t: number } | null = null;
  private keyboardListenerHandles: Array<{
    remove: () => Promise<void> | void;
  }> = [];
  private keyboardListenerGeneration = 0;
  private keyboardViewportCleanup: (() => void) | null = null;
  private leafContentWithNoteClass: HTMLElement | null = null;
  private searchEl: HTMLElement | null = null;
  /** Device-local fold persistence (headings + task items), created lazily
   *  with a live scope — see src/storage/foldPersistence.ts. */
  private foldStore: FoldPersistence | null = null;

  // ── External file change watching ──
  /** Whether the editor holds changes not yet written to disk. */
  private dirty = false;
  private readonly saveStatus = new SaveStatus();
  /** Raw file contents the editor currently reflects — either our own last
   *  write or the last externally loaded version. Used to tell our own
   *  autosave writes (which also fire vault "modify") apart from external
   *  modifications. */
  private syncedRaw: string | null = null;
  private externalChangeTimer: number | null = null;
  /** True while the conflict dialog is up; further external events wait. */
  private conflictModalOpen = false;
  /** Dirty lease of the lock protocol (issues/um-lock-lease) — created on
   *  the first unsaved change, released on a successful save and on close;
   *  lazy: the deps read this view's live state. */
  private leaseValue: EditorLease | null = null;
  private get lease(): EditorLease {
    if (this.leaseValue == null) {
      this.leaseValue = new EditorLease({
        vault: this.app.vault,
        filePath: () => this.file?.path ?? null,
        hasUnsavedChanges: () => this.dirty,
        host: detectNodeLockHost(),
        onDiag: (msg) => this.logDiag(msg),
      });
    }
    return this.leaseValue;
  }
  /** True while replacing the editor doc from disk, so the autosave path
   *  doesn't immediately write it back. */
  private applyingRemoteChange = false;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return NOTE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.file?.basename ?? "Document";
  }

  getIcon(): string {
    return NOTE_ICON_NAME;
  }

  canAcceptExtension(extension: string): boolean {
    return extension === "note";
  }

  /** Populate the view's "More options" (three-dot) menu. Keeps the default
      FileView items and adds a shortcut to the in-document search. Undo/redo
      moved here from the mobile toolbar row (owner decision in the
      mobile-editor-menu-dock design, IMPLEMENTATION.md:20): the menu is built
      at open time, so canUndo/canRedo are always fresh. */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (this.file) addSpellcheckMenu(menu, this.app, this.file.path, NoteView.readSpellcheck?.() ?? true, () => NoteView.refreshSpellcheck?.());
    const editor = this.editor;
    if (Platform.isPhone && editor && !editor.isDestroyed) {
      menu.addItem((item) =>
        item
          .setTitle("Undo")
          .setIcon("undo")
          .setDisabled(!editor.can().undo())
          .onClick(() => editor.chain().focus().undo().run()),
      );
      menu.addItem((item) =>
        item
          .setTitle("Redo")
          .setIcon("redo")
          .setDisabled(!editor.can().redo())
          .onClick(() => editor.chain().focus().redo().run()),
      );
    }
    menu.addItem((item) =>
      item
        .setTitle("Search in document")
        .setIcon("search")
        .onClick(() => this.openSearch()),
    );
    menu.addItem((item) =>
      item
        .setTitle("Export as website")
        .setIcon("globe")
        .onClick(() => NoteView.onExportRequested?.(this)),
    );
  }

  public updateSpellcheck(): void {
    if (this.editor?.view && this.file) applySpellcheck(this.editor, readSpellcheckOverride(this.app, this.file.path) ?? (NoteView.readSpellcheck?.() ?? true));
  }

  /** The document for export features: the live editor content when the
   *  editor exists (fresher than disk by up to the autosave delay), the
   *  parsed file otherwise. Null when there is nothing to export. */
  public async getDocForExport(): Promise<JSONContent | null> {
    if (this.editor && !this.editor.isDestroyed) {
      return this.editor.getJSON();
    }
    if (!this.file) return null;
    try {
      return await readNote(this.file, this.app.vault);
    } catch (err) {
      console.error("Failed to read note for export:", err);
      return null;
    }
  }

  /** Mobile layout is gated on Platform.isMobile ("UI is in mobile mode").
      It is true on real mobile and also when Obsidian runs in mobile emulation
      (`app.emulateMobile(true)`), so it reflects the actual UI mode. */
  private isMobileView(): boolean {
    return Platform.isMobile;
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("note-view-container");
    this.registerDomEvent(this.contentEl, "keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (Array.from(document.querySelectorAll<HTMLElement>(".modal-container"))
        .some((modal) => modal.getClientRects().length > 0)) return;
      if (this.contentEl.querySelector(".is-dragging")) return;
      if (this.app.workspace.getActiveViewOfType(NoteView) !== this) return;
      if (!this.searchEl?.querySelector(".inscriptum-search-bar.is-open")) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.closest(".ProseMirror")) return;
      event.preventDefault();
      event.stopPropagation();
      this.searchEl.dispatchEvent(new Event("close-search"));
    }, true);

    this.leafContentWithNoteClass = this.contentEl.closest<HTMLElement>(
      ".workspace-leaf-content",
    );
    this.leafContentWithNoteClass?.classList.add("has-inscriptum-note-view");

    this.registerDomEvent(
      window,
      "keydown",
      (event) => this.handleSearchShortcut(event),
      true,
    );

    if (this.isMobileView()) {
      this.setupKeyboardHandling();
      if (Platform.isPhone) {
        // Obsidian's floating navbar overlays the toolbar while raised; keep
        // the reserved clearance equal to its real box (navbarClearance.ts).
        // Phone-only: the navbar and the dock clearance consumer are phone UI.
        this.navbarClearance?.dispose();
        this.navbarClearance = createNavbarClearanceTracking(this.contentEl);
      }
      this.scrollShadowCleanup?.();
      this.scrollShadowCleanup = setupScrollShadows(this.contentEl);
    }

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", async (leaf) => {
        if (leaf?.view === this) {
          await this.reloadFromDisk();
        }
      }),
    );

    // Watch the document file for external modifications (git sync, another
    // editor, …). Registered once per view and filtered by this.file at
    // event time, so it survives renames handled by renameToTitleIfNeeded.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (isInsumSidecarPath(file.path)) return;
        if (file === this.file) this.onFileMaybeExternallyChanged();
      }),
    );
    // A rename with unsaved changes must move the dirty lease to the new
    // name right away (the CLI writes the renamed path — PR #26 review).
    this.registerEvent(
      this.app.vault.on("rename", (file) => {
        if (file === this.file) void this.lease.sync();
      }),
    );
  }

  /** Mirror Obsidian's mobile navigation behavior for our inner scroll area.
      Obsidian listens to the Markdown scroller; our FileView has a separate
      `.texto-editor` scroller, so the shell would otherwise never receive the
      hide/show navigation state. Layout-driven clamps (the toolbar reserve
      changing with the floating navbar while the scroller rests at its
      bottom) are ignored — reacting to them re-layouts the toolbar and
      re-clamps, the self-sustaining menu loop of mobile-bottom-menus-jump
      (see mobileNavMirror.ts). */
  private setupMobileScrollBehavior(scrollEl: HTMLElement): void {
    this.mobileScrollCleanup?.();
    const body = document.body;
    const wasHidden = body.classList.contains("is-hidden-nav");
    this.mobileNavWasHidden = wasHidden;
    let lastTop = scrollEl.scrollTop;
    let lastMaxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;

    const onScroll = () => {
      const top = scrollEl.scrollTop;
      this.contentEl.classList.toggle("is-scrolled", top > 2);

      const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
      const action = mobileNavMirrorAction(top, lastTop, maxScroll, lastMaxScroll);
      if (action === "show") {
        body.classList.remove("is-hidden-nav");
      } else if (action === "hide") {
        body.classList.add("is-hidden-nav");
      }
      lastTop = top;
      lastMaxScroll = maxScroll;
    };

    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    this.mobileScrollCleanup = () => {
      scrollEl.removeEventListener("scroll", onScroll);
      this.contentEl.classList.remove("is-scrolled");
      if (this.mobileNavWasHidden) body.classList.add("is-hidden-nav");
      else body.classList.remove("is-hidden-nav");
      this.mobileNavWasHidden = null;
    };
  }

  /** Track the soft keyboard and reserve its height so the toolbar sits
      immediately above it. Focus is deliberately not used here: dismissing
      the keyboard does not necessarily blur a contenteditable element. */
  private setupKeyboardHandling(): void {
    this.clearKeyboardListeners();
    const generation = this.keyboardListenerGeneration;
    const update = (height: number, reserveSpace: boolean) => {
      const open = height > 0;
      this.logDiag(
        `keyboard ${open ? height : 0}px reserve=${reserveSpace} (innerH=${window.innerHeight})`,
      );
      this.contentEl.classList.toggle("is-keyboard-open", open);
      // Capacitor/Obsidian already resizes the view above the keyboard. The
      // viewport fallback may overlay it, so only that path needs padding.
      this.contentEl.setCssProps({
        "--keyboard-offset": reserveSpace && open ? `${height}px` : "",
      });
    };

    // Obsidian Android/iOS exposes Capacitor's Keyboard plugin. Unlike
    // visualViewport, it also works when Android draws the keyboard as an
    // overlay (the emulator and Android 15+ commonly do this).
    type KeyboardPlugin = {
      addListener?: (
        event: string,
        listener: (info: { keyboardHeight?: number }) => void,
      ) => Promise<{ remove: () => Promise<void> | void }>;
    };
    const capacitor = (
      window as unknown as {
        Capacitor?: { Plugins?: { Keyboard?: KeyboardPlugin } };
      }
    ).Capacitor;
    const keyboard = capacitor?.Plugins?.Keyboard;
    this.logDiag(
      `keyboard path: ${keyboard?.addListener ? "capacitor" : "visualViewport fallback"}`,
    );

    if (keyboard?.addListener) {
      update(0, false);
      for (const event of [
        "keyboardWillShow",
        "keyboardDidShow",
        "keyboardWillHide",
        "keyboardDidHide",
      ]) {
        void keyboard
          .addListener(event, (info) => {
            const height = event.endsWith("Hide")
              ? 0
              : Number(info.keyboardHeight ?? 0);
            update(Number.isFinite(height) ? height : 0, false);
          })
          .then((handle) => {
            if (generation === this.keyboardListenerGeneration) {
              this.keyboardListenerHandles.push(handle);
            } else {
              void handle.remove();
            }
          });
      }
      return;
    }

    // Fallback for desktop mobile emulation and browsers without Capacitor.
    const updateFromViewport = () => {
      const { height } = this.keyboardState();
      update(height, true);
    };
    updateFromViewport();
    if (window.visualViewport) {
      const viewport = window.visualViewport;
      viewport.addEventListener("resize", updateFromViewport);
      viewport.addEventListener("scroll", updateFromViewport);
      this.keyboardViewportCleanup = () => {
        viewport.removeEventListener("resize", updateFromViewport);
        viewport.removeEventListener("scroll", updateFromViewport);
      };
    }
    this.registerDomEvent(window, "resize", updateFromViewport);
    this.registerEvent(this.app.workspace.on("resize", updateFromViewport));
  }

  private clearKeyboardListeners(): void {
    this.keyboardListenerGeneration += 1;
    this.keyboardViewportCleanup?.();
    this.keyboardViewportCleanup = null;
    for (const handle of this.keyboardListenerHandles) {
      void handle.remove();
    }
    this.keyboardListenerHandles = [];
  }

  private keyboardState(): { open: boolean; height: number } {
    const vv = window.visualViewport;
    if (!vv) return { open: false, height: 0 };
    const height = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    return { open: height > 120, height };
  }

  async onLoadFile(file: TFile): Promise<void> {
    this.saveStatus.reset();
    this.mobileScrollCleanup?.();
    this.mobileScrollCleanup = null;
    this.destroyEditor();
    this.destroySearchBar();
    this.contentEl.empty();

    const { doc: content, raw } = await this.readNoteWithRetries(file);
    if (content == null) {
      // The file exists but its content could not be parsed (e.g. a partially
      // hydrated read right after vault startup, or actual corruption).
      // Load NOTHING into the editor: an empty doc here would be persisted
      // by autosave on blur/close and wipe the real content — the exact bug
      // this guard exists for. Show an error state instead.
      this.renderUnreadableFileState(file);
      return;
    }
    this.syncedRaw = raw;
    const noteEl = new NoteElement();
    noteEl.addClass("texto-editor-host");
    const toolbarEl = new ToolbarElement();
    toolbarEl.props.saveStatus = this.saveStatus;
    toolbarEl.addClass("note-toolbar-host");
    // Obsidian's mobile drawer-swipe handler walks up from the touch target
    // and skips the gesture when an ancestor carries data-ignore-swipe (the
    // same opt-out its own sliders/graph controls use). Without this, a fling
    // past the scroller edge hands the gesture to the shell and opens the
    // file/info drawer — dismissing the keyboard and disturbing focus.
    toolbarEl.setAttribute("data-ignore-swipe", "true");
    const bubbleMenuBarEl = new BubbleMenuBarElement();
    bubbleMenuBarEl.addClass("bubble-menu-bar-host");
    const tableBubbleMenuEl = new TableBubbleMenuElement();
    tableBubbleMenuEl.addClass("table-bubble-menu-bar-host");
    const tableCellsBubbleMenuEl = new TableCellsBubbleMenuElement();
    tableCellsBubbleMenuEl.addClass("bubble-menu-bar-host");
    const mediaBubbleMenuEl = new MediaBubbleMenuElement();
    mediaBubbleMenuEl.addClass("bubble-menu-bar-host");
    // Mobile only: the context menu dock (replaces the selection bars in the
    // bottom toolbar — see the isMobile branch in initEditor below).
    const menuDockEl = new MenuDockElement();
    menuDockEl.addClass("menu-dock-host");

    // The custom element may not have rendered its container by the time the
    // view opens — retry on a timer instead of a single rAF check. A timer
    // (unlike rAF) also fires when the window is occluded, so opening a note
    // in a background window still creates the editor.
    window.setTimeout(() => {
      const isMobile = this.isMobileView();
      if (isMobile) {
        this.contentEl.addClass("is-mobile");
        if (Platform.isPhone) this.contentEl.addClass("is-phone");
      }
      // The custom element may not have rendered its container by the first
      // frame (reliably reproducible after an app reload with restored tabs);
      // retry on a timer instead of silently skipping editor creation. A
      // timer (not rAF) also keeps working when the window is occluded.
      let editorInitTries = 120;
      const initEditor = (): void => {
        const editorEl = noteEl.props.editorContainerEl?.value;

        if (editorEl == null) {
          if (editorInitTries-- > 0) window.setTimeout(initEditor, 50);
          else
            console.error(
              "Editor creation failed: editor container never rendered",
            );
          return;
        }
        {
          const editorRef: { current: Editor | null } = { current: null };
          const ctx: ImageToolContext = { app: this.app, noteFile: file };

          this.editor = new Editor({
            element: editorEl,
            // Legacy documents get their block ids in the JSON before the
            // editor parses them (spike verdict: the whole-document
            // transaction pattern is quadratic and unusable at scale).
            content: assignBlockIds(content),
            onError: (err) => {
              console.error("Editor creation failed:", err);
            },
            onUpdate: () => {
              if (this.applyingRemoteChange) return;
              this.dirty = true;
              this.scheduleSave();
            },
            onTransaction: () => {
              this.syncFoldState();
            },
            extensions: getExtensions(
              this.buildExtensionHooks(file, editorRef, ctx),
              {
                isMobileView: isMobile,
                dependentSubtasks:
                  NoteView.readDependentSubtasks?.() === true,
              },
            ),
            autofocus: "start",
          });

          // The constructor survives its own init failures (e.g. content the
          // schema rejects): it emits onError, destroys the half-built view
          // and returns a dead instance whose `view` is undefined — touching
          // anything on it (isDestroyed, registerPlugin) throws and used to
          // cascade through this view. Treat it as a failed init.
          if (this.editor.view == null) {
            this.editor = null;
            this.renderBrokenContentState(file);
            return;
          }

          this.updateSpellcheck();
          editorRef.current = this.editor;
          this.editor.registerPlugin(createDocumentSearchPlugin());
          // Layout-transformed Ctrl/Cmd+letter events (non-Latin keyboard
          // layouts) never match the PM keymap's `event.key` bindings; this
          // direct plugin resolves them by physical key code — see
          // src/tools/isPressedCommand.ts.
          this.editor.registerPlugin(
            createPhysicalShortcutPlugin({
              getCommands: () => this.editor?.registeredShortcuts ?? [],
              handleShortcut: (event) =>
                this.handleEditorShortcut(event) === false,
            }),
          );
          this.createSearchBar();
          NoteView.onEditorCreated?.(this.editor);

          // Restore heading folds saved for this document (desktop only; mirrors
          // Obsidian's own note-fold localStorage persistence).
          if (!isMobile) {
            this.restoreFoldState(this.editor);
          }

          if (isMobile) {
            this.setupMobileScrollBehavior(editorEl);
            // After Obsidian drawer interactions WKWebView stops synthesizing
            // mouse events (verified on-device: pointerdown/pointerup reach
            // ProseMirror, but mousedown/click never fire), so ProseMirror's
            // own tap-to-focus never runs and taps go nowhere. React on
            // pointerup — always delivered — instead of click. In a healthy
            // state PM has already focused itself on mousedown by the time
            // this runs, so this is a no-op outside the broken state.
            this.registerDomEvent(editorEl, "pointerdown", (event) => {
              const pe = event;
              this.lastEditorPointer = {
                x: pe.clientX,
                y: pe.clientY,
                t: Date.now(),
              };
            });
            this.registerDomEvent(editorEl, "pointerup", (event) => {
              const editor = this.editor;
              if (!editor || editor.isDestroyed) return;
              const start = this.lastEditorPointer;
              this.lastEditorPointer = null;
              const drawerOpen = [
                ...document.querySelectorAll(".workspace-drawer"),
              ].some((d) => getComputedStyle(d).display !== "none");
              if (drawerOpen) {
                // The swipe that opens an Obsidian drawer starts on the
                // editor; refocusing on its release would float the keyboard
                // above the drawer. Native Obsidian keeps the editor
                // unfocused while a drawer is open — mirror that.
                if (editor.view.hasFocus()) editor.commands.blur();
                return;
              }
              // Only an actual tap (not a scroll/swipe gesture) refocuses.
              const isTap =
                start != null &&
                Math.hypot(
                  (event).clientX - start.x,
                  (event).clientY - start.y,
                ) < 12 &&
                Date.now() - start.t < 600;
              const target = event.target;
              const onDiagram = Platform.isPhone && target instanceof Element && target.closest(".texto-extension-mermaid-host");
              if (isTap && !onDiagram && !editor.view.hasFocus()) {
                editor.view.focus();
              }
            });
          }

          this.editor.on("blur", () => {
            void this.flushSave("blur");
          });

          this._skipNextReload = true;

          // Build marker for on-device debugging: confirms which exact build
          // is loaded (the iOS app keeps stale plugin code until a full
          // restart — see scripts/ios-debug.mjs).
          console.debug(
            `[inscriptum] build: ${TAG_VERSION}${BUILD_TAG ? ` (tag: ${BUILD_TAG})` : ""}`,
          );

          noteEl.props.editor = this.editor;

          toolbarEl.props.editor = this.editor;
          bubbleMenuBarEl.props.editor = this.editor;
          tableBubbleMenuEl.props.editor = this.editor;
          tableCellsBubbleMenuEl.props.editor = this.editor;
          mediaBubbleMenuEl.props.editor = this.editor;
          mediaBubbleMenuEl.props.app = this.app;

          // Attach menus to the DOM AFTER setting props.editor: for the required prop,
          // connectedCallback starts the generator only when editor is already set.
          if (Platform.isPhone) {
            // Mobile: the menu dock (context group rows + panels) replaces the
            // docked selection bars and the toolbar row — design «Удобство
            // мобильного редактора» (menu-dock.element.tsx). No floating tippy
            // popup, no flat selection rows.
            menuDockEl.props.editor = this.editor;
            menuDockEl.props.app = this.app;
            toolbarEl.props.menuDock = menuDockEl;
          } else if (isMobile) {
            toolbarEl.props.selectionBar = bubbleMenuBarEl;
            toolbarEl.props.tableSelectionBar = tableBubbleMenuEl;
            toolbarEl.props.mediaSelectionBar = mediaBubbleMenuEl;
            this.editor.on("selectionUpdate", () => mediaBubbleMenuEl.next());
            this.editor.on("update", () => mediaBubbleMenuEl.next());
          } else {
            this.contentEl.appendChild(bubbleMenuBarEl);
            this.contentEl.appendChild(mediaBubbleMenuEl);
            // Table controls dock into the toolbar (like mobile); there is no
            // floating table bubble menu anymore.
            toolbarEl.props.tableBar = tableBubbleMenuEl;
            // The cells-format bubble element lives inside its tippy popup
            // once the plugin below is registered (it is detached from
            // contentEl on first show), so park it in the DOM until then.
            this.contentEl.appendChild(tableCellsBubbleMenuEl);

            // ── Text bubble menu ──
            // Show for non-empty text selection OUTSIDE tables.
            // Inside a table — the separate table menu handles it.
            if (!isMobile)
              this.editor.registerPlugin(
                bubbleMenuPlugin({
                  pluginKey: "bubbleMenu",
                  editor: this.editor,
                  element: bubbleMenuBarEl,
                  shouldShow: function (
                    this: BubbleMenuView,
                    { editor, state, from, to }: ShouldShowProps,
                  ) {
                    const selection = state.selection;
                    const empty = selection.empty;
                    const inTable = isInTable(state);

                    const parentElement = this.tippy?.popper ?? this.element;
                    const isChildOfMenu = parentElement.contains(
                      document.activeElement,
                    );
                    const hasEditorFocus =
                      editor.view.hasFocus() || isChildOfMenu;

                    if (
                      !hasEditorFocus ||
                      !editor.isEditable ||
                      this.isMousePressed
                    ) {
                      return false;
                    }

                    // Media nodes have their own menu — hide the text menu for them.
                    if (isMediaNodeSelection(state)) {
                      return false;
                    }

                    // Wiki-link territory (active «[[» suggest session or a
                    // committed link's label) carries no formatting controls
                    // — owner claim, wikilinks round 7.
                    if (selectionInWikiContext(state)) {
                      return false;
                    }

                    // Code blocks accept no marks (schema `marks: ""`) —
                    // formatting buttons can't do anything inside one.
                    if (selectionInCodeBlock(state)) {
                      return false;
                    }

                    // Text menu is shown for selected text,
                    // even inside a table (for formatting text in cells)
                    if (inTable && !empty && isTextSelection(selection)) {
                      return true;
                    }

                    // CellSelection — shows table menu, hide text menu
                    if (selection instanceof CellSelection) {
                      return false;
                    }

                    // Inside a table (caret) — shows table menu
                    if (inTable) {
                      return false;
                    }

                    // Normal mode: non-empty text selection
                    const isEmptyTextBlock =
                      !state.doc.textBetween(from, to).length &&
                      isTextSelection(selection);
                    if (empty || isEmptyTextBlock) {
                      return false;
                    }

                    return true;
                  },
                  tippyOptions: {
                    placement: "top",
                    offset: [0, 8],
                    animation: "bubble-pop",
                    duration: [160, 120],
                  },
                }),
              );

            // ── Table cells bubble menu ──
            // Only for a multi-cell selection (CellSelection over 2+ cells):
            // text-formatting actions applied to every selected cell.
            // The caret / single-cell cases are served by the table bar docked
            // in the toolbar (toolbarEl.props.tableBar).
            if (!isMobile)
              this.editor.registerPlugin(
                bubbleMenuPlugin({
                  pluginKey: "tableCellsBubbleMenu",
                  editor: this.editor,
                  element: tableCellsBubbleMenuEl,
                  shouldShow: function (
                    this: BubbleMenuView,
                    { editor, state }: ShouldShowProps,
                  ) {
                    const selection = state.selection;
                    const parentElement = this.tippy?.popper ?? this.element;
                    const isChildOfMenu = parentElement.contains(
                      document.activeElement,
                    );
                    const hasEditorFocus =
                      editor.view.hasFocus() || isChildOfMenu;

                    if (
                      !hasEditorFocus ||
                      !editor.isEditable ||
                      this.isMousePressed
                    ) {
                      return false;
                    }

                    return (
                      selection instanceof CellSelection &&
                      getTableMenuState(state).multiCell
                    );
                  },
                  tippyOptions: {
                    // the bar exceeds tippy's 350px default max-width — without
                    // this the flex buttons compress to ~16px (owner report)
                    maxWidth: "none",
                    placement: "top",
                    offset: [0, 8],
                    animation: "bubble-pop",
                    duration: [160, 120],
                  },
                }),
              );

            // ── Media bubble menu (image / attachment) ──
            if (!isMobile)
              this.editor.registerPlugin(
                bubbleMenuPlugin({
                  pluginKey: "mediaBubbleMenu",
                  editor: this.editor,
                  element: mediaBubbleMenuEl,
                  shouldShow: function (
                    this: BubbleMenuView,
                    { editor, state }: ShouldShowProps,
                  ) {
                    const parentElement = this.tippy?.popper ?? this.element;
                    const isChildOfMenu = parentElement.contains(
                      document.activeElement,
                    );
                    const hasEditorFocus =
                      editor.view.hasFocus() || isChildOfMenu;

                    if (
                      !hasEditorFocus ||
                      !editor.isEditable ||
                      this.isMousePressed
                    ) {
                      return false;
                    }

                    // A mermaid diagram with its inline editor open hides the
                    // menu: the editor face replaces the diagram on the block.
                    const sel = state.selection;
                    if (sel instanceof NodeSelection) {
                      const dom = editor.view.nodeDOM(sel.from) as
                        | HTMLElement
                        | null;
                      if (dom?.classList?.contains("is-editing")) return false;
                    }

                    return isMediaNodeSelection(state);
                  },
                  tippyOptions: {
                    // the bar exceeds tippy's 350px default max-width — without
                    // this the flex buttons compress to ~16px (owner report)
                    maxWidth: "none",
                    placement: "top",
                    offset: [0, 8],
                    animation: "bubble-pop",
                    duration: [160, 120],
                  },
                }),
              );
          }

          window.setTimeout(() => {
            this.editor?.view?.focus();
            this.contentEl.insertAdjacentElement("afterbegin", toolbarEl);
          }, 100);
        }
      };
      initEditor();
    });

    this.contentEl.appendChild(noteEl);
  }

  /** Read and parse the document file, retrying briefly on parse failure.
   *  Right after vault startup (restored tabs) a read can return truncated
   *  or not-yet-hydrated content; a short retry covers that race. Returns
   *  { doc: null } if every attempt fails (content is NOT faked). */
  private async readNoteWithRetries(
    file: TFile,
    attempts = 3,
    delayMs = 400,
  ): Promise<{ doc: JSONContent | null; raw: string }> {
    for (let i = 0; i < attempts; i++) {
      try {
        return await readNoteWithRaw(file, this.app.vault);
      } catch (err) {
        console.error(
          `Failed to parse note file "${file.path}"` +
            ` (attempt ${i + 1}/${attempts}):`,
          err,
        );
        if (i < attempts - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, delayMs));
        }
      }
    }
    return { doc: null, raw: "" };
  }

  /** Static error state for a note whose file could not be parsed. No
   *  editor is created, so nothing can be saved over the file. */
  private renderUnreadableFileState(file: TFile): void {
    this.contentEl.empty();
    const box = this.contentEl.createDiv({
      cls: "inscriptum-unreadable-note",
    });
    box.createEl("p", {
      cls: "inscriptum-unreadable-note-title",
      text: "This document could not be opened.",
    });
    box.createEl("p", {
      text:
        `The file "${file.path}" is empty, incomplete or not valid JSON. ` +
        "Nothing was loaded or saved — the file on disk was not modified.",
    });
    box.createEl("p", {
      text: "Try reopening the document; if sync is still running, let it finish first.",
    });
  }

  /** Error state for a note whose file is valid but whose content was
   *  rejected by the editor schema (the constructor returned a destroyed
   *  instance — see the initEditor guard). No editor is created, so nothing
   *  can be saved over the file. */
  private renderBrokenContentState(file: TFile): void {
    this.contentEl.empty();
    const box = this.contentEl.createDiv({
      cls: "inscriptum-unreadable-note",
    });
    box.createEl("p", {
      cls: "inscriptum-unreadable-note-title",
      text: "This document could not be opened.",
    });
    box.createEl("p", {
      text:
        `The content of "${file.path}" could not be loaded into the editor. ` +
        "Nothing was loaded or saved — the file on disk was not modified.",
    });
    box.createEl("p", {
      text: "Try updating the plugin; if the error persists, the file may need manual fixing.",
    });
  }

  async onUnloadFile(file: TFile): Promise<void> {
    this.mobileScrollCleanup?.();
    this.mobileScrollCleanup = null;
    this.destroySearchBar();
    await this.flushSave("unload-file");
    await this.lease.releaseForClose();
    this.destroyEditor();
    this.contentEl.empty();
  }

  async onClose(): Promise<void> {
    this.mobileScrollCleanup?.();
    this.mobileScrollCleanup = null;
    this.clearKeyboardListeners();
    this.navbarClearance?.dispose();
    this.navbarClearance = null;
    this.destroySearchBar();
    this.leafContentWithNoteClass?.classList.remove("has-inscriptum-note-view");
    this.leafContentWithNoteClass = null;
    this.scrollShadowCleanup?.();
    this.scrollShadowCleanup = null;
    await this.flushSave("close");
    await this.lease.releaseForClose();
    this.destroyEditor();
    this.contentEl.empty();
  }

  public openSearch(): void {
    if (!this.editor || !this.searchEl) return;
    this.searchEl.dispatchEvent(new Event("open-search"));
  }

  private handleSearchShortcut(event: KeyboardEvent): void {
    if (this.app.workspace.getActiveViewOfType(NoteView) !== this) return;

    const isFindKey = event.code === "KeyF" || event.key.toLowerCase() === "f";
    if (!(event.metaKey || event.ctrlKey) || !isFindKey) return;

    event.preventDefault();
    event.stopPropagation();
    this.openSearch();
  }

  /** Obsidian-scope / PM interception of editor shortcuts (Cmd/Ctrl combos).
   *  Consuming paths stop DOM propagation so ProseMirror's own keymap does
   *  not apply the same shortcut a second time. Returns false to consume the
   *  event; undefined lets Obsidian proceed. */
  public handleEditorShortcut(event: KeyboardEvent): false | undefined {
    if (this.app.workspace.getActiveViewOfType(NoteView) !== this) return;
    if (isForwardedShortcut(event)) return;
    // editor.commands.keyboardShortcut() re-dispatches a synthetic Latin
    // keydown through the editor's handleKeyDown props (PM keymap and our
    // physical-shortcut plugin). While it runs no real event can arrive
    // (synchronous JS), so any call in that window originates from our own
    // dispatch — skip it or the keymap miss would re-enter unbounded.
    if (dispatchingEditorShortcut) return;
    const editor = this.editor;
    if (!editor) return;

    // Search in document owns Mod+F (previously handled by its own scope hook).
    if (
      event.code === "KeyF" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.openSearch();
      return false;
    }

    // Mod+K opens the link layer. The bubble menu listens for it on document
    // with a layout-dependent `event.key` check; re-dispatch a Latin-keyed
    // synthetic event so it works on any keyboard layout.
    if (
      event.code === "KeyK" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.forwardLatinShortcut(event);
      return false;
    }

    // Forward whenever the active NoteView has an editor. Not gated on
    // `view.hasFocus()`: Obsidian's Keymap runs before ProseMirror, so when
    // the editor is focused it is this handler (not PM) that must win; and
    // when focus is elsewhere in our view we still want the editor to
    // receive the shortcut, matching editor behavior.
    const shortcut = matchPressedCommand(event, editor.registeredShortcuts);
    if (!shortcut) return;

    event.preventDefault();
    event.stopPropagation();
    dispatchingEditorShortcut = true;
    try {
      // Run the resolved shortcut through the editor's own handleKeyDown
      // props (ProseMirror keymap) via a marked, Latin-keyed event carrying
      // the real keyCode. This applies the command through the normal
      // native path (correct undo grouping, wrapIn steps, and keymap
      // keyCode fallback resolution). `editor.commands.keyboardShortcut()`
      // is NOT used: its captureTransaction wrapper drops wrapIn steps
      // (e.g. Mod+Shift+b blockquote), and a DOM re-dispatch would be
      // swallowed by Obsidian's own patched command hotkeys. The forwarded
      // marker makes our physical-shortcut plugin inert for this event, so
      // the dispatch cannot re-enter this handler.
      const reDispatch = nameToKeyboardEvent(shortcut);
      if (reDispatch) {
        markForwardedShortcut(reDispatch);
        editor.view.someProp("handleKeyDown", (f) => {
          return f(editor.view, reDispatch);
        });
      }
    } finally {
      dispatchingEditorShortcut = false;
    }
    return false;
  }

  /** Re-dispatch a key event with a Latin `key` so layout-dependent
   *  document-level handlers (bubble menu Mod+K) still see it. */
  private forwardLatinShortcut(event: KeyboardEvent): void {
    const forwarded = new KeyboardEvent("keydown", {
      key: "k",
      code: "KeyK",
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      bubbles: true,
      cancelable: true,
    });
    markForwardedShortcut(forwarded);
    document.dispatchEvent(forwarded);
  }

  private createSearchBar(): void {
    this.destroySearchBar();
    if (!this.editor) return;

    const searchEl = new SearchElement();
    searchEl.props.editor = this.editor;
    this.searchEl = searchEl;
    this.contentEl.appendChild(searchEl);
  }

  private destroySearchBar(): void {
    this.searchEl?.remove();
    this.searchEl = null;
  }

  private scheduleSave(): void {
    this.saveStatus.dirty();
    if (saveTimer) {
      window.clearTimeout(saveTimer);
    }

    saveTimer = window.setTimeout(() => {
      void this.flushSave();
    }, AUTOSAVE_DELAY);
    // The lease must exist while unsaved changes exist (protocol §9.2):
    // every edit path lands here, so this is the single create chokepoint.
    void this.lease.sync();
  }

  /** Device-local fold persistence for this document, created lazily. The scope
   *  (file path) is resolved live, so a rename-to-title keeps landing on the
   *  current key. */
  private folds(): FoldPersistence {
    if (this.foldStore == null) {
      this.foldStore = createFoldPersistence(
        this.app,
        () => this.file?.path ?? null,
      );
    }
    return this.foldStore;
  }

  /** Persist folded positions for both foldable node kinds (headings and
   *  task items). Called from the editor's onTransaction; the folding
   *  extensions keep the current positions in their storages. */
  private syncFoldState(): void {
    if (this.isMobileView() || !this.editor) return;
    this.folds().sync(this.editor);
  }

  /** Restore folds saved for this document into a freshly created editor. */
  private restoreFoldState(editor: Editor): void {
    this.folds().restore(editor);
  }

  private async flushSave(trigger = "autosave"): Promise<void> {
    if (!this.editor || !this.file) {
      return;
    }
    const editor = this.editor;
    const saveAttempt = this.saveStatus.begin();
    try {
      this.fixDuplicateBlockIds("save");
      const json = editor.getJSON();
      const raw = JSON.stringify(json, null, 2);
      if (await this.blockEmptyOverwrite(json, trigger)) {
        this.saveStatus.fail(saveAttempt, "blocked");
        return;
      }
      // Lock-protocol gate (issues/um-lock-lease, spec §9.2): a save must
      // not overwrite a live foreign commit lock (defer, retried on the
      // regular schedule) or another editor's dirty lease (that IS the
      // conflict — the same FileChangedModal resolves it). A stale sidecar
      // is broken here per the recovery rules.
      const file = this.file;
      const teardownFlush = trigger === "unload-file" || trigger === "close";
      // The lock protocol runs where a second local writer can exist — the
      // desktop CLI. On mobile (no node host) there is no CLI, and sidecars
      // synced from a desktop are foreign noise: skip the gate entirely
      // (issues/lock-protocol-mobile-scope). Cross-device conflicts stay on
      // the external-change-watch path below.
      if (detectNodeLockHost() != null) {
        let lockGate = await resolveUmLockGate(
          this.app.vault,
          file.path,
          detectNodeLockHost(),
          this.lease.currentOpId(),
        );
        if (teardownFlush && lockGate.action !== "proceed") {
          // Closing view: no scheduled retry and no dialog can survive the
          // teardown. A commit lock holds for milliseconds — wait it out
          // briefly; anything longer (a fresh cross-host sidecar, an
          // unreadable one, a live foreign lease) gets the recovery
          // branch: rescue the dirty content to a temp copy and report it.
          // Every blocked close-time result rescues — dropping the edits
          // silently is not an option (spec §9.1, PR #26 review).
          lockGate = await this.settleGateForTeardown(file, lockGate);
        }
        if (teardownFlush && lockGate.action !== "proceed") {
          this.saveStatus.fail(saveAttempt, "blocked");
          await this.rescueUnsavedToTemp(file, raw);
          this.logDiag(`unsaved content rescued to temp path=${file.path} trigger=${trigger}`);
          return;
        }
        if (lockGate.action === "defer") {
          this.saveStatus.defer(saveAttempt);
          if (this.file === file) this.scheduleSave();
          this.logDiag(
            `save deferred path=${file.path} reason=${lockGate.reason} trigger=${trigger}`,
          );
          return;
        }
        if (lockGate.action === "conflict") {
          this.saveStatus.fail(saveAttempt, "blocked");
          if (this.file === file) {
            this.openConflictModalWith(async () => this.app.vault.read(file));
          }
          this.logDiag(`save blocked by foreign lease path=${file.path} trigger=${trigger}`);
          return;
        }
      }
      await writeNote(this.file, this.app.vault, json, trigger);
      // Remember exactly what we wrote: the vault "modify" event fired by
      // our own save must not be treated as an external change.
      this.syncedRaw = raw;
      // A concurrent close-time save may have destroyed the editor while
      // this flush awaited the disk (blur racing close): reading the doc
      // now would throw and show a false "Failed to save note" for a
      // write that landed fine (PR #26 round 3). Skip the post-save work
      // — the close path owns the final lease release.
      if (this.editor !== editor || editor.isDestroyed) {
        this.saveStatus.complete(saveAttempt, false);
        return;
      }
      // An edit landing during the disk wait means newer, unsaved content
      // — the lease must stay (its scheduleSave no-oped while the lease
      // was held). The dirty flag cannot tell: the triggering edit set it
      // and nothing resets it before the write (PR #26 round 2). Compare
      // the editor doc against the snapshot we just wrote instead.
      const rawNow = JSON.stringify(editor.getJSON(), null, 2);
      const editedDuringWrite = rawNow !== raw;
      this.dirty = editedDuringWrite;
      this.saveStatus.complete(saveAttempt, editedDuringWrite);
      if (!editedDuringWrite) await this.lease.release();
      await this.renameToTitleIfNeeded(json);
    } catch (err) {
      this.saveStatus.fail(saveAttempt, "error");
      new Notice(`Failed to save document: ${String(err)}`);
    } finally {
      this.saveStatus.fail(saveAttempt, "error");
    }
  }

  /** Vault "modify" fired for this file — coalesce and inspect. */
  private onFileMaybeExternallyChanged(): void {
    if (this.externalChangeTimer != null) {
      window.clearTimeout(this.externalChangeTimer);
    }
    this.externalChangeTimer = window.setTimeout(() => {
      this.externalChangeTimer = null;
      void this.processExternalChange();
    }, EXTERNAL_CHANGE_DEBOUNCE);
  }

  /** Decide what an observed file modification means:
   *  - raw identical to what the editor last reflected → our own write, no-op;
   *  - no unsaved local edits → silently reload the editor from disk;
   *  - unsaved local edits (conflict) → ask the user which version wins. */
  private async processExternalChange(): Promise<void> {
    const file = this.file;
    if (!file || !this.editor || this.editor.isDestroyed) return;
    if (this.conflictModalOpen || this.applyingRemoteChange) return;

    let raw: string;
    try {
      raw = await this.app.vault.read(file);
    } catch (err) {
      console.error("Failed to read note for external change check:", err);
      return;
    }
    if (!this.editor || this.editor.isDestroyed) return;
    if (raw === this.syncedRaw) return; // our own autosave
    if (raw === JSON.stringify(this.editor.getJSON(), null, 2)) {
      // Content matches the editor (formatting-only difference, or an edit
      // that was already mirrored): adopt it without touching the doc.
      this.syncedRaw = raw;
      return;
    }

    if (this.dirty) {
      this.openConflictModalWith(async () => raw);
      return;
    }

    await this.applyExternalContent(raw);
  }

  /** The shared conflict dialog chokepoint (the external-change watcher
   *  and the lock-protocol gate): one dialog at a time; "take disk" loads
   *  the disk version through `loadRaw` at resolution time. */
  private openConflictModalWith(loadRaw: () => Promise<string>): void {
    if (this.conflictModalOpen) return;
    this.conflictModalOpen = true;
    new FileChangedModal(this.app, {
      onKeepLocal: () => {
        void this.overwriteFileFromEditor();
      },
      onTakeDisk: () => {
        void loadRaw()
          .then((raw) => this.applyExternalContent(raw))
          .catch((err) => console.error("Failed to reload note from disk:", err));
      },
      onClose: () => {
        this.conflictModalOpen = false;
      },
    }).open();
  }

  /** Conflict resolution: the user chose the local version — write the
   *  editor doc over the file on disk. */
  /** Last-resort data-loss guard: refuse to write a pristine empty doc over
   *  a file whose current disk content is a real document. Covers the wipe
   *  scenario where the editor somehow ended up empty (failed/partial load,
   *  schema failure) while the file still holds content. Returns true when
   *  the write was blocked (notice shown, file untouched). */
  private async blockEmptyOverwrite(
    json: JSONContent,
    trigger = "unknown",
  ): Promise<boolean> {
    if (!isEmptyNoteDoc(json)) return false;
    const file = this.file;
    if (!file) return false;

    // Unreadable disk → assume it has content and block (safe direction).
    let diskHasContent = true;
    try {
      const raw = await this.app.vault.read(file);
      diskHasContent = !isEmptyNoteDoc(parseNoteDoc(raw));
    } catch (err) {
      console.error(
        `[inscriptum] Could not verify disk content of "${file.path}" while blocking an empty save:`,
        err,
      );
    }

    if (!diskHasContent) return false;

    new Notice(
      "Save blocked: the editor is empty but the file on disk has content. Reopen the document to restore it.",
      8000,
    );
    console.warn(
      `[inscriptum] Blocked an empty-note overwrite of "${file.path}" (trigger: ${trigger})`,
    );
    await logWriteBlocked(
      this.app.vault,
      file.path,
      trigger,
      JSON.stringify(json, null, 2).length,
    );
    return true;
  }

  private async overwriteFileFromEditor(): Promise<void> {
    if (!this.editor || !this.file || this.editor.isDestroyed) return;
    const file = this.file;
    const editor = this.editor;
    const saveAttempt = this.saveStatus.begin();
    try {
      // The lock gate is never bypassed, not even by an explicit keep-local
      // choice: "keep my changes" is a decision against the DISK version,
      // while a live foreign lease means ANOTHER editor holds unsaved state
      // this write would silently destroy (spec §9.2). Desktop only —
      // issues/lock-protocol-mobile-scope.
      if (detectNodeLockHost() != null) {
        const lockGate = await resolveUmLockGate(
          this.app.vault,
          file.path,
          detectNodeLockHost(),
          this.lease.currentOpId(),
        );
        if (lockGate.action === "defer") {
          this.saveStatus.defer(saveAttempt);
          this.scheduleSave();
          this.logDiag(`keep-local deferred path=${file.path} reason=${lockGate.reason}`);
          return;
        }
        if (lockGate.action === "conflict") {
          this.saveStatus.fail(saveAttempt, "blocked");
          this.openConflictModalWith(async () => this.app.vault.read(file));
          this.logDiag(`keep-local blocked by foreign lease path=${file.path}`);
          return;
        }
      }
      this.fixDuplicateBlockIds("conflict-keep-local");
      const json = this.editor.getJSON();
      const raw = JSON.stringify(json, null, 2);
      if (await this.blockEmptyOverwrite(json, "conflict-keep-local")) {
        this.saveStatus.fail(saveAttempt, "blocked");
        return;
      }
      await writeNote(file, this.app.vault, json, "conflict-keep-local");
      if (this.file !== file || this.editor !== editor || editor.isDestroyed) {
        this.saveStatus.complete(saveAttempt, false);
        return;
      }
      this.syncedRaw = raw;
      this.dirty = JSON.stringify(editor.getJSON(), null, 2) !== raw;
      this.saveStatus.complete(saveAttempt, this.dirty);
      if (!this.dirty) await this.lease.release();
    } catch (err) {
      this.saveStatus.fail(saveAttempt, "error");
      new Notice(`Failed to overwrite document: ${String(err)}`);
    } finally {
      this.saveStatus.fail(saveAttempt, "error");
    }
  }

  /** A blocked flush on a closing view can neither schedule a retry nor
   *  raise a dialog: wait out a millisecond-scale commit lock briefly;
   *  a longer blocker is reported back for the recovery rescue. */
  private async settleGateForTeardown(
    file: TFile,
    gate: LockGateDecision,
  ): Promise<LockGateDecision> {
    for (let i = 0; i < 4 && gate.action !== "proceed"; i++) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      gate = await resolveUmLockGate(
        this.app.vault,
        file.path,
        detectNodeLockHost(),
        this.lease.currentOpId(),
      );
    }
    return gate;
  }

  /** Teardown rescue (spec §9.1 recovery direction): the view is dying
   *  while a foreign holder blocks the write — park the dirty content in
   *  a temp copy next to the file (same policy as the write path: never
   *  delete the only good copy) and tell the user where it is. */
  private async rescueUnsavedToTemp(file: TFile, raw: string): Promise<void> {
    try {
      const slash = file.path.lastIndexOf("/");
      const dir = slash === -1 ? "" : file.path.slice(0, slash + 1);
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const tmpPath = `${dir}.${file.name}.${unique}.tmp`;
      await this.app.vault.adapter.write(tmpPath, raw);
      new Notice(
        `Unsaved changes were rescued to ${tmpPath} — the file was locked by another editor.`,
      );
    } catch (err) {
      new Notice(`Failed to rescue unsaved changes: ${String(err)}`);
    }
  }

  /** Conflict resolution / silent sync: replace the editor doc with the
   *  current disk content. */
  private async applyExternalContent(raw: string): Promise<void> {
    if (!this.editor || this.editor.isDestroyed) return;
    try {
      // Ids are assigned in the JSON (linear) — replacing a legacy doc
      // without them would otherwise push the whole assignment through one
      // full-document transaction (quadratic in steps).
      const doc = assignBlockIds(parseNoteDoc(raw));
      // setContent with emitUpdate=false does not fire onUpdate, but guard
      // anyway so any incidental transaction can't trigger a write-back.
      // The external-content meta tells the block-ids plugin to keep the
      // arriving ids: they are this document's ids from another device,
      // not copies (re-id'ing them would churn ids between devices).
      this.applyingRemoteChange = true;
      try {
        this.editor.commands.setContent(doc, false, {}, {
          [BLOCK_IDS_EXTERNAL_CONTENT]: true,
        });
      } finally {
        this.applyingRemoteChange = false;
      }
      this.syncedRaw = raw;
      // The editor now mirrors the disk (clean): a lease held from the
      // pre-reload dirty state must go, or the CLI keeps seeing a live
      // holder for a document with no unsaved changes (PR #26 review).
      await this.lease.release();
      this.dirty = false;
      this.saveStatus.reset();
    } catch (err) {
      console.error("Failed to apply external note content:", err);
    }
  }

  private async reloadFromDisk(): Promise<void> {
    if (!this.editor || !this.file) return;

    if (this._skipNextReload) {
      this._skipNextReload = false;
      return;
    }
    try {
      const { doc: content, raw } = await readNoteWithRaw(
        this.file,
        this.app.vault,
      );
      // The view may have been unloaded while the file was being read
      // (onUnloadFile/onClose destroy the editor) — re-check before use,
      // otherwise this.editor.commands throws on null.
      if (!this.editor || this.editor.isDestroyed) return;
      // Identical content: replacing the doc resets the selection and drops
      // the keyboard. active-leaf-change fires on every leaf re-activation
      // (foregrounding the app on iOS), so the no-op replacement must go.
      if (raw === this.syncedRaw) {
        this.logDiag(`reload skipped (identical): ${this.file.path}`);
        return;
      }
      // A real external change while there are unsaved local edits belongs
      // to the conflict flow (processExternalChange shows FileChangedModal)
      // — never clobber the user's typing from here.
      if (this.dirty) {
        this.logDiag(`reload skipped (dirty): ${this.file.path}`);
        return;
      }
      this.logDiag(`reload replaced: ${this.file.path}`);
      this.applyingRemoteChange = true;
      try {
        // Same reason as applyExternalContent: legacy docs are tagged in
        // the JSON before the replace, not through the replace transaction;
        // the arriving ids survive (external-content gate).
        this.editor.commands.setContent(assignBlockIds(content), false, {}, {
          [BLOCK_IDS_EXTERNAL_CONTENT]: true,
        });
      } finally {
        this.applyingRemoteChange = false;
      }
      this.syncedRaw = raw;
    } catch (err) {
      console.error("Failed to reload note content:", err);
    }
  }

  /** Diagnostics into the vault log (gated by the writeLog setting): the
   *  only observability channel on the iOS App Store build. */
  private logDiag(msg: string): void {
    void logDiagEvent(this.app.vault, msg);
  }

  /** Doc-wide block-id net before a write (spec um-cli §4.5: a document
   *  with duplicate ids is never saved). The fix-up dispatches a
   *  history-excluded transaction; applyingRemoteChange keeps it from
   *  marking the document dirty or re-entering the save flow. */
  private fixDuplicateBlockIds(trigger: string): void {
    if (!this.editor || this.editor.isDestroyed) return;
    this.applyingRemoteChange = true;
    try {
      const fix = ensureUniqueBlockIds(this.editor);
      if (!fix.fixed) return;
      const detail =
        `replaced [${fix.replaced.join(", ")}]` +
        (fix.filled > 0 ? `, filled ${fix.filled}` : "");
      this.logDiag(
        `block ids repaired before ${trigger}: ${this.file?.path} — ${detail}`,
      );
      console.warn(
        `[inscriptum] Repaired block ids before ${trigger} of "${this.file?.path ?? ""}": ${detail}`,
      );
      notifyBlockIdsRepaired(fix.replaced.length + fix.filled);
    } finally {
      this.applyingRemoteChange = false;
    }
  }

  /**
   * Renames the file if noteTitle has changed and the name is valid,
   * same as Obsidian does when renaming an open file.
   */
  private async renameToTitleIfNeeded(doc: JSONContent): Promise<void> {
    const desired = getDesiredFileName(doc);
    if (!desired) {
      return;
    }

    const current = this.file?.basename ?? "";
    if (desired === current) {
      return;
    }

    const folder = this.file!.path.includes("/")
      ? this.file!.path.slice(0, this.file!.path.lastIndexOf("/") + 1)
      : "";
    const targetPath = `${folder}${desired}.${this.file!.extension}`;

    if (this.app.vault.getAbstractFileByPath(targetPath)) {
      new Notice(`File "${targetPath}" already exists — keeping current name`);
      return;
    }

    try {
      await this.app.vault.rename(this.file!, targetPath);
    } catch (err) {
      new Notice(`Failed to rename document: ${String(err)}`);
    }
  }

  /**
   * Hooks for state/image/attachment extensions.
   * Image follows the pattern: onSetViewProps injects onFileSelected and
   * restores src from data.id, while State.onAdd handles paste/drop.
   * Attachment uses the built-in onFileSelected hook.
   */
  private buildExtensionHooks(
    noteFile: TFile,
    editorRef: { current: Editor | null },
    ctx: ImageToolContext,
  ): ExtensionHooks {
    const app = this.app;

    // The lightbox gallery: the document's available images at click time.
    ctx.collectDocImages = () =>
      collectGalleryItems(
        editorRef.current?.state.doc ?? null,
        (data) =>
          data.id != null && app.vault.getAbstractFileByPath(data.id) != null
            ? app.vault.adapter.getResourcePath(data.id)
            : null,
      );

    return {
      state: {
        onAdd: (node, deco) => {
          if (node.type.name !== "image") return;
          // Blur so the image plugin doesn't delete the empty node on file selection from OS.
          // Skip while applying disk content (external sync / reload): the add
          // comes from a document replacement, not an upload, and the blur's
          // deferred removeAllRanges would drop the caret of the pane the user
          // is typing in (see issues/cursor-lost-on-save).
          if (!this.applyingRemoteChange) editorRef.current?.commands.blur();
          // The state plugin stores the node's key in the decoration spec.
          const key = (deco.spec as { id: string }).id;
          handleAddImg({ ...node.attrs, key }, editorRef, ctx);
        },
        onRemove: (node, _deco, meta) => {
          if (node.type.name !== "image") return;
          const data = node.attrs.data as { id?: string } | undefined;
          const id = data?.id;
          if (id == null) return;
          // Never touch files for implicit removals (undo/redo, cut, external
          // edits) — only the explicit delete button removes the attachment.
          if (meta.isUndoRedo || !meta.isExplicitRemove) return;
          // Do not delete a file that is still referenced by another node
          // (copy/pasted duplicates, key reassignments).
          const editor = editorRef.current;
          if (
            editor != null &&
            isImageIdReferenced(editor.state.doc, id, node.attrs.key as string)
          ) {
            return;
          }
          void deleteAttachmentFile(app, id);
        },
      },
      image: {
        onSetViewProps: (props, update) =>
          imageOnSetViewProps(props, update, ctx),
      },
      attachment: {
        onFileSelected: (file, update, cancel) => {
          void attachSelectedFile(app, noteFile, file, update, cancel);
        },
        onClick: (attrs) => {
          openAttachmentFile(app, attrs.data);
        },
      },
      openDiagramLink: (uri) => openDiagramLink(app, uri),
      wiki: createWikiHooks(app, () => noteFile.path),
    };
  }

  private destroyEditor(): void {
    if (this.editor) {
      this.editor.destroy();
      this.editor = null;
    }
  }
}
