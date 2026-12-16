import { textForLocale } from "./ui/locale";
import { moveNotepadScrollState, readNotepadCursor, readNotepadScroll, writeNotepadCursor, writeNotepadScroll, type NotepadCursor } from "./storage/notepadScroll";
import { TextSelection } from "prosemirror-state";
import { addSpellcheckMenu, applySpellcheck, readSpellcheckOverride } from "./storage/spellcheck";
import {
  FileView,
  Menu,
  Notice,
  Platform,
  setIcon,
  TFile,
  WorkspaceLeaf,
} from "obsidian";
import { CellSelection, isInTable } from "prosemirror-tables";
import { countPageWords, formatPageDate, formatPageWordCount } from "./notepad/pageMetadata";
import { UM_ICON_NAME } from "./components/icons/iconSprite";
import { Editor, isTextSelection } from "./texto/core";
import {
  createPhysicalShortcutPlugin,
  isForwardedShortcut,
  markForwardedShortcut,
  matchPressedCommand,
  nameToKeyboardEvent,
} from "./tools/isPressedCommand";
import {
  createDocumentSearchPlugin,
  documentSearchKey,
} from "./search/documentSearch";
import { unfoldFoldedSectionsOverlapping } from "./search/unfoldSections";
import {
  searchNotepad,
  type NotepadSearchMatch,
} from "./notepad/notepadSearch";
import { getExtensions, type ExtensionHooks } from "./texto/getExtensions";
import { createWikiHooks } from "./tools/wikiHooks";
import {
  assignBlockIds,
  ensureUniqueBlockIds,
  repairStoredBlockIds,
  reassignBlockIds,
} from "./texto/extensions/block-ids";
import { notifyBlockIdsRepaired } from "./tools/blockIdFixNotice";
import {
  createFoldPersistence,
  type FoldPersistence,
} from "./storage/foldPersistence";
import { readUmFile, umFingerprint, writeUmFile } from "./storage/um/umVault";
import { generateUmId } from "./storage/um/umIds";
import { UmNotepad } from "./storage/um/umNotepad";
import { UmError, UM_SCHEMA_TITLE } from "./storage/um/umTypes";
import { FileChangedModal } from "./ui/FileChangedModal";
import { ConfirmModal } from "./ui/ConfirmModal";
import {
  attachSelectedFile,
  openAttachmentFile,
} from "./tools/attachment";
import {
  handleAddImgContainer,
  imageOnSetViewPropsContainer,
} from "./notepad/imageTools";
import { resolveExternalWrite } from "./notepad/externalWrite";
import {
  detectNodeLockHost,
  EditorLease,
  isInsumSidecarPath,
  resolveUmLockGate,
  type LockGateDecision,
} from "./storage/umLock";
import { logDiagEvent } from "./storage/noteStorage";
import type { ImageToolContext } from "./tools/image";
import { collectGalleryItems } from "./ui/imageLightbox";
import { createKeyboardTracking } from "./tools/keyboardTracking";
import { createNavbarClearanceTracking } from "./tools/navbarClearance";
import {
  commentAuthor,
} from "./notepad/commentAuthor";
import { setupScrollShadows, syncScrollShadow } from "./components/toolbar/scrollShadow";
import { elTag } from "./tags";
import { NoteElement } from "./components/note/note.element";
import { ToolbarElement } from "./components/toolbar/toolbar.element";
import { MenuDockElement } from "./components/toolbar/menu-dock.element";
import { BubbleMenuBarElement } from "./components/bubble-menu-bar/bubble-menu-bar.element";
import { CommentsPanelElement } from "./components/comments/comments-panel.element";
import {
  buildThreadViewModels,
  type ThreadViewModel,
} from "./components/comments/commentsPanelState";
import {
  findCommentRanges,
  getCommentRanges,
  jsonHasCommentMark,
  refreshComments,
  stripCommentMarkFromJson,
  type CommentThread,
} from "./texto/extensions/comment";
import { TableBubbleMenuElement } from "./components/bubble-menu-bar/table-bubble-menu-bar.element";
import { TableCellsBubbleMenuElement } from "./components/bubble-menu-bar/table-cells-bubble-menu-bar.element";
import { MediaBubbleMenuElement } from "./components/bubble-menu-bar/media-bubble-menu-bar.element";
import { isMediaNodeSelection } from "./components/bubble-menu-bar/mediaMenuState";
import { selectionInProperty, sanitizePropertyValues } from "./texto/extensions/note-property";
import { selectionInWikiContext } from "./texto/extensions/wikilink";
import { selectionInCodeBlock } from "./texto/extensions/code-block-hljs";
import { MERMAID_TOUCH_SELECT_EVENT } from "./texto/extensions/mermaid/mermaid";
import { getTableMenuState } from "./components/bubble-menu-bar/tableMenuState";
import { moveTargetIndex } from "./notepad/moveTargetIndex";
import {
  bubbleMenuPlugin,
  type BubbleMenuView,
  type ShouldShowProps,
} from "./texto/extensions/bubble-menu";
import type { JSONContent } from "./texto/core/@types";
import "./components/note/note.element";
import "./components/toolbar/toolbar.element";
import "./components/bubble-menu-bar/bubble-menu-bar.element";
import "./components/bubble-menu-bar/table-bubble-menu-bar.element";
import "./components/bubble-menu-bar/media-bubble-menu-bar.element";
import "./styles/notepad.css";

export const NOTEPAD_VIEW_TYPE = "notepad-view";

/** The strip the open nav drawer occupies: 300px wide including its 1px
 *  right border (box-sizing: border-box in the app theme). Must stay in
 *  sync with the scroller margin-left in notepad.css. */
const NAV_WIDTH = 300;

const AUTOSAVE_DELAY = 500;
/** Coalescing window for vault "modify" events (mirrors NoteView). */
const EXTERNAL_CHANGE_DEBOUNCE = 300;

/** Phone: holding a collapsed row this long lifts it into a reorder drag
 *  (design S6). Shorter than the iOS long-press callout (~500ms) so the
 *  drag wins the race. */
const LONG_PRESS_MS = 350;
/** Phone: slop a finger may wander while holding the long-press before it
 *  counts as a scroll and the press is abandoned. */
const LONG_PRESS_SLOP_PX = 10;
/** Phone: drag auto-scroll kicks in this close to the scroller's edge. */
const DRAG_EDGE_PX = 72;

/** True while a forwarded `editor.commands` dispatch is in flight (see
 *  handleEditorShortcut). */
let dispatchingEditorShortcut = false;

/**
 * Construct a versioned custom element, surviving a plugin reload without
 * an app restart. tags.ts versions element tags so a fresh bundle can
 * register fresh classes — but after a reload the registry still holds the
 * PREVIOUS build's class, and `new FreshClass()` is an Illegal constructor.
 * Falling back to createElement picks up whatever class the registry holds
 * (structurally identical DOM and props), so the view keeps working until
 * the app restarts.
 */
function createCustomElement<T>(baseTag: string, make: () => T): T {
  try {
    return make();
  } catch {
    return createEl(elTag(baseTag) as keyof HTMLElementTagNameMap) as unknown as T;
  }
}

const makeNoteElement = () =>
  createCustomElement<NoteElement>("texto-editor", () => new NoteElement());

const makeToolbarElement = () =>
  createCustomElement<ToolbarElement>(
    "note-toolbar",
    () => new ToolbarElement(),
  );
const makeMenuDockElement = () =>
  createCustomElement<MenuDockElement>("menu-dock", () => new MenuDockElement());
const makeBubbleMenuBarElement = () =>
  createCustomElement("bubble-menu-bar", () => new BubbleMenuBarElement());
const makeCommentsPanelElement = () =>
  createCustomElement(
    "inscriptum-comments",
    () => new CommentsPanelElement(),
  );
const makeTableBubbleMenuElement = () =>
  createCustomElement(
    "table-bubble-menu-bar",
    () => new TableBubbleMenuElement(),
  );
const makeTableCellsBubbleMenuElement = () =>
  createCustomElement(
    "table-cells-bubble-menu-bar",
    () => new TableCellsBubbleMenuElement(),
  );
const makeMediaBubbleMenuElement = () =>
  createCustomElement(
    "media-bubble-menu-bar",
    () => new MediaBubbleMenuElement(),
  );

/** The blog draft view's ☰ (tabler menu-2: 38×38, hairline stroke 1). */
function menuSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon-menu");
  svg.setAttribute("width", "38");
  svg.setAttribute("height", "38");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const y of ["6", "12", "18"]) {
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "4");
    line.setAttribute("y1", y);
    line.setAttribute("x2", "20");
    line.setAttribute("y2", y);
    svg.appendChild(line);
  }
  return svg;
}

/** The ✕ that replaces ☰ while the drawer is open. */
function closeSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon-close");
  svg.setAttribute("width", "38");
  svg.setAttribute("height", "38");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const [x1, y1, x2, y2] of [
    ["7", "7", "17", "17"],
    ["17", "7", "7", "17"],
  ]) {
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
    svg.appendChild(line);
  }
  return svg;
}

/** Chevron toggle icon for a section gutter — copied from the blog draft
 *  view: 44×44 tabler chevron, hairline 0.5 stroke (folded state; CSS
 *  rotates it when expanded). */
function chevronSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "44");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "0.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const polyline = document.createElementNS(ns, "polyline");
  polyline.setAttribute("points", "9 6 15 12 9 18");
  svg.appendChild(polyline);
  return svg;
}

interface SectionHandle {
  id: string;
  root: HTMLElement;
  /** Bordered page frame: holds the content plus the controls row, so the
   *  bottom separator visually groups the controls with their page. */
  body: HTMLElement;
  /** The part that swaps between the collapsed title row and the editor. */
  content: HTMLElement;
  noteEl: NoteElement | null;
  editor: Editor | null;
  editorRef: { current: Editor | null };
  bubbleEls: HTMLElement[];
  /** The table controls bar docked into the toolbar while the focus is in
   *  this section's table (mirrors NoteView); null until the editor exists. */
  tableBubbleEl: HTMLElement | null;
  /** Phone only: the menu dock handed to the bottom toolbar — context group
   *  rows + panels replacing the former text/table/media selection bars
   *  (see ToolbarElement props, design «Удобство мобильного редактора»). */
  mobileDock: HTMLElement | null;
  mobileBars: { text: HTMLElement; table: HTMLElement; media: HTMLElement } | null;
  /** Device-local persistence of this page's in-document fold state
   *  (headings + task items), created lazily — see foldPersistence.ts. */
  folds: FoldPersistence | null;
  /** In-flight fold morph (row ↔ page height animation), if any. */
  morphAnim: Animation | null;
  /** The morph's dissolve phase (old content fading out, fill forwards).
   *  Kept so the reveal phase can release it in the same frame. */
  morphFade: Animation | null;
}

/**
 * View for `.um` containers (UM spec): a flat document of collapsed
 * sections, one section per note, in manifest order. Sections expand lazily
 * — a ProseMirror editor is created only for the expanded note, and its
 * content is written back into the in-memory notepad on collapse and on
 * save. Images inside notepad notes are packed into the container as
 * assets; other attachments stay external vault files.
 */
export class NotepadView extends FileView {
  /** Called whenever a page editor is created; lets the plugin host sync
   *  the set of physically intercepted shortcut keys (see main.ts and
   *  src/tools/isPressedCommand.ts). */
  static onEditorCreated: ((editor: Editor) => void) | null = null;

  /** Installed by the plugin host (main.ts) — same contract as the
   *  NoteView twin: the experimental dependent sub-tasks setting is read
   *  at editor-creation time (see TaskItemOptions). */
  static readDependentSubtasks: (() => boolean) | null = null;

  static readSpellcheck: (() => boolean) | null = null;
  static refreshSpellcheck: (() => void) | null = null;

  /** Called by the "Export as website" pane-menu item; the plugin host
   *  installs the actual export action (see main.ts). */
  static onExportRequested: ((view: NotepadView) => void) | null = null;

  static onPageExportRequested:
    | ((view: NotepadView, pageId: string) => void)
    | null = null;

  private notepad: UmNotepad | null = null;
  private sections = new Map<string, SectionHandle>();
  /** Expansion state lives on the note descriptors in the manifest
   *  (`expanded`, persisted with the container); a note without the flag is
   *  collapsed — the spec's initial default (section 14). */
  /** Expansion builds in flight, to prevent double editor creation for the
   *  same note. */
  private pendingExpansions = new Set<string>();
  /** Teardowns in flight (the fold morph's dissolve phase delays them), so
   *  a second click can't tear down a page that is already folding. */
  private pendingCollapses = new Set<string>();

  private scrollerEl: HTMLElement | null = null;
  private scrollRestoreGeneration = 0;
  private scrollRestorePending = false;
  private scrollPath: string | null = null;
  private lastScrollTop = 0;
  private scrollSaveTimer: number | null = null;
  private savedCursor: NotepadCursor | null = null;
  private restoringCursor = false;

  private saveCursor(handle: SectionHandle, editor: Editor): void {
    if (this.restoringCursor || !this.scrollPath || this.sections.get(handle.id) !== handle || !isTextSelection(editor.state.selection)) return;
    const { anchor, head } = editor.state.selection;
    this.savedCursor = { pageId: handle.id, anchor, head };
    writeNotepadCursor(this.app, this.scrollPath, this.savedCursor);
  }

  private restoreCursor(handle: SectionHandle, editor: Editor): void {
    const cursor = this.savedCursor;
    if (!cursor || cursor.pageId !== handle.id) return;
    const doc = editor.state.doc;
    const anchor = Math.min(cursor.anchor, doc.content.size);
    const head = Math.min(cursor.head, doc.content.size);
    const selection = TextSelection.between(doc.resolve(anchor), doc.resolve(head));
    editor.view.dispatch(editor.state.tr.setSelection(selection));
  }

  private cancelScrollRestore(): void {
    this.scrollRestoreGeneration++;
    this.scrollRestorePending = false;
  }

  private saveScroll(path = this.scrollPath): void {
    if (this.scrollSaveTimer != null) window.clearTimeout(this.scrollSaveTimer);
    this.scrollSaveTimer = null;
    if (path && this.scrollerEl && !this.scrollRestorePending) {
      const top = this.scrollerEl.isConnected ? this.scrollerEl.scrollTop : this.lastScrollTop;
      writeNotepadScroll(this.app, path, top);
    }
  }

  private async restoreScroll(path: string, top: number, generation: number): Promise<void> {
    await this.waitForSectionToggles();
    const scroller = this.scrollerEl;
    const valid = () => generation === this.scrollRestoreGeneration && this.file?.path === path && scroller?.isConnected === true;
    if (!valid() || !scroller) return;
    const cursorHandle = this.savedCursor && this.sections.get(this.savedCursor.pageId);
    if (cursorHandle?.editor) {
      this.restoringCursor = true;
      try {
        if (!Platform.isMobile && this.app.workspace.getActiveViewOfType(NotepadView) === this) {
          cursorHandle.editor.view.dom.focus({ preventScroll: true });
        }
        this.restoreCursor(cursorHandle, cursorHandle.editor);
      } finally {
        this.restoringCursor = false;
      }
    }
    const restore = () => { if (valid()) scroller.scrollTop = top; };
    // Images and fonts can change page height after editors mount. Retry on
    // layout changes, bounded in time and cancelled by user intent.
    const observer = new ResizeObserver(restore);
    if (this.sectionsEl) observer.observe(this.sectionsEl);
    restore();
    window.requestAnimationFrame(restore);
    window.requestAnimationFrame(() => window.requestAnimationFrame(restore));
    window.setTimeout(() => {
      observer.disconnect();
      if (!valid()) return;
      restore();
      this.lastScrollTop = scroller.scrollTop;
      this.scrollRestorePending = false;
    }, 1500);
  }
  private sectionsEl: HTMLElement | null = null;
  private toolbarHost: HTMLElement | null = null;
  private toolbarEl: ToolbarElement | null = null;

  /** The page editor the user last focused — hotkey routing and the
   *  toolbar target it. */
  private focusedEditorValue: Editor | null = null;

  // ── Notepad-wide search ──
  private searchPanelEl: HTMLElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;
  private searchCountEl: HTMLElement | null = null;
  private searchMatches: NotepadSearchMatch[] = [];
  private searchIndex = 0;

  // ── Pages navigation sidebar (blog-style, hidden by default) ──
  private navEl: HTMLElement | null = null;
  private navListEl: HTMLElement | null = null;
  private navOpen = false;
  /** Guards the one-time default-open decision (open when the drawer
   *  fits); later resizes never override the user's own choice. */
  private navBooted = false;
  private navResize: ResizeObserver | null = null;
  /** Settler of the in-flight nav-flip scrollbar guard (see
   *  flipContentLayout); null when no flip is animating. */
  private flipSettle: (() => void) | null = null;
  /** Title signature the nav list currently renders (see
   *  navTitleSignature); the early exit for save-time refreshes. */
  private navTitles: string | null = null;

  // ── Comments (.um only: thread store + side panel) ──
  private commentsPanelEl: CommentsPanelElement | null = null;
  /** Phone tap-away scrim behind the sheet (created with the panel). */
  private commentsScrimEl: HTMLElement | null = null;
  /** Composer state of a brand-new thread (bubble-menu flow): the anchor
   *  mark is already set; the thread itself is created only when the first
   *  comment is saved. Cancel → the anchor is discarded. */
  private commentsComposer: { threadId: string; noteId: string } | null = null;
  /** Thread card the panel highlights (last jumped to). */
  private commentsActiveThreadId: string | null = null;
  /** Read cache over the notepad's thread store — the decoration hooks run
   *  on every editor transaction and must not re-parse the JSONL. */
  private threadsCache: CommentThread[] | null = null;

  // ── Drag & drop reorder ──
  private drag: {
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
    /** Phone long-press origin: a release before the 6px activation opens
     *  the page sheet instead of being a plain click. */
    phone?: boolean;
    /** Touch/pen origin: the only drags that edge-auto-scroll (design S6).
     *  Desktop pointer drags keep their exact positioning — tests and
     *  habits rely on the line hugging the pointer, no scroll fight. */
    touch?: boolean;
    /** Esc-canceled: the pointer is still down; its release must only
     *  swallow the fold toggle the release click would fire. */
    canceled?: boolean;
  } | null = null;
  private dropLineEl: HTMLElement | null = null;
  private suppressFoldToggle = false;

  /** Phone long-press on a collapsed row: the pending lift (timer + start
   *  point), armed by onRowPointerDown, discharged by beginRowDrag or
   *  canceled by movement / early release / pointercancel. */
  private longPress: {
    timer: number;
    id: string;
    x: number;
    y: number;
  } | null = null;
  /** Last pointer Y of the active drag — drives the edge auto-scroll loop. */
  private dragPointerY = 0;
  private dragAutoScrollFrame: number | null = null;

  // ── Phone: page sheet (⋯ menu), move mode ──
  private sheetEl: HTMLElement | null = null;
  private sheetScrimEl: HTMLElement | null = null;
  /** Page being repositioned via the sheet's "Move…" path: the row is
   *  lifted and the next tap on another row inserts after it. */
  private moveModeId: string | null = null;
  private moveChipEl: HTMLElement | null = null;

  // ── Mobile chrome (keyboard tracking, toolbar scroll shadows) ──
  private keyboardTracking: ReturnType<typeof createKeyboardTracking> | null =
    null;
  private navbarClearance: ReturnType<
    typeof createNavbarClearanceTracking
  > | null = null;
  private scrollShadowCleanup: (() => void) | null = null;

  private dirty = false;
  private saveTimer: number | null = null;
  private externalChangeTimer: number | null = null;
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
        hasUnsavedChanges: () =>
          this.notepad != null &&
          (this.notepad.dirtyNotes.size > 0 || this.notepad.structureChanged || this.dirty),
        host: detectNodeLockHost(),
        onDiag: (msg) => void logDiagEvent(this.app.vault, msg),
      });
    }
    return this.leaseValue;
  }

  /** The page editor the user last focused; hotkey routing and command
   *  patching target it (see main.ts routeToNoteView). */
  get focusedEditor(): Editor | null {
    if (this.focusedEditorValue?.isDestroyed) return null;
    return this.focusedEditorValue;
  }

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return NOTEPAD_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.file?.basename ?? "Notebook";
  }

  getIcon(): string {
    return UM_ICON_NAME;
  }

  canAcceptExtension(extension: string): boolean {
    return extension === "um";
  }

  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (this.file) addSpellcheckMenu(menu, this.app, this.file.path, NotepadView.readSpellcheck?.() ?? true, () => NotepadView.refreshSpellcheck?.());
    // Undo/redo for the section editor currently bound to the bottom toolbar
    // (owner decision in the mobile-editor-menu-dock design, IMPLEMENTATION.md
    // :20 — moved here from the mobile toolbar row). The menu is built at
    // open time, so canUndo/canRedo are always fresh.
    const editor = this.toolbarEl?.props.editor;
    if (Platform.isPhone && editor && !editor.isDestroyed) {
      menu.addItem((item) =>
        item
          .setTitle(textForLocale("Undo", "Отменить"))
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
        .setTitle(textForLocale("Search in notebook", "Поиск в блокноте"))
        .setIcon("search")
        .onClick(() => this.openNotepadSearch()),
    );
    menu.addItem((item) =>
      item
        .setTitle(textForLocale("Comments", "Комментарии"))
        .setIcon("message-square")
        .onClick(() => this.openCommentsPanel()),
    );
    menu.addItem((item) =>
      item
        .setTitle("Export as website")
        .setIcon("globe")
        .onClick(() => NotepadView.onExportRequested?.(this)),
    );
    menu.addItem((item) =>
      item
        .setTitle(textForLocale("New page", "Новая страница"))
        .setIcon("plus")
        .onClick(() => this.addNote()),
    );
  }

  public updateSpellcheck(): void {
    if (!this.file) return;
    const enabled = readSpellcheckOverride(this.app, this.file.path) ?? (NotepadView.readSpellcheck?.() ?? true);
    for (const section of this.sections.values()) if (section.editor?.view) applySpellcheck(section.editor, enabled);
  }

  /** The notepad for export features: live page editors are flushed into
   *  the in-memory model first (fresher than disk by up to the autosave
   *  delay), mirroring NoteView.getDocForExport. Nothing is written to
   *  disk. Null when the view has no notepad open. */
  public getNotepadForExport(): UmNotepad | null {
    if (!this.notepad) return null;
    this.fixBlockIdConflicts("export");
    for (const handle of this.sections.values()) {
      this.flushSectionToNotepad(handle);
    }
    return this.notepad;
  }

  /** Hotkey routing into the focused page's editor (see main.ts and
   *  tools/isPressedCommand). Returns false when the event was consumed. */
  handleEditorShortcut(event: KeyboardEvent): false | undefined {
    if (this.app.workspace.getActiveViewOfType(NotepadView) !== this) return;
    if (isForwardedShortcut(event)) return;
    if (dispatchingEditorShortcut) return;
    const editor = this.focusedEditorValue;
    if (!editor) return;

    // Find owns Mod+F (opens the notepad-wide search).
    if (
      event.code === "KeyF" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.openNotepadSearch();
      return false;
    }

    // Mod+K opens the link layer: re-dispatch a Latin-keyed synthetic event
    // so the bubble menu's layout-dependent check works on any layout.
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

    const shortcut = matchPressedCommand(event, editor.registeredShortcuts);
    if (!shortcut) return;

    event.preventDefault();
    event.stopPropagation();
    dispatchingEditorShortcut = true;
    try {
      const reDispatch = nameToKeyboardEvent(shortcut);
      if (reDispatch) {
        markForwardedShortcut(reDispatch);
        editor.view.someProp("handleKeyDown", (f) =>
          f(editor.view, reDispatch),
        );
      }
    } finally {
      dispatchingEditorShortcut = false;
    }
    return false;
  }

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

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("notepad-view-container");
    this.registerDomEvent(this.contentEl, "keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || !this.searchPanelEl) return;
      if (Array.from(document.querySelectorAll<HTMLElement>(".modal-container"))
        .some((modal) => modal.getClientRects().length > 0)) return;
      if (this.contentEl.querySelector(".is-dragging")) return;
      if (this.drag || this.sheetEl || this.moveModeId || this.commentsScrimEl) return;
      if (this.app.workspace.getActiveViewOfType(NotepadView) !== this) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.closest(".ProseMirror")) return;
      event.preventDefault();
      event.stopPropagation();
      this.closeNotepadSearch();
      this.focusSearchEditor();
    }, true);
    // Mirrors NoteView: the CSS uses the class to scope desktop-only rules
    // (e.g. the fixed page column) away from phones/tablets.
    if (Platform.isMobile) {
      this.contentEl.addClass("is-mobile");
      if (Platform.isPhone) this.contentEl.addClass("is-phone");
    }

    this.toolbarHost = this.contentEl.createDiv("notepad-toolbar-host");
    // Blog-style pages navigation drawer (hidden by default, ☰ toggle).
    this.buildNavSidebar();

    this.scrollerEl = this.contentEl.createDiv("notepad-scroller");
    this.sectionsEl = this.scrollerEl.createDiv("notepad-sections");
    this.scrollerEl.addEventListener("scroll", () => {
      if (this.scrollRestorePending) return;
      this.lastScrollTop = this.scrollerEl?.scrollTop ?? this.lastScrollTop;
      if (this.scrollSaveTimer != null) window.clearTimeout(this.scrollSaveTimer);
      this.scrollSaveTimer = window.setTimeout(() => this.saveScroll(), 150);
    });
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"] as const) {
      this.contentEl.addEventListener(event, () => {
        if (this.scrollRestorePending) this.cancelScrollRestore();
      }, { passive: true, capture: true });
    }


    // Overlay case (the column does not fit beside the drawer, and mobile):
    // a click on the content dismisses the open drawer — there the drawer
    // covers the column. Capture phase, so an editor-internal stopPropagation
    // cannot suppress the dismissal.
    this.scrollerEl.addEventListener(
      "click",
      () => {
        if (this.navOpen && !this.navFits())
          this.setNavOpen(false, { animate: true });
      },
      true,
    );

    if (Platform.isMobile) {
      // The soft keyboard drives the bottom toolbar's visibility (phones).
      this.keyboardTracking = createKeyboardTracking(this.contentEl);
      if (Platform.isPhone) {
        // Obsidian's floating navbar overlays the toolbar while raised; keep
        // the reserved clearance equal to its real box (navbarClearance.ts).
        // Phone-only: the navbar and the dock clearance consumer are phone UI.
        this.navbarClearance?.dispose();
        this.navbarClearance = createNavbarClearanceTracking(this.contentEl);
      }
      // Fade edges of the horizontally scrolling toolbar / selection bars.
      this.scrollShadowCleanup = setupScrollShadows(this.contentEl);
    }

    // The bubble-bar «Comment» button announces through a DOM event (the
    // bar cannot reach the view directly — it only knows its editor).
    this.contentEl.addEventListener("inscriptum-request-comment", () =>
      this.requestComment(),
    );

    if (Platform.isPhone) {
      // Drawer entry is the page sheet's "All pages" item (design principle
      // 01: no floating ☰) — the scrim doubles as the tap-away dismissor.
      const scrim = this.contentEl.createDiv("notepad-nav-scrim");
      scrim.addEventListener("click", () =>
        this.setNavOpen(false, { animate: true }),
      );
      // Horizontal table scrolls (design S8): the first scroll retires the
      // hint; every scroll refreshes the edge fades.
      this.scrollerEl.addEventListener("scroll", (event) => {
        const wrapper = (event.target as HTMLElement | null)?.closest?.(
          ".table-wrapper",
        );
        if (wrapper) this.onTableWrapperScrolled(wrapper);
      }, true);
      // Rotations resize the page column — table fades must re-measure.
      this.registerDomEvent(window, "resize", () => {
        for (const handle of this.sections.values())
          this.syncPhoneTableWrappers(handle);
      });
      // Move mode ("Move…" in the page sheet): a tap on another row lands
      // the lifted page after it. Capture phase — the tap must not reach
      // the row's own fold toggle.
      this.sectionsEl.addEventListener(
        "click",
        (event) => this.onMoveModeClick(event),
        true,
      );
    }

    // The boot decision must see the real view width; the observer's
    // initial callback re-runs it after the view is laid out (a 0-width
    // container at onOpen would measure wrong).
    this.navResize = new ResizeObserver(() => this.updateNavMode());
    this.navResize.observe(this.contentEl);
    this.updateNavMode();

    // Watch for external modifications (git sync etc.) — same contract as
    // NoteView, with a fingerprint instead of a raw string diff. The lock
    // protocol's own sidecar files are plugin service files, never foreign
    // document writes.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (isInsumSidecarPath(file.path)) return;
        if (file === this.file) this.onFileMaybeExternallyChanged();
      }),
    );
    // A rename with unsaved changes must move the dirty lease to the new
    // name right away (the CLI writes the renamed path — PR #26 review).
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        const current = this.file;
        if (!current) return;
        const isCurrentFile = file === current;
        const oldCurrentPath = this.scrollPath;
        const newCurrentPath = isCurrentFile ? file.path
          : oldCurrentPath?.startsWith(oldPath + "/")
            ? file.path + oldCurrentPath.slice(oldPath.length)
            : null;
        if (oldCurrentPath && newCurrentPath && oldCurrentPath !== newCurrentPath) {
          moveNotepadScrollState(this.app, oldCurrentPath, newCurrentPath);
          this.scrollPath = newCurrentPath;
          if (this.savedCursor) writeNotepadCursor(this.app, this.scrollPath, this.savedCursor);
          if (!this.scrollRestorePending) writeNotepadScroll(this.app, this.scrollPath, this.scrollerEl?.scrollTop ?? this.lastScrollTop);
        }
        if (isCurrentFile) void this.lease.sync();
      }),
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", async (leaf) => {
        if (leaf?.view !== this) await this.flushSave("leaf-blur");
      }),
    );
  }

  async onLoadFile(file: TFile): Promise<void> {
    const generation = ++this.scrollRestoreGeneration;
    this.scrollPath = file.path;
    this.savedCursor = readNotepadCursor(this.app, file.path);
    this.scrollRestorePending = true;
    const scrollTop = readNotepadScroll(this.app, file.path) ?? 0;
    this.lastScrollTop = scrollTop;
    this.destroyAllSections();
    // The leaf is switching files: the panel, the thread cache and any
    // pending composer belong to the previous file — a stale cache would
    // leak its threads into the new file's comments.jsonl on the first
    // mutation, and the composer's anchor is unreachable from here.
    this.closeCommentsPanel();
    this.threadsCache = null;
    const notepad = await this.readNotepadWithRetries(file);
    if (notepad == null) {
      this.cancelScrollRestore();
      this.renderUnreadableFileState(file);
      return;
    }
    this.notepad = notepad;
    notepad.savedFingerprint = await umFingerprint(this.app.vault, file);
    // Expansion state comes from the manifest (`expanded` per note); notes
    // without the flag start collapsed (spec section 14).
    this.render();
    void this.restoreScroll(file.path, scrollTop, generation);
  }

  wikiPages(): { id: string; title: string; order: number }[] {
    return this.notepad?.notes().map((note) => ({
      id: note.id,
      title: note.title || textForLocale("Page", "Страница"),
      order: note.order,
    })) ?? [];
  }

  async openWikiPage(id: string): Promise<boolean> {
    const notepad = this.notepad;
    if (!notepad?.note(id) || !this.sections.has(id) || !notepad.isNoteOpenable(id)) return false;
    this.cancelScrollRestore();
    for (let i = 0; this.pendingCollapses.has(id) && i < 100; i++) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
    }
    if (this.pendingCollapses.has(id) || this.notepad !== notepad || !notepad.note(id)) return false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const section = this.sections.get(id);
      if (!section || this.notepad !== notepad || !notepad.note(id)) return false;
      await this.expandSection(id, { focus: false, autofocus: false, morph: false });
      for (let i = 0; this.pendingExpansions.has(id) && i < 100; i++) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
      }
      if (this.sections.get(id) === section) break;
    }
    const handle = this.sections.get(id);
    if (this.notepad !== notepad || !notepad.note(id) || !handle?.editor) return false;
    handle.root.scrollIntoView({ block: "start" });
    return true;
  }

  async onUnloadFile(_file: TFile): Promise<void> {
    this.saveScroll(_file.path);
    this.scrollPath = null;
    this.cancelScrollRestore();
    // BEFORE the flush: a pending composer owns an anchor mark with no
    // thread — discarding it here lifts the mark from the still-active
    // notepad, so the removal rides this file's own save. Canceling after
    // the next file's load started would strip the old in-memory notepad
    // that is never written again — a phantom highlight left on disk.
    this.closeCommentsPanel();
    await this.flushSave("unload-file");
    await this.lease.releaseForClose();
    this.destroyAllSections();
  }

  async onClose(): Promise<void> {
    this.saveScroll();
    this.scrollPath = null;
    this.cancelScrollRestore();
    // Before the final flush: a pending composer's anchor removal must ride
    // the last save, not a scheduled autosave that can no longer fire.
    this.closeCommentsPanel();
    await this.flushSave("close");
    await this.lease.releaseForClose();
    this.navResize?.disconnect();
    this.navResize = null;
    this.keyboardTracking?.dispose();
    this.keyboardTracking = null;
    this.navbarClearance?.dispose();
    this.navbarClearance = null;
    this.scrollShadowCleanup?.();
    this.scrollShadowCleanup = null;
    this.closeSheet();
    this.exitMoveMode();
    this.threadsCache = null;
    this.destroyAllSections();
    this.contentEl.empty();
    this.notepad?.destroy();
    this.notepad = null;
  }

  // ── Loading ──

  private async readNotepadWithRetries(
    file: TFile,
    attempts = 3,
    delayMs = 400,
  ): Promise<UmNotepad | null> {
    for (let i = 0; i < attempts; i++) {
      try {
        return await readUmFile(file, this.app.vault);
      } catch (err) {
        if (err instanceof UmError) {
          // A container that fails manifest validation stays broken —
          // retrying cannot fix it.
          console.error(`Failed to open notepad "${file.path}":`, err);
          return null;
        }
        console.error(
          `Failed to read notepad "${file.path}" (attempt ${i + 1}/${attempts}):`,
          err,
        );
        if (i < attempts - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, delayMs));
        }
      }
    }
    return null;
  }

  private renderUnreadableFileState(file: TFile): void {
    this.contentEl.empty();
    const box = this.contentEl.createDiv({ cls: "inscriptum-unreadable-note" });
    box.createEl("p", {
      cls: "inscriptum-unreadable-note-title",
      text: textForLocale("This notebook could not be opened.", "Не удалось открыть блокнот."),
    });
    box.createEl("p", {
      text:
        `The file "${file.path}" is not a valid UM container. ` +
        "Nothing was loaded or saved — the file on disk was not modified.",
    });
  }

  // ── Rendering ──

  private render(): void {
    if (!this.notepad || !this.sectionsEl) return;
    // The rebuild orphans both overlays' targets.
    this.closeSheet();
    this.exitMoveMode();
    // Keep unsaved editor content before tearing the sections down.
    for (const handle of this.sections.values()) {
      this.flushSectionToNotepad(handle);
    }
    this.destroyAllSections();
    this.sectionsEl.empty();

    for (const descriptor of this.notepad.notes()) {
      this.sectionsEl.appendChild(
        this.buildSection(
          descriptor.id,
          descriptor.title ?? "",
          descriptor.order,
        ),
      );
    }
    // Per-section controls cover add-after everywhere; this row closes the
    // list so the end of the notepad is always a one-click add. Shown even
    // when pages exist — the owner's call (2026-09-27); the empty-notepad
    // dead-end guard is just its first use.
    this.sectionsEl.appendChild(this.buildAddNoteRow());

    // Re-expand notes marked expanded in the manifest (state survives
    // reloads and moves with the file). The title page is the exception
    // (spec 9.1): it is always expanded, whatever the manifest says — and
    // pages this editor cannot open never mount an editor at all.
    for (const descriptor of this.notepad.notes()) {
      if (!this.notepad.isNoteOpenable(descriptor.id)) continue;
      if (descriptor.order === 0 || this.notepad.isExpanded(descriptor.id)) {
        // Restoring persisted state on load: no morph — the sections are
        // not painted yet, and the view's scroll restore must see the
        // final layout, not a morph in flight.
        void this.expandSection(descriptor.id, { focus: false, autofocus: false, morph: false });
      }
    }
    this.rebuildNavList();
  }

  private buildSection(id: string, title: string, order: number): HTMLElement {
    const root = createDiv("notepad-section");
    // The title page (order 0) is the fixed cover: no fold chevron, no
    // duplicate/delete, no left frame rule. Pages this editor cannot
    // interpret (newer schema version, unknown family, failed migration)
    // show a notice instead of content and are preserved verbatim.
    const isTitlePage = order === 0;
    const schemaState = this.notepad?.noteSchemaState(id);
    const isUnsupported =
      schemaState != null && schemaState.kind !== "openable";
    if (isTitlePage) root.addClass("is-title");
    if (isUnsupported) root.addClass("is-unsupported");

    // Left margin: the fold chevron for foldable pages. The page order
    // number lives on the right edge instead (folded: the title line's end;
    // expanded: the page's bottom-right corner) — CSS positions it against
    // the section root. On phones the margin doubles as the page header
    // (fold left, ⋯ right — design S2); the drawer/search entry lives in
    // the ⋯ sheet, so no floating ☰ exists there.
    const margin = root.createDiv("notepad-section-margin");
    const orderLabel = root.createDiv("notepad-section-order");
    if (order > 0) orderLabel.setText(String(order));
    if (!isTitlePage && !isUnsupported) {
      const gutter = createEl("button", { cls: "notepad-section-gutter" });
      gutter.setAttribute("aria-label", textForLocale("Toggle page", "Развернуть или свернуть страницу"));
      gutter.appendChild(chevronSvg());
      // Click toggles the fold; a pointer drag reorders the page.
      gutter.addEventListener("click", () => {
        if (this.suppressFoldToggle) {
          this.suppressFoldToggle = false;
          return;
        }
        this.toggleSection(id);
      });
      if (!Platform.isPhone) {
        // Desktop drags from the gutter; phones lift the row with a
        // long-press anywhere on it (design S6) — a touch drag from the
        // gutter would fight the scroller's own gesture.
        gutter.addEventListener("pointerdown", (event) =>
          this.onGutterPointerDown(event, id),
        );
      }
      margin.appendChild(gutter);
      if (Platform.isPhone) {
        // The ⋯ opens the page sheet (design S3): navigation at the top,
        // then the page actions, delete last (red, confirm + undo).
        const menuBtn = createEl("button", { cls: "notepad-section-menubtn" });
        menuBtn.setAttribute("aria-label", "Page menu");
        setIcon(menuBtn, "more-horizontal");
        menuBtn.addEventListener("click", () => this.openPageSheet(id));
        margin.appendChild(menuBtn);
      }
    }

    if (Platform.isPhone && (isTitlePage || isUnsupported)) {
      const menuBtn = createEl("button", { cls: "notepad-section-menubtn" });
      menuBtn.setAttribute("aria-label", "Page menu");
      setIcon(menuBtn, "more-horizontal");
      menuBtn.addEventListener("click", () => this.openPageSheet(id));
      margin.appendChild(menuBtn);
    }

    const body = root.createDiv("notepad-section-body");
    const content = body.createDiv("notepad-section-content");

    const controls = body.createDiv("notepad-section-controls");
    if (!isTitlePage) {
      const addBtn = createEl("button", { cls: "notepad-section-control" });
      addBtn.setAttribute("aria-label", textForLocale("New page after", "Новая страница после"));
      setIcon(addBtn, "plus");
      addBtn.addEventListener("click", () => this.addNoteAfter(id));
      controls.appendChild(addBtn);
      if (!isUnsupported) {
        const copyBtn = createEl("button", { cls: "notepad-section-control" });
        copyBtn.setAttribute("aria-label", textForLocale("Duplicate page", "Дублировать страницу"));
        setIcon(copyBtn, "copy");
        copyBtn.addEventListener("click", () => this.duplicateNote(id));
        controls.appendChild(copyBtn);
      }
    }

    if (!Platform.isPhone) {
      const menuBtn = createEl("button", { cls: "notepad-section-control" });
      menuBtn.setAttribute("aria-label", "Page menu");
      menuBtn.setAttribute("aria-haspopup", "menu");
      setIcon(menuBtn, "more-horizontal");
      menuBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.openPageMenu(id, menuBtn);
      });
      controls.appendChild(menuBtn);
    }

    const handle: SectionHandle = {
      id,
      root,
      body,
      content,
      noteEl: null,
      editor: null,
      editorRef: { current: null },
      bubbleEls: [],
      tableBubbleEl: null,
      mobileDock: null,
      mobileBars: null,
      folds: null,
      morphAnim: null,
      morphFade: null,
    };
    this.sections.set(id, handle);

    if (isUnsupported) {
      this.renderUnsupportedNotice(handle, schemaState);
    } else if (!isTitlePage) {
      // The title page is always expanded — its content is built by
      // expandSection right away; no collapsed row exists for it.
      this.renderCollapsedTitle(handle, title);
    }
    return root;
  }

  /** The notice replacing a page this editor cannot open (spec 8.6.2). */
  private renderUnsupportedNotice(
    handle: SectionHandle,
    state: NonNullable<ReturnType<UmNotepad["noteSchemaState"]>>,
  ): void {
    handle.content.empty();
    const box = handle.content.createDiv("notepad-section-unsupported");
    const title = box.createDiv("notepad-section-unsupported-title");
    const text = box.createDiv("notepad-section-unsupported-text");
    if (state.kind === "invalid") {
      title.setText("This page could not be converted for editing");
      text.setText("Its content is kept unchanged in the file.");
    } else {
      title.setText("This page was created in a newer version");
      text.setText(
        "Update inscriptum to open and edit it. The content is kept unchanged in the file.",
      );
    }
  }

  /** The one-line collapsed representation: the note title, or a muted
   *  placeholder when empty. The only click action is expanding — renaming
   *  happens by editing the page's first line (the title source of truth,
   *  um-title-sync); a dedicated rename control was removed (owner's call,
   *  2026-09-27). */
  private renderCollapsedTitle(handle: SectionHandle, title: string): void {
    handle.content.empty();
    const row = handle.content.createDiv("notepad-section-collapsed");
    const label = row.createDiv("notepad-section-title");
    const text = label.createSpan("notepad-section-title-text");
    if (title.trim().length > 0) {
      text.setText(title);
    } else {
      label.addClass("is-empty");
      text.setText(textForLocale("Page", "Страница"));
    }
    // A printed-contents line: dotted leader, then a quiet meta — the page's
    // last-update time first, word count second. The invariant date anchors
    // the line's start (and aligns into a column across rows, tabular
    // figures); the variable-width count hangs at the tail. The time rides
    // the app's locale (moment L LT); pages never edited by a tracking
    // build fall back to the container file's mtime, and the exact
    // timestamp rides the tooltip.
    row.createDiv("notepad-section-tocleader");
    const words = this.countNoteWords(handle.id);
    const meta: string[] = [];
    const modifiedAt =
      this.notepad?.note(handle.id)?.modifiedAt ?? this.file?.stat.mtime;
    if (modifiedAt != null) {
      meta.push(formatPageDate(modifiedAt, "L LT"));
    }
    meta.push(formatPageWordCount(words));
    const metaEl = row.createSpan({
      cls: "notepad-section-meta",
      text: meta.join(" · "),
    });
    if (modifiedAt != null) {
      // The tooltip carries the exact stamp with seconds — some locales'
      // LLLL already embeds the time, so a composed format would double it.
      metaEl.setAttr("title", formatPageDate(modifiedAt, "YYYY-MM-DD HH:mm:ss"));
    }
    row.addEventListener("click", () => {
      if (this.suppressFoldToggle) {
        this.suppressFoldToggle = false;
        return;
      }
      this.toggleSection(handle.id, { expand: true });
    });
    if (Platform.isPhone) {
      // The phone's row gesture (design S3 + S6 unified): holding the row
      // for LONG_PRESS_MS discharges into whichever the finger does next —
      // moving reorders (lift + drop line), releasing without moving opens
      // the page sheet. A plain quick tap stays an expand.
      row.addEventListener("pointerdown", (event) =>
        this.onRowPointerDown(event, handle.id),
      );
      // Kill the iOS long-press callout / selection, which would otherwise
      // race the hold (some WebViews fire contextmenu despite the CSS
      // -webkit-touch-callout: none).
      row.addEventListener("contextmenu", (event) => event.preventDefault());
    }
  }

  /** Rough word count of the page's stored JSON (text nodes only) — the
   *  folded row shows it as its TOC meta. Whitespace-split tokens: close
   *  enough for a quiet row label, cheap enough to run on every fold. */
  private countNoteWords(id: string): number {
    return countPageWords(this.notepad?.noteContent(id) ?? null);
  }

  /** Re-render the collapsed title text after inline editing. */
  private renderSectionTitleOnly(handle: SectionHandle): void {
    if (this.notepad?.isExpanded(handle.id)) return;
    const descriptor = this.notepad?.note(handle.id);
    this.renderCollapsedTitle(handle, descriptor?.title ?? "");
  }

  /** Non-interactive header row for the title page when its editor could
   *  not be created: no fold toggle, no rename — just the title text. */
  private renderStaticTitleRow(handle: SectionHandle): void {
    handle.content.empty();
    const descriptor = this.notepad?.note(handle.id);
    const title = descriptor?.title ?? "";
    const row = handle.content.createDiv("notepad-section-collapsed is-static");
    const label = row.createDiv("notepad-section-title");
    const text = label.createSpan("notepad-section-title-text");
    if (title.trim().length > 0) {
      text.setText(title);
    } else {
      label.addClass("is-empty");
      text.setText(textForLocale("Page", "Страница"));
    }
  }

  private buildAddNoteRow(): HTMLElement {
    const row = createEl("button", { cls: "notepad-add-note" });
    row.setText(textForLocale("New page", "Новая страница"));
    row.addEventListener("click", () => this.addNote());
    return row;
  }

  // ── Expand / collapse ──

  // ── Fold morph (row ↔ page) ──
  // The morph is Notion's: the row keeps its height while the page builds,
  // then the frame grows to the page's natural height and the new content
  // fades in. Height is driven by WAAPI because the page mounts lazily —
  // the editor builds after an await, and a CSS-only transition would
  // animate an empty body. Chrome (frame, margins, gutter) rides along via
  // CSS transitions timed by --ins-morph.
  private static readonly FOLD_MORPH_MS = 280;

  private prefersReducedMotion(): boolean {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Cancel an in-flight morph and release the body's pin. */
  private clearFoldMorph(handle: SectionHandle): void {
    handle.morphAnim?.cancel();
    handle.morphAnim = null;
    this.releaseHiddenContent(handle);
    handle.body.setCssProps({
      "--fold-pin-height": "",
      "--fold-pin-overflow": "",
    });
  }

  /** End the dissolve phase and give the content its natural opacity back.
   *  All in the same frame as the reveal animation starts, so nothing
   *  flashes in between. */
  private releaseHiddenContent(handle: SectionHandle): void {
    const fade = handle.morphFade;
    handle.morphFade = null;
    if (fade) {
      // Jump a still-running dissolve to its end before cancelling: the
      // reveal must start from fully hidden, never from a half-faded row.
      try {
        if (fade.playState === "running") fade.finish();
      } catch {
        /* already finished or cancelled */
      }
      fade.cancel();
    }
  }

  /** Phase one of the morph: dissolve whatever the body shows (the folded
   *  row when expanding, the page when folding) while the other state is
   *  being built. The DOM swap then happens invisibly — the eye never sees
   *  the row's 15px title restyle into the page's h1, which is the "step"
   *  a plain swap produces. */
  private hideFoldContent(handle: SectionHandle): Animation {
    handle.morphFade?.cancel();
    const fade = handle.content.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: 110, easing: "ease-out", fill: "forwards" },
    );
    handle.morphFade = fade;
    return fade;
  }

  /** Pin the body at its current height so the DOM swap (row → editor)
   *  doesn't jump while the editor builds. Returns the pinned height, or
   *  0 when motion is reduced (no pin, no morph). */
  private pinFoldMorph(handle: SectionHandle): number {
    this.clearFoldMorph(handle);
    const fromH = handle.body.offsetHeight;
    if (this.prefersReducedMotion()) return 0;
    // `clip`, not `hidden`: hidden still makes the body a scroll container,
    // so a scroll-into-view during the build (editor autofocus, focus) lands
    // on the body itself — the morph then reveals a pre-scrolled page and
    // the unpin resets the scroll, snapping the content down. Clip just
    // clips: nothing can scroll the pin.
    handle.body.setCssProps({
      "--fold-pin-height": `${fromH}px`,
      "--fold-pin-overflow": CSS.supports("overflow", "clip")
        ? "clip"
        : "hidden",
    });
    return fromH;
  }

  /** Phase two of the morph: animate the pinned body to its natural height
   *  while the swapped-in content fades in, rising slightly into the growing
   *  frame. `fromH === 0` (reduced motion) skips straight to natural. */
  private playFoldMorph(handle: SectionHandle, fromH: number): void {
    const body = handle.body;
    this.releaseHiddenContent(handle);
    if (fromH === 0) return;
    // Unpin (the var falls back to natural height) to measure the target.
    body.setCssProps({ "--fold-pin-height": "" });
    const toH = body.offsetHeight;
    if (toH === fromH) {
      this.clearFoldMorph(handle);
      return;
    }
    body.setCssProps({ "--fold-pin-height": `${fromH}px` });
    const anim = body.animate(
      [{ height: `${fromH}px` }, { height: `${toH}px` }],
      {
        duration: NotepadView.FOLD_MORPH_MS,
        easing: "cubic-bezier(0.25, 0.8, 0.25, 1)",
      },
    );
    // The swapped-in content rises into the growing frame as it fades —
    // starting from fully hidden, so no intermediate state of the two
    // text styles is ever visible at full opacity.
    handle.content.animate(
      [
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: NotepadView.FOLD_MORPH_MS, easing: "ease-out" },
    );
    handle.morphAnim = anim;
    const finishMorph = () => {
      if (handle.morphAnim !== anim) return;
      // Release the pin; if the natural height has drifted from the
      // measured target (an asset landed late anyway), glide the
      // difference instead of letting the unpin snap.
      body.setCssProps({ "--fold-pin-height": "" });
      const natural = body.getBoundingClientRect().height;
      if (Math.abs(natural - toH) <= 0.5) {
        this.clearFoldMorph(handle);
        return;
      }
      body.setCssProps({ "--fold-pin-height": `${toH}px` });
      const corr = body.animate(
        [{ height: `${toH}px` }, { height: `${natural}px` }],
        { duration: 120, easing: "ease-out" },
      );
      handle.morphAnim = corr;
      corr.finished
        .then(() => {
          if (handle.morphAnim === corr) this.clearFoldMorph(handle);
        })
        .catch(() => this.clearFoldMorph(handle));
      window.setTimeout(() => {
        if (handle.morphAnim === corr) this.clearFoldMorph(handle);
      }, 500);
    };
    anim.finished.then(finishMorph).catch(() => {
      /* cancelled — a newer morph owns the body */
    });
    // Hidden panes freeze WAAPI: never let the pin outlive the morph by
    // more than a grace period — the fold then completes without the
    // animation instead of never (same reasoning as the collapse race).
    window.setTimeout(finishMorph, NotepadView.FOLD_MORPH_MS + 400);
  }

  /** Resolve once the section's height-affecting assets are laid out:
   *  image decode and font swap. Capped — a slow asset delays the unfold
   *  by at most the cap (the row stays dissolved on the pinned frame),
   *  and the corrective settle absorbs whatever still lands late. */
  private async settleSectionAssets(handle: SectionHandle): Promise<void> {
    const body = handle.body;
    const waits: Promise<void>[] = [];
    if (document.fonts?.status !== "loaded") {
      waits.push(document.fonts.ready.then(() => undefined));
    }
    for (const img of Array.from(body.querySelectorAll("img"))) {
      if (img.complete) continue;
      waits.push(
        new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        }),
      );
    }
    if (!waits.length) return;
    await Promise.race([
      Promise.all(waits),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
    ]);
  }

  /** Fold layout transitions (margins) must not run while a caller measures
   *  scroll targets — a mid-transition margin skews the math by up to the
   *  rhythm delta. Kill them for one morph duration, then restore. */
  private settleFoldLayout(): void {
    this.contentEl.addClass("is-jumping");
    window.setTimeout(
      () => this.contentEl.removeClass("is-jumping"),
      NotepadView.FOLD_MORPH_MS + 70,
    );
  }

  private toggleSection(id: string, opts?: { expand?: boolean }): void {
    // The title page is the fixed cover: never folded, never expanded by
    // the fold toggle (spec 9.1).
    const descriptor = this.notepad?.note(id);
    if (!descriptor || descriptor.order === 0) return;
    const isFolded = !this.notepad?.isExpanded(id);
    if (!isFolded && opts?.expand === true) return; // already expanded
    // Mid-morph pages ignore the toggle: the collapse's dissolve phase and
    // the expand's build phase each own the section exclusively.
    if (this.pendingCollapses.has(id)) return;
    if (isFolded) void this.expandSection(id, { focus: true });
    else void this.collapseSection(id);
  }

  private async expandSection(
    id: string,
    opts?: { focus?: boolean; autofocus?: boolean; morph?: boolean },
  ): Promise<void> {
    const notepad = this.notepad;
    const handle = this.sections.get(id);
    if (!notepad || !handle) return;
    // Pages this editor cannot interpret (newer version, unknown family,
    // failed migration) show a notice instead of an editor (spec 8.6.2).
    if (!notepad.isNoteOpenable(id)) return;
    const content = notepad.noteContent(id);
    if (content == null) return;
    // Already expanded (or expansion in flight) — nothing to build.
    // Also stand down while a collapse is dissolving this page.
    if (
      handle.editor != null ||
      this.pendingExpansions.has(id) ||
      this.pendingCollapses.has(id)
    ) {
      notepad.setExpanded(id, true);
      this.scheduleSave();
      if (opts?.focus) handle.editor?.view.focus();
      return;
    }

    this.pendingExpansions.add(id);
    try {
      notepad.setExpanded(id, true);
      this.scheduleSave();
      // Pin the row height BEFORE the class flip so the swap below doesn't
      // jump; the editor builds behind the pin, then the frame unfolds.
      const morphH = opts?.morph === false ? 0 : this.pinFoldMorph(handle);
      // On a morph the flip is deferred to the morph start: the chrome and
      // rhythm transitions must begin in the same frame as the height
      // animation, or a slow-building page shows the neighbors' margin
      // slide finishing visibly before the fold starts (a two-phase move).
      if (morphH === 0) handle.root.addClass("is-expanded");

      const noteEl = makeNoteElement();
      noteEl.addClass("notepad-note-host");
      handle.noteEl = noteEl;
      if (morphH === 0) {
        // Reduced motion, or a measured jump (nav): swap immediately.
        handle.content.empty();
        handle.content.appendChild(noteEl);
      } else {
        // The folded row stays on screen while the page builds (the click
        // feels instant) and dissolves underneath it; the page then fades
        // in rising into the unfolding frame. Swapping the DOM while the
        // body is visually empty is what removes the restyle "step".
        this.hideFoldContent(handle);
        handle.content.appendChild(noteEl);
      }

      const editor = await this.createEditorForSection(handle, content, {
        // No editor autofocus while morphing: PM's scroll-to-selection at
        // creation must not scroll anything while the body is pinned (the
        // real focus is applied after the morph via opts.focus). Unpinned
        // mounts keep the caller's autofocus (background mounts pass false).
        autofocus: morphH !== 0 ? false : opts?.autofocus,
      });
      if (editor == null) {
        handle.noteEl = null;
        noteEl.remove();
        this.clearFoldMorph(handle);
        if (notepad.note(handle.id)?.order === 0) {
          // The title page never folds (spec 9.1): keep the section open
          // and show a static header row instead of the collapsed title.
          this.renderStaticTitleRow(handle);
          return;
        }
        // The editor container never rendered — fold the section back
        // instead of showing a dead body.
        handle.root.removeClass("is-expanded");
        notepad.setExpanded(id, false);
        this.scheduleSave();
        this.renderSectionTitleOnly(handle);
        return;
      }
      handle.editor = editor;
      if (opts?.focus) this.restoreCursor(handle, editor);
      // The row has dissolved — swap it out unseen, then unfold the page.
      handle.content
        .querySelector<HTMLElement>(":scope > .notepad-section-collapsed")
        ?.remove();
      if (morphH !== 0) {
        // A page whose images decode (or fonts swap) after the height
        // target is measured lands the morph on a stale frame — the pin
        // release then snaps. Wait, capped, for the height-affecting
        // assets; the corrective settle in playFoldMorph absorbs what
        // still lands late.
        await this.settleSectionAssets(handle);
      }
      handle.root.addClass("is-expanded");
      this.playFoldMorph(handle, morphH);
      if (opts?.focus) {
        // Focus only after the morph settles: an immediate focus() can
        // scroll the still-animating body (overflow clip) and kill the
        // motion — same reasoning as jumpToPage's delayed focus.
        if (morphH === 0) editor.view.focus();
        else
          window.setTimeout(() => {
            if (!editor.isDestroyed) editor.view.focus();
          }, NotepadView.FOLD_MORPH_MS + 20);
      }
    } finally {
      this.pendingExpansions.delete(id);
    }
  }

  private async collapseSection(
    id: string,
    opts?: { morph?: boolean },
  ): Promise<void> {
    const handle = this.sections.get(id);
    if (!handle || this.notepad?.isExpanded(id) !== true) return;
    // A collapse is two phases now (dissolve, then fold) — a second toggle
    // while the page is dissolving must not tear it down twice.
    if (this.pendingCollapses.has(id) || this.pendingExpansions.has(id)) return;
    this.pendingCollapses.add(id);
    try {
      // Pin the page height before tearing it down so the swap to the row
      // animates instead of snapping (0 = reduced motion, no morph).
      const morphH = opts?.morph === false ? 0 : this.pinFoldMorph(handle);
      if (morphH !== 0) {
        // Phase one: dissolve the page BEFORE teardown — the eye sees the
        // text fade away, then the frame folds shut around the row fading
        // back in. The editor stays alive during the 110ms fade. The race
        // guards frozen animations (hidden pane: WAAPI never advances) —
        // the fold then completes without the dissolve, not never.
        const fade = this.hideFoldContent(handle);
        await Promise.race([
          fade.finished.catch(() => {}),
          new Promise<void>((resolve) =>
            window.setTimeout(resolve, NotepadView.FOLD_MORPH_MS),
          ),
        ]);
      }
      // The dissolve wait races the view's teardown (which nulls
      // this.notepad) and rebuilds (which replaces the section's handle) —
      // a stale collapse must not write the model or fold a page it no
      // longer owns. The user's toggle is dropped; the rebuilt section is
      // consistent with the untouched model.
      if (this.notepad == null || this.sections.get(id) !== handle) return;
      // The editor dies below and the write-path net only sees live
      // editors — run the block-id net on THIS page before its content is
      // flushed, or a defect present at collapse time would reach the disk
      // unrepaired (the collapse is a user toggle, the scan is cheap).
      if (handle.editor != null && !handle.editor.isDestroyed) {
        const fix = ensureUniqueBlockIds(handle.editor);
        if (fix.fixed) {
          const detail =
            `replaced [${fix.replaced.join(", ")}]` +
            (fix.filled > 0 ? `, filled ${fix.filled}` : "");
          console.warn(
            `[inscriptum] Repaired block ids before collapse of page "${id}": ${detail}`,
          );
          notifyBlockIdsRepaired(fix.replaced.length + fix.filled);
        }
      }
      // Flush the editor content into the in-memory notepad first.
      this.flushSectionToNotepad(handle);

      const ownedToolbar = this.toolbarEl?.props.editor === handle.editor;
      if (this.focusedEditorValue === handle.editor) {
        this.focusedEditorValue = null;
      }

      this.notepad.setExpanded(id, false);
      this.scheduleSave();
      handle.root.removeClass("is-expanded");
      for (const el of handle.bubbleEls) el.remove();
      handle.bubbleEls = [];
      // Detach the dying editor before rebinding: the toolbar must not be
      // handed to an editor that is about to be destroyed.
      handle.editor = null;
      handle.editorRef.current = null;
      if (ownedToolbar) this.rebindOrIdleToolbar();
      // Removing the element destroys the editor (NoteElement cleanup).
      handle.noteEl?.remove();
      handle.noteEl = null;
      handle.content.empty();

      const descriptor = this.notepad?.note(id);
      this.renderCollapsedTitle(handle, descriptor?.title ?? "");
      // The flush above may have synced a title edited in the page's first
      // line — the nav list must show it right away, not after the next
      // rebuild (nav open / add / delete).
      this.rebuildNavList();
      this.playFoldMorph(handle, morphH);
    } finally {
      this.pendingCollapses.delete(id);
    }
  }

  /** Copy the live editor JSON into the notepad model (change-gated, so
   *  idempotent flushes don't mark the notepad dirty). Notes that were
   *  removed from the manifest are skipped — their editor flush must not
   *  resurrect them. */
  private flushSectionToNotepad(handle: SectionHandle): void {
    if (!this.notepad || !handle.editor || handle.editor.isDestroyed) return;
    if (!this.notepad.note(handle.id)) return;
    // The editors' draft slots (the trailing empty value of every List
    // property row) are editor-side UI — they never reach the storage.
    const json = sanitizePropertyValues(handle.editor.getJSON());
    const current = this.notepad.noteContent(handle.id);
    if (current != null && JSON.stringify(current) === JSON.stringify(json)) {
      return;
    }
    this.notepad.setNoteContent(handle.id, json);
  }

  /** Doc-wide block-id net over every open page editor, right before the
   *  content is written or exported (spec um-cli §4.5: duplicate or invalid
   *  ids are never written). Lives on the write paths, NOT in
   *  flushSectionToNotepad — the latter also runs on per-keystroke-adjacent
   *  paths (search recompute, collapse, comments refresh) where a doc-wide
   *  scan would be wasted work. The fix-up transaction is history-excluded;
   *  the flush that follows persists the repaired doc. */
  private fixBlockIdConflicts(trigger: string): void {
    if (!this.notepad) return;
    const liveEditors = new Set<string>();
    for (const [id, handle] of this.sections) {
      if (!handle.editor || handle.editor.isDestroyed) continue;
      liveEditors.add(id);
      const fix = ensureUniqueBlockIds(handle.editor);
      if (!fix.fixed) continue;
      const detail =
        `replaced [${fix.replaced.join(", ")}]` +
        (fix.filled > 0 ? `, filled ${fix.filled}` : "");
      console.warn(
        `[inscriptum] Repaired block ids in notepad page "${id}" before ${trigger}: ${detail}`,
      );
      notifyBlockIdsRepaired(fix.replaced.length + fix.filled);
    }
    // Pages without a live editor (collapsed, never opened, or already
    // collapsed to a null editor) exist only as stored JSON this session —
    // the editor-level net above cannot see them, so a notepad loaded with
    // duplicate/missing ids on such a page would write them back as-is
    // (review PR #19 CR-33). Repair the stored JSON of openable pages; a
    // defect-free page is returned by reference and untouched.
    for (const note of this.notepad.notes()) {
      if (liveEditors.has(note.id)) continue;
      if (!this.notepad.isNoteOpenable(note.id)) continue;
      const content = this.notepad.noteContent(note.id);
      if (content == null) continue;
      const repair = repairStoredBlockIds(content);
      if (!repair.fixed) continue;
      this.notepad.setNoteContent(note.id, repair.doc);
      const detail =
        `replaced [${repair.replaced.join(", ")}]` +
        (repair.filled > 0 ? `, filled ${repair.filled}` : "");
      console.warn(
        `[inscriptum] Repaired stored block ids in notepad page "${note.id}" before ${trigger}: ${detail}`,
      );
      notifyBlockIdsRepaired(repair.replaced.length + repair.filled);
    }
  }

  private destroyAllSections(): void {
    // Both overlays reference section handles — none survive the teardown.
    this.closeSheet();
    this.exitMoveMode();
    for (const handle of this.sections.values()) {
      for (const el of handle.bubbleEls) el.remove();
      handle.noteEl?.remove();
    }
    this.sections.clear();
    this.pendingExpansions.clear();
    // A collapse mid-flight would stand down the restore's expandSection
    // calls (reloadFromDisk) — the sections would stay folded forever.
    this.pendingCollapses.clear();
    // Removing the hosts destroys their editors (NoteElement cleanup).
    this.focusedEditorValue = null;
    if (this.sectionsEl) this.sectionsEl.empty();
    this.showIdleToolbar();
  }

  // ── Editor creation ──

  private async createEditorForSection(
    handle: SectionHandle,
    content: JSONContent,
    opts?: { autofocus?: boolean },
  ): Promise<Editor | null> {
    const notepad = this.notepad;
    if (!notepad) return null;

    // The gfc custom element renders its container asynchronously —
    // retry like NoteView does for the main editor host.
    const editorEl = await this.waitForEditorElement(handle.noteEl);
    if (editorEl == null) return null;
    // The section was collapsed or the view torn down while waiting for
    // the container: building now would bind a detached editor to the
    // shared toolbar and resurrect a dead handle.
    if (handle.noteEl == null || this.sections.get(handle.id) !== handle) {
      return null;
    }

    const editorRef = handle.editorRef;
    // Image/attachment tools save relative to the open note; without a bound
    // file there is nothing to bind the context to.
    if (!(this.file instanceof TFile)) return null;
    const ctx: ImageToolContext = {
      app: this.app,
      noteFile: this.file,
    };
    const isMobile = Platform.isMobile;
    // The schema family picks the editor profile (spec 8.6): title pages
    // get the title/summary header, regular pages a title-less top node.
    const schemaState = notepad.noteSchemaState(handle.id);
    if (schemaState.kind !== "openable") return null;
    const profile = schemaState.family === UM_SCHEMA_TITLE ? "title" : "plain";

    const editor = new Editor({
      element: editorEl,
      // Legacy pages get their block ids in the JSON before the editor
      // parses them (spike verdict: whole-document assignment transactions
      // are quadratic in steps and unusable at scale).
      content: assignBlockIds(content),
      onError: (err) => console.error("Notepad editor creation failed:", err),
      onUpdate: () => {
        this.dirty = true;
        this.scheduleSave();
      },
      onTransaction: () => {
        if (handle.editor?.view.hasFocus()) this.saveCursor(handle, handle.editor);
        // In-document fold persistence (headings + task items). Fold toggles
        // carry no doc change, so this never dirties the container. Runs on
        // mobile too (the design's persist toggle); foldPersistence itself
        // no-ops while the folding plugins are absent, so a mobile edit can
        // never wipe folds saved from a desktop session.
        this.syncSectionFolds(handle);
        // Edits can add/remove tables or change their widths — refresh the
        // phone scroll state (edge fades + hint) along with the doc. rAF-
        // throttled: one geometry pass per frame at most, not per keystroke.
        if (Platform.isPhone) this.schedulePhoneTableSync(handle);
      },
      extensions: getExtensions(
        this.buildExtensionHooks(notepad, editorRef, ctx),
        {
          isMobileView: isMobile,
          profile,
          dependentSubtasks: NotepadView.readDependentSubtasks?.() === true,
        },
      ),
      // Search jumps mount pages in the background and must not steal
      // focus from the search input.
      autofocus: opts?.autofocus === false ? false : "start",
    });

    if (editor.view == null) {
      console.error("Notepad editor init failed for note", handle.id);
      return null;
    }
    if (this.file) applySpellcheck(editor, readSpellcheckOverride(this.app, this.file.path) ?? (NotepadView.readSpellcheck?.() ?? true));
    editorRef.current = editor;
    // NoteElement's cleanup destroys props.editor when the host element is
    // removed (collapse, page removal, view close) — without this the
    // editor instance and its plugins outlive the page.
    if (handle.noteEl != null) {
      handle.noteEl.props.editor = editor;
    }

    editor.on("focus", () => {
      this.focusedEditorValue = editor;
      this.saveCursor(handle, editor);
      // The toolbar follows the focused page on mobile too (phones show it
      // only while the keyboard is up — CSS hides the host otherwise).
      this.ensureToolbar(editor);
      this.updateNavActive();
    });
    editor.on("blur", () => this.saveCursor(handle, editor));

    if (Platform.isPhone) {
      editor.view.dom.addEventListener(MERMAID_TOUCH_SELECT_EVENT, () => {
        this.focusedEditorValue = editor;
        this.ensureToolbar(editor, handle);
        this.updateNavActive();
      });
    }

    editor.registerPlugin(createDocumentSearchPlugin());
    // Non-Latin keyboard layouts: resolve Cmd/Ctrl+letter combos by physical
    // key code and route them through the view (see tools/isPressedCommand).
    editor.registerPlugin(
      createPhysicalShortcutPlugin({
        getCommands: () => editor.registeredShortcuts,
        handleShortcut: (event) => this.handleEditorShortcut(event) === false,
      }),
    );

    if (Platform.isPhone) {
      // Phone: the menu dock renders inside the bottom toolbar
      // (ToolbarElement menuDock prop) — no floating tippy popups, no
      // desktop fold restore (folding is desktop-only).
      this.createMobileMenuDock(editor, handle);
    } else if (isMobile) {
      this.createMobileBubbleBars(editor, handle);
    } else {
      // Bubble menus first: the toolbar build below docks this section's
      // table bar (handle.tableBubbleEl, created here). Building the toolbar
      // first left tableBar undefined, and with a single expanded page
      // nothing ever re-binds it — the table menu never appeared.
      this.createBubbleMenus(editor, handle);
      // Restore heading/task folds saved for this page (desktop only —
      // folding is disabled on mobile; mirrors NoteView's device-local
      // fold persistence).
      this.sectionFolds(handle).restore(editor);
    }
    // The toolbar is always visible (desktop) or keyboard-driven (phones):
    // bind it to the most recently expanded page right away (focus re-binds
    // it later). The handle is passed explicitly: handle.editor is only
    // assigned after this call returns, so the editor-based lookup in
    // rebuildToolbar finds nothing.
    this.ensureToolbar(editor, handle);
    if (Platform.isPhone) {
      // The page is painted: sync the horizontal-scroll state of its tables
      // (edge fades + the scroll hint, design S8). A second pass after the
      // late layout settles (fonts, table colwidths) — the rAF-only pass
      // ran before the wrappers knew their real scrollWidth.
      window.requestAnimationFrame(() => this.syncPhoneTableWrappers(handle));
      window.setTimeout(() => this.syncPhoneTableWrappers(handle), 1200);
    }
    NotepadView.onEditorCreated?.(editor);
    return editor;
  }

  /** Phone/tablet menu dock: the context group rows + panels handed to the
   *  bottom toolbar (ToolbarElement menuDock prop). No bubbleMenuPlugin is
   *  registered — visibility is the toolbar's own mode computation.
   *  Mirrors NoteView's mobile wiring. */
  private createMobileMenuDock(
    editor: Editor,
    handle: SectionHandle,
  ): void {
    const dock = makeMenuDockElement();
    dock.addClass("menu-dock-host");
    handle.bubbleEls = [dock];
    handle.mobileDock = dock;
    dock.props.editor = editor;
    // The dock's media "Open" action routes through the app; without it the
    // element's generator never starts (required prop wiring, same as the
    // former media bar).
    dock.props.app = this.app;
  }

  private createMobileBubbleBars(editor: Editor, handle: SectionHandle): void {
    const textBar = makeBubbleMenuBarElement();
    const tableBar = makeTableBubbleMenuElement();
    const mediaBar = makeMediaBubbleMenuElement();
    textBar.addClass("bubble-menu-bar-host");
    tableBar.addClass("table-bubble-menu-bar-host");
    mediaBar.addClass("bubble-menu-bar-host");
    handle.bubbleEls = [textBar, tableBar, mediaBar];
    handle.tableBubbleEl = tableBar;
    handle.mobileBars = { text: textBar, table: tableBar, media: mediaBar };
    textBar.props.editor = editor;
    tableBar.props.editor = editor;
    mediaBar.props.editor = editor;
    mediaBar.props.app = this.app;
    editor.on("selectionUpdate", () => mediaBar.next());
    editor.on("update", () => mediaBar.next());
  }

  /** Device-local fold persistence for a page, created lazily. The scope is
   *  `<containerPath>/<pageId>` — a page has no file of its own, and a file
   *  path can never have a segment below it, so the join is unambiguous;
   *  the container path is resolved live (rename-safe). */
  private sectionFolds(handle: SectionHandle): FoldPersistence {
    if (handle.folds == null) {
      handle.folds = createFoldPersistence(this.app, () =>
        this.file ? `${this.file.path}/${handle.id}` : null,
      );
    }
    return handle.folds;
  }

  /** Persist the page editor's fold positions (no-op before the editor is
   *  fully built — onTransaction can fire during editor construction). */
  private syncSectionFolds(handle: SectionHandle): void {
    const editor = handle.editorRef.current;
    if (!editor || editor.isDestroyed) return;
    this.sectionFolds(handle).sync(editor);
  }

  private async waitForEditorElement(
    noteEl: NoteElement | null,
    tries = 120,
  ): Promise<HTMLElement | null> {
    for (let i = 0; i < tries; i++) {
      const el = noteEl?.props.editorContainerEl?.value;
      if (el != null) return el;
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    return null;
  }

  private buildExtensionHooks(
    notepad: UmNotepad,
    editorRef: { current: Editor | null },
    ctx: ImageToolContext,
  ): ExtensionHooks {
    const app = this.app;

    // The lightbox gallery: container assets plus external vault images,
    // resolved the same way the single-image zoom resolves them.
    ctx.collectDocImages = () =>
      collectGalleryItems(editorRef.current?.state.doc ?? null, (data) => {
        if (data.id == null) return null;
        if (notepad.isAssetId(data.id)) return notepad.assetUrl(data.id);
        return app.vault.getAbstractFileByPath(data.id) != null
          ? app.vault.adapter.getResourcePath(data.id)
          : null;
      });

    return {
      state: {
        onAdd: (node, deco) => {
          if (node.type.name !== "image") return;
          const key = (deco.spec as { id: string }).id;
          handleAddImgContainer({ ...node.attrs, key }, editorRef, notepad);
        },
        onRemove: () => {
          // Packed assets are garbage-collected at save time. Attachment
          // nodes are links: removing a node (undo, cut, media menu) never
          // touches the linked file — see the link-or-copy policy.
        },
      },
      image: {
        onSetViewProps: (props, update) =>
          imageOnSetViewPropsContainer(props, update, ctx, notepad),
      },
      attachment: {
        onFileSelected: (file, update, cancel) => {
          if (!(this.file instanceof TFile)) {
            cancel();
            return;
          }
          void attachSelectedFile(app, this.file, file, update, cancel);
        },
        onClick: (attrs) => {
          openAttachmentFile(app, attrs.data);
        },
      },
      wiki: createWikiHooks(app, () => this.file?.path ?? ""),
      comments: {
        findThread: (id) => {
          const thread = this.allThreads().find((t) => t.id === id);
          return thread
            ? {
                id,
                commentCount: thread.comments.length,
                resolved: thread.resolved,
              }
            : null;
        },
        openThread: (id) => {
          this.jumpToThread(id);
        },
      },
    };
  }

  // ── Toolbar (always visible; follows the focused section) ──

  private ensureToolbar(editor: Editor, owner?: SectionHandle): void {
    if (this.toolbarEl != null && this.toolbarEl.props.editor === editor)
      return;
    this.rebuildToolbar(editor, owner);
  }

  private rebuildToolbar(editor: Editor, owner?: SectionHandle): void {
    this.destroyToolbar();
    if (!this.toolbarHost) return;
    const toolbarEl = makeToolbarElement();
    toolbarEl.addClass("notepad-toolbar");
    toolbarEl.setAttribute("data-ignore-swipe", "true");
    toolbarEl.props.editor = editor;
    // The section owning this editor provides the mobile menu dock / the
    // desktop table controls docked into the toolbar. Mobile: the dock
    // replaces the toolbar row (ToolbarElement menuDock prop). Desktop: only
    // the table controls dock while the focus is inside a table. At mount
    // time handle.editor is not yet assigned (it lands in expandSection after
    // createEditorForSection returns), so the owner is passed explicitly;
    // later callers resolve it by editor.
    const ownerHandle =
      owner ?? [...this.sections.values()].find((h) => h.editor === editor);
    const mobileDock = ownerHandle?.mobileDock;
    if (mobileDock) {
      toolbarEl.props.menuDock = mobileDock;
    } else if (ownerHandle?.mobileBars) {
      toolbarEl.props.selectionBar = ownerHandle.mobileBars.text;
      toolbarEl.props.tableSelectionBar = ownerHandle.mobileBars.table;
      toolbarEl.props.mediaSelectionBar = ownerHandle.mobileBars.media;
    } else {
      toolbarEl.props.tableBar = ownerHandle?.tableBubbleEl ?? undefined;
    }
    this.toolbarEl = toolbarEl;
    this.toolbarHost.appendChild(toolbarEl);
  }

  private destroyToolbar(): void {
    this.toolbarEl?.remove();
    this.toolbarEl = null;
    this.toolbarHost?.querySelector(".note-toolbar--idle")?.remove();
  }

  /** When the section owning the toolbar collapses, hand the toolbar to
   *  another expanded section; with none left, keep the bar visible as an
   *  empty idle strip so the row never disappears. */
  private rebindOrIdleToolbar(): void {
    for (const handle of this.sections.values()) {
      if (handle.editor != null && !handle.editor.isDestroyed) {
        this.rebuildToolbar(handle.editor);
        return;
      }
    }
    this.showIdleToolbar();
  }

  private showIdleToolbar(): void {
    this.destroyToolbar();
    if (!this.toolbarHost) return;
    if (this.toolbarHost.querySelector(".note-toolbar--idle") == null) {
      this.toolbarHost.createDiv("note-toolbar note-toolbar--idle");
    }
  }

  // ── Pages navigation sidebar (blog-style drawer) ──

  private buildNavSidebar(): void {
    const nav = this.contentEl.createDiv("notepad-nav");
    const toggle = nav.createEl("button", { cls: "notepad-nav-toggle" });
    // ☰ when closed, ✕ when open (CSS morphs between the two glyphs).
    toggle.appendChild(menuSvg());
    toggle.appendChild(closeSvg());
    toggle.setAttribute("aria-label", "Pages");
    toggle.addEventListener("click", () => this.toggleNav());
    const actions = nav.createDiv("notepad-nav-actions");
    const expandAll = actions.createEl("button", { cls: "notepad-nav-action" });
    expandAll.setAttribute("aria-label", "Expand all pages");
    expandAll.setAttribute("title", "Expand all pages");
    setIcon(expandAll, "chevrons-up-down");
    const collapseAll = actions.createEl("button", { cls: "notepad-nav-action" });
    collapseAll.setAttribute("aria-label", "Collapse all pages");
    collapseAll.setAttribute("title", "Collapse all pages");
    setIcon(collapseAll, "chevrons-down-up");
    const setAll = async (open: boolean) => {
      expandAll.disabled = true;
      collapseAll.disabled = true;
      try {
        for (const page of this.notepad?.notes() ?? []) {
          if (page.order === 0 || !this.notepad?.isNoteOpenable(page.id)) continue;
          if (open) await this.expandSection(page.id, { focus: false, autofocus: false, morph: false });
          else await this.collapseSection(page.id, { morph: false });
        }
      } finally {
        expandAll.disabled = false;
        collapseAll.disabled = false;
      }
    };
    expandAll.addEventListener("click", () => { void setAll(true); });
    collapseAll.addEventListener("click", () => { void setAll(false); });
    this.navListEl = nav.createDiv("notepad-nav-list");
    this.navEl = nav;
    this.rebuildNavList();
  }

  private setNavOpen(open: boolean, opts?: { animate?: boolean }): void {
    this.navOpen = open;
    this.applyNavOpen(open, opts?.animate === true);
    if (open) this.rebuildNavList();
  }

  /** Flip the content column's layout spot behind `mutate` with a FLIP:
   *  measure before/after, paint the column at its old spot via a
   *  transient transform, then release it into the CSS transform
   *  transition. Used for the centered ↔ hugging re-anchor, which is an
   *  auto-margin change CSS cannot interpolate. Rapid re-flips retarget
   *  from the current visual spot (the stale transform cancels out of
   *  both measurements). */
  private flipContentLayout(mutate: () => void): void {
    const sections = this.sectionsEl;
    const view = this.contentEl;
    if (!sections || !view || view.clientWidth === 0) {
      mutate();
      return;
    }
    const before = sections.getBoundingClientRect().left;
    mutate();
    const after = sections.getBoundingClientRect().left;
    const delta = before - after;
    if (Math.abs(delta) < 0.5) return;
    // Paint the column at its pre-layout spot (the helper class suspends
    // the transition), then release it into the base transform transition.
    sections.addClass("nav-flip");
    sections.style.setProperty("--nav-flip-x", `${delta}px`);
    void sections.offsetWidth;
    sections.removeClass("nav-flip");
    // While the released transform animates, the fixed-width column pokes
    // past the scroller edge — the is-flipping class pins the horizontal
    // scrollbar away until it settles (see notepad.css).
    const scroller = this.scrollerEl;
    if (scroller) {
      // A fast re-flip supersedes the previous guard: settle it at once
      // (same task — no paint in between, no scrollbar can flash).
      this.flipSettle?.();
      scroller.addClass("is-flipping");
      const sectionsLocal = sections;
      let settled = false;
      const settle = (): void => {
        if (settled) return;
        settled = true;
        this.flipSettle = null;
        scroller.removeClass("is-flipping");
        sectionsLocal.removeEventListener("transitionend", onEnd);
      };
      const onEnd = (event: TransitionEvent): void => {
        // transitionend bubbles — only our own transform transition counts.
        if (event.target !== sections || event.propertyName !== "transform") {
          return;
        }
        settle();
      };
      this.flipSettle = settle;
      sections.addEventListener("transitionend", onEnd);
      // transitionend never fires when the tab is hidden or a re-flip
      // cancelled the transform — time out just past the 0.35s CSS.
      window.setTimeout(settle, 400);
    }
  }

  private applyNavOpen(open: boolean, animate: boolean): void {
    const mutate = () => {
      this.navEl?.toggleClass("is-open", open);
      // Container-level mirror of the open state: the push-mode CSS
      // (scroller margin, column re-anchor) applies only while open.
      this.contentEl?.toggleClass("notepad-nav-open", open);
    };
    if (animate) this.flipContentLayout(mutate);
    else mutate();
    if (open) this.rebuildNavList();
  }

  private toggleNav(): void {
    this.setNavOpen(!this.navOpen, { animate: true });
  }

  /** True when the whole content column fits right of the OPEN drawer —
   *  drives push-vs-overlay, the boot default-open decision and the
   *  click-on-content dismissal. Mobile never fits. The check counts only
   *  the LEFT scroller padding (the visual gap to the drawer): the right
   *  padding is empty while pushed (styles/notepad.css drops it) and must
   *  not steal the fit. The vertical scrollbar is measured and subtracted —
   *  it eats the pushed scroller's content box, and a fit that ignores it
   *  shrinks the column. The column itself never shrinks for the drawer's
   *  sake: when it would not fit, the drawer overlays it instead (shadow),
   *  per the owner's call (2026-09-26). */
  private navFits(): boolean {
    if (Platform.isMobile) return false;
    const scroller = this.scrollerEl;
    const sections = this.sectionsEl;
    if (!scroller || !sections) return false;
    const max = parseFloat(getComputedStyle(sections).maxWidth);
    if (!Number.isFinite(max)) return false;
    const pad = getComputedStyle(scroller);
    const padLeft = parseFloat(pad.paddingLeft) || 0;
    // The container itself must not hold side padding either — it is zeroed
    // in styles/notepad.css, but the check reads the live value so a future
    // theme change cannot silently skew the fit.
    const container = getComputedStyle(this.contentEl);
    const containerPadX =
      (parseFloat(container.paddingLeft) || 0) +
      (parseFloat(container.paddingRight) || 0);
    return (
      this.contentEl.clientWidth -
        containerPadX -
        NAV_WIDTH -
        padLeft -
        this.scrollbarWidth() >=
      max
    );
  }

  /** Layout width of a vertical scrollbar in this renderer (0 for overlay
   *  scrollbars). The live scroller only shows it once its content
   *  overflows — which is exactly what the fit check must predict: pushing
   *  narrows the column, the reflow grows taller, the scrollbar appears and
   *  eats the width it was not reserved. Measured on a hidden probe inside
   *  the scroller, so any scoped scrollbar styling is inherited. */
  private scrollbarWidth(): number {
    const scroller = this.scrollerEl;
    if (!scroller) return 0;
    // Measured on a hidden probe inside the live scroller, so any scoped
    // scrollbar styling is inherited by the measurement.
    const probe = scroller.createDiv("notepad-scrollbar-probe");
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  }

  /** Keep push vs overlay in step with the live view width (window
   *  resizes, leaf splits); the observer's initial callback re-runs this
   *  after layout, so the boot decision never sees a 0-width container.
   *  The first call also applies the default state: open when the column
   *  fits, closed otherwise. Later resizes never override the user's
   *  choice — but an open drawer switching modes glides its column. */
  private updateNavMode(): void {
    const fits = this.navFits();
    if (this.navOpen && this.contentEl?.hasClass("notepad-nav-push") !== fits) {
      this.flipContentLayout(() =>
        this.contentEl?.toggleClass("notepad-nav-push", fits),
      );
    } else {
      this.contentEl?.toggleClass("notepad-nav-push", fits);
    }
    if (!this.navBooted) {
      this.navBooted = true;
      if (fits) this.setNavOpen(true);
    }
  }

  private rebuildNavList(): void {
    if (!this.navListEl || !this.notepad) return;
    this.navListEl.empty();
    for (const descriptor of this.notepad.notes()) {
      const item = this.navListEl.createDiv("notepad-nav-item");
      item.setAttribute("data-id", descriptor.id);
      const numb = item.createDiv("notepad-nav-numb");
      if (descriptor.order > 0) numb.setText(String(descriptor.order));
      const header = item.createDiv("notepad-nav-header");
      const title = (descriptor.title ?? "").trim();
      if (title) header.setText(title);
      else {
        header.addClass("is-empty");
        header.setText(textForLocale("Page", "Страница"));
      }
      if (!this.notepad.isNoteOpenable(descriptor.id)) {
        item.addClass("is-unsupported");
      }
      if (this.isNavActive(descriptor.id)) item.addClass("is-active");
      item.addEventListener("click", () => {
        // Phone drawer overlays the content — a jump must retire it.
        if (Platform.isPhone && this.navOpen)
          this.setNavOpen(false, { animate: true });
        this.jumpToPage(descriptor.id);
      });
    }
    this.navTitles = this.navTitleSignature();
  }

  /** Signature of the note titles as the nav list should render them.
   *  Comparing this against the rendered snapshot (navTitles) lets a
   *  save-time refresh exit early — the rebuild is O(pages) and replaces
   *  nodes (hover state), the compare is microseconds. */
  private navTitleSignature(): string {
    return JSON.stringify(
      this.notepad?.notes().map((n) => [n.id, (n.title ?? "").trim()]),
    );
  }

  /** Refresh the nav list when flushed titles drifted from what it
   *  renders — a page renamed in its first line must reach the nav while
   *  it stays expanded (the drawer is open by default on wide screens). */
  private syncNavTitles(): void {
    if (this.navTitleSignature() === this.navTitles) return;
    this.rebuildNavList();
  }

  private isNavActive(id: string): boolean {
    const focused = this.focusedEditorValue;
    if (focused == null) return false;
    for (const handle of this.sections.values()) {
      if (handle.editor === focused) return handle.id === id;
    }
    return false;
  }

  private updateNavActive(): void {
    const items = this.navListEl?.querySelectorAll(".notepad-nav-item");
    if (!items) return;
    for (const item of items) {
      const id = item.getAttribute("data-id");
      item.classList.toggle("is-active", id != null && this.isNavActive(id));
    }
  }

  /** Programmatic jumps (toc clicks, search matches) glide like the blog's
   *  toc; users who prefer reduced motion get instant jumps. */
  private scrollBehavior(): ScrollBehavior {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
  }

  /** Open (if needed) a page and scroll its frame to the top of the view. */
  private jumpToPage(id: string): void {
    this.cancelScrollRestore();
    const handle = this.sections.get(id);
    if (!handle || !this.notepad) return;
    if (handle.editor == null) {
      // No mount autofocus: the smooth scroll below must own the movement —
      // an editor scrolling itself into view would snap the jump. No morph
      // either: the scroll target is measured 60ms from now, and a body
      // growing under the measurement would land the jump short.
      this.settleFoldLayout();
      void this.expandSection(id, { focus: false, autofocus: false, morph: false });
    }
    window.setTimeout(() => {
      const scroller = this.scrollerEl;
      const root = handle.root;
      if (!scroller || !root.isConnected) return;
      const sRect = scroller.getBoundingClientRect();
      const rRect = root.getBoundingClientRect();
      scroller.scrollTo({
        top: scroller.scrollTop + rRect.top - sRect.top - 12,
        behavior: this.scrollBehavior(),
      });
      this.updateNavActive();
    }, 60);
    // Focus the page once the glide has settled: an immediate focus()
    // scrolls instantly and kills the animation. The glide ends with the
    // page frame at the top of the view, so this focus scrolls nothing.
    window.setTimeout(() => {
      const editor = handle.editor;
      if (editor && !editor.isDestroyed) editor.view.focus();
    }, 680);
  }

  private scrollContainerTo(container: Element, docTop: number): void {
    const rect = container.getBoundingClientRect();
    container.scrollTo({
      top: container.scrollTop + docTop - (rect.top + rect.height / 3),
      behavior: this.scrollBehavior(),
    });
  }

  // ── Drag & drop reorder (pointer drag on the section gutter) ──

  private onGutterPointerDown(event: PointerEvent, id: string): void {
    if (event.button !== 0) return;
    this.drag = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      touch: event.pointerType !== "mouse",
    };
    window.addEventListener("pointermove", this.onDragPointerMove);
    window.addEventListener("pointerup", this.onDragPointerUp);
    window.addEventListener("pointercancel", this.onDragPointerCancel);
    // Capture phase: while the drag holds the pointer it owns the
    // interaction, so Escape must not reach the focused page's editor
    // (ProseMirror reactions, bubble menu) first.
    window.addEventListener("keydown", this.onDragKeyDown, true);
  }

  private onDragPointerMove = (event: PointerEvent): void => {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    const handle = this.sections.get(this.drag.id);
    if (!handle) return;
    this.dragPointerY = event.clientY;

    if (!this.drag.active) {
      const moved = Math.hypot(
        event.clientX - this.drag.startX,
        event.clientY - this.drag.startY,
      );
      if (moved < 6) return;
      this.drag.active = true;
      handle.root.addClass("is-dragging");
      this.dropLineEl = this.sectionsEl?.createDiv("notepad-drop-line") ?? null;
      this.startDragAutoScroll();
    }
    this.updateDropLine(event.clientY);
  };

  private onDragPointerUp = (event: PointerEvent): void => {
    // A second finger lifting must not finish the first finger's drag.
    if (this.drag && event.pointerId !== this.drag.pointerId) return;
    window.removeEventListener("touchmove", this.onDragTouchMove);
    window.removeEventListener("pointermove", this.onDragPointerMove);
    window.removeEventListener("pointerup", this.onDragPointerUp);
    window.removeEventListener("pointercancel", this.onDragPointerCancel);
    window.removeEventListener("keydown", this.onDragKeyDown, true);
    this.stopDragAutoScroll();
    const drag = this.drag;
    this.drag = null;
    this.dropLineEl?.remove();
    this.dropLineEl = null;
    if (!drag) return;

    const handle = this.sections.get(drag.id);
    handle?.root.removeClass("is-dragging");
    if (drag.canceled) {
      // The click follows the release pointerup synchronously (same
      // premise as the active-drag swallow below), so arming the swallow
      // exactly here covers a release long after Esc — and the listener
      // pair is gone the moment the release lands, so a later ordinary
      // gutter click toggles as usual.
      this.suppressFoldToggle = true;
      window.setTimeout(() => {
        this.suppressFoldToggle = false;
      }, 0);
      return;
    }
    if (!drag.active) {
      // Phone long-press released in place: the page sheet (design S3).
      // The swallow covers the release click, which would otherwise fold
      // the row right under the opening sheet.
      if (drag.phone) {
        this.suppressFoldToggle = true;
        window.setTimeout(() => {
          this.suppressFoldToggle = false;
        }, 0);
        this.openPageSheet(drag.id, { swallowReleaseClick: true });
      }
      return; // desktop plain click — the gutter click toggles
    }
    // Swallow the click that follows a completed drag.
    this.suppressFoldToggle = true;
    window.setTimeout(() => {
      this.suppressFoldToggle = false;
    }, 0);

    const dropIndex = this.computeDropIndex(event.clientY, drag.id);
    if (dropIndex == null) return;
    if (this.notepad?.moveNote(drag.id, dropIndex)) {
      this.render();
      void this.flushSave("drag-reorder");
    }
  };

  private onDragKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.drag) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelDrag();
  };

  // ── Drag auto-scroll (design S6: drag to the screen's edge) ──

  private startDragAutoScroll(): void {
    if (this.dragAutoScrollFrame != null) return;
    if (!this.drag?.touch) return;
    const step = () => {
      this.dragAutoScrollFrame = null;
      const scroller = this.scrollerEl;
      if (!scroller || !this.drag?.active) return;
      const rect = scroller.getBoundingClientRect();
      let delta = 0;
      if (this.dragPointerY < rect.top + DRAG_EDGE_PX) {
        delta = -Math.ceil((rect.top + DRAG_EDGE_PX - this.dragPointerY) / 6);
      } else if (this.dragPointerY > rect.bottom - DRAG_EDGE_PX) {
        delta = Math.ceil(
          (this.dragPointerY - (rect.bottom - DRAG_EDGE_PX)) / 6,
        );
      }
      if (delta !== 0) {
        scroller.scrollTop += delta;
        this.updateDropLine(this.dragPointerY);
      }
      this.dragAutoScrollFrame = window.requestAnimationFrame(step);
    };
    this.dragAutoScrollFrame = window.requestAnimationFrame(step);
  }

  private stopDragAutoScroll(): void {
    if (this.dragAutoScrollFrame != null) {
      window.cancelAnimationFrame(this.dragAutoScrollFrame);
      this.dragAutoScrollFrame = null;
    }
  }

  /** Esc during a drag (even before the 6px activation): discard the move
   *  entirely. The pointer is still down — the eventual release must not
   *  reorder, nor toggle the fold the release click would otherwise fire.
   *  The pointerup listener stays armed for exactly that release; marking
   *  the drag canceled routes its handling into onDragPointerUp's swallow,
   *  which also cleans the listener up — nothing outlives the interaction. */
  private cancelDrag(): void {
    const drag = this.drag;
    if (!drag) return;
    drag.canceled = true;
    window.removeEventListener("touchmove", this.onDragTouchMove);
    window.removeEventListener("pointermove", this.onDragPointerMove);
    window.removeEventListener("keydown", this.onDragKeyDown, true);
    window.removeEventListener("pointercancel", this.onDragPointerCancel);
    this.stopDragAutoScroll();
    const handle = this.sections.get(drag.id);
    handle?.root.removeClass("is-dragging");
    this.dropLineEl?.remove();
    this.dropLineEl = null;
  }

  // ── Phone row gesture (design S3 + S6): long-press → drag or sheet ──

  private onRowPointerDown(event: PointerEvent, id: string): void {
    // Replaces any pending press: one finger, one gesture.
    this.abortLongPress();
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const x = event.clientX;
    const y = event.clientY;
    window.addEventListener("pointermove", this.onLongPressMove);
    window.addEventListener("pointerup", this.onLongPressUp);
    window.addEventListener("pointercancel", this.onLongPressCancel);
    const timer = window.setTimeout(() => {
      this.longPress = null;
      this.clearLongPressListeners();
      this.beginPhonePress(event.pointerId, id, x, y);
    }, LONG_PRESS_MS);
    this.longPress = { timer, id, x, y };
  }

  private onLongPressMove = (event: PointerEvent): void => {
    const press = this.longPress;
    if (!press) return;
    if (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) >
      LONG_PRESS_SLOP_PX
    ) {
      // The hold turned into a scroll.
      this.abortLongPress();
    }
  };

  private onLongPressUp = (): void => this.abortLongPress();
  private onLongPressCancel = (): void => this.abortLongPress();

  private clearLongPressListeners(): void {
    window.removeEventListener("pointermove", this.onLongPressMove);
    window.removeEventListener("pointerup", this.onLongPressUp);
    window.removeEventListener("pointercancel", this.onLongPressCancel);
  }

  /** Discard the pending hold (early release, scroll, another press). */
  private abortLongPress(): void {
    if (this.longPress == null) return;
    window.clearTimeout(this.longPress.timer);
    this.longPress = null;
    this.clearLongPressListeners();
  }

  /** The hold registered: the drag state exists, but the row does not lift
   *  until the finger actually moves (onDragPointerMove activates at 6px).
   *  A release while still unmoved opens the page sheet — the design's
   *  long-press menu entry (S3). */
  private beginPhonePress(
    pointerId: number,
    id: string,
    x: number,
    y: number,
  ): void {
    if (!this.sections.has(id) || this.drag != null) return;
    if ("vibrate" in navigator) navigator.vibrate(15);
    this.drag = {
      id,
      pointerId,
      startX: x,
      startY: y,
      active: false,
      phone: true,
      touch: true,
    };
    // The first finger movement after the hold reads as a scroll intent —
    // the browser fires pointercancel and steals the drag (table cells hit
    // the same trap; see handleTouchStart.ts). While a phone drag holds the
    // pointer, scrolling is exactly what must NOT happen.
    window.addEventListener("touchmove", this.onDragTouchMove, {
      passive: false,
    });
    window.addEventListener("pointermove", this.onDragPointerMove);
    window.addEventListener("pointerup", this.onDragPointerUp);
    window.addEventListener("pointercancel", this.onDragPointerCancel);
    window.addEventListener("keydown", this.onDragKeyDown, true);
  }

  /** Blocks scroll-driven gesture takeover for the lifetime of a phone
   *  drag (armed in beginPhonePress, released with the drag). */
  private onDragTouchMove = (event: TouchEvent): void => {
    if (this.drag?.phone) event.preventDefault();
  };

  private onDragPointerCancel = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    // The canceled pointer is GONE — unlike an Esc-cancel (whose pointer is
    // still down and whose release click needs swallowing) this is a full
    // teardown: no listener may outlive it, or a stale drag blocks later
    // row holds and an unrelated pointerup finishes a dead interaction.
    this.drag = null;
    window.removeEventListener("touchmove", this.onDragTouchMove);
    window.removeEventListener("pointermove", this.onDragPointerMove);
    window.removeEventListener("pointerup", this.onDragPointerUp);
    window.removeEventListener("pointercancel", this.onDragPointerCancel);
    window.removeEventListener("keydown", this.onDragKeyDown, true);
    this.stopDragAutoScroll();
    this.sections.get(drag.id)?.root.removeClass("is-dragging");
    this.dropLineEl?.remove();
    this.dropLineEl = null;
  };

  /** The title page's note id (order 0) — excluded from drag geometry. */
  private titleSectionId(): string | null {
    return this.notepad?.notes().find((d) => d.order === 0)?.id ?? null;
  }

  private computeDropIndex(clientY: number, dragId: string): number | null {
    const titleId = this.titleSectionId();
    const others = [...this.sections.values()]
      .filter((h) => h.id !== dragId && h.id !== titleId)
      .map((h) => ({ id: h.id, rect: h.root.getBoundingClientRect() }))
      .sort((a, b) => a.rect.top - b.rect.top);
    if (others.length === 0) return null;
    let index = 0;
    for (const other of others) {
      if (clientY > other.rect.top + other.rect.height / 2) index++;
    }
    // moveNote's index spans the full descriptor list, where the title page
    // is fixed at slot 0 (spec 9.1: the cover cannot be reordered) — the
    // midpoint count above skips it, so offset by one. The minimum result
    // is the slot right after the title: a drop never lands above page 1.
    return index + 1;
  }

  private updateDropLine(clientY: number): void {
    // Capture locally: the filter closure below runs after the null checks
    // and TS cannot see that `this.drag` hasn't changed in between.
    const drag = this.drag;
    if (!this.dropLineEl || !drag || !this.sectionsEl) return;
    // The line is absolutely positioned inside .notepad-sections (its
    // position: relative containing block), so its top must be expressed
    // relative to that box. offsetTop of a section is measured from the
    // nearest positioned ancestor ABOVE the scroller — a scroll-immune
    // layout value — which ignored the scroller's scrollTop and pushed the
    // line down by exactly the scrolled amount on long documents. Measure
    // both sides in viewport coords and map into the sections box instead.
    const sectionsTop = this.sectionsEl.getBoundingClientRect().top;
    const titleId = this.titleSectionId();
    const others = [...this.sections.values()]
      .filter((h) => h.id !== drag.id && h.id !== titleId)
      .map((h) => h.root)
      .sort(
        (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
      );
    let top: number | null = null;
    for (const other of others) {
      const rect = other.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        top = rect.top - sectionsTop - 4;
        break;
      }
    }
    if (top == null) {
      const last = others[others.length - 1];
      top = last ? last.getBoundingClientRect().bottom - sectionsTop - 2 : 0;
    }
    this.dropLineEl.style.top = `${top}px`;
  }

  // ── Notepad-wide search ──

  openNotepadSearch(): void {
    this.buildSearchPanel();
    const input = this.searchInputEl;
    if (!input) return;
    input.focus();
    input.select();
    if (input.value) this.recomputeSearch();
  }

  private focusSearchEditor(): void {
    const editor = this.focusedEditor ?? Array.from(this.sections.values())
      .map((section) => section.editor)
      .find((candidate) => candidate && !candidate.isDestroyed);
    editor?.view.focus();
  }

  private closeNotepadSearch(): void {
    this.searchPanelEl?.remove();
    this.searchPanelEl = null;
    this.searchInputEl = null;
    this.searchCountEl = null;
    this.searchMatches = [];
    this.setSearchQueryOnExpandedEditors(null);
  }

  private buildSearchPanel(): void {
    if (this.searchPanelEl) return;
    const panel = this.contentEl.createDiv("notepad-search");
    this.searchPanelEl = panel;

    const input = panel.createEl("input", {
      cls: "notepad-search-input",
      attr: {
        type: "text",
        placeholder: textForLocale("Search in notebook", "Поиск в блокноте"),
        spellcheck: "false",
      },
    });
    this.searchInputEl = input;
    input.addEventListener("input", () => this.recomputeSearch());
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.moveSearchMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeNotepadSearch();
        this.focusSearchEditor();
      }
    });

    this.searchCountEl = panel.createDiv("notepad-search-count");

    const prev = panel.createEl("button", { cls: "notepad-search-btn" });
    setIcon(prev, "chevron-up");
    prev.setAttribute("aria-label", "Previous match");
    prev.addEventListener("click", () => this.moveSearchMatch(-1));

    const next = panel.createEl("button", { cls: "notepad-search-btn" });
    setIcon(next, "chevron-down");
    next.setAttribute("aria-label", "Next match");
    next.addEventListener("click", () => this.moveSearchMatch(1));

    const close = panel.createEl("button", { cls: "notepad-search-btn" });
    setIcon(close, "x");
    close.setAttribute("aria-label", "Close search");
    close.addEventListener("click", () => this.closeNotepadSearch());
  }

  private recomputeSearch(): void {
    const notepad = this.notepad;
    const query = this.searchInputEl?.value ?? "";
    if (!notepad) return;
    // Unsaved editor changes must be visible to the search.
    for (const handle of this.sections.values()) {
      this.flushSectionToNotepad(handle);
    }
    this.searchMatches = searchNotepad(
      notepad
        .notes()
        // Pages this editor cannot interpret keep their content verbatim —
        // searching raw unknown-schema JSON would only produce junk jumps.
        .filter((descriptor) => notepad.isNoteOpenable(descriptor.id))
        .map((descriptor) => ({
          id: descriptor.id,
          title: descriptor.title ?? "",
          doc: notepad.noteContent(descriptor.id) ?? {
            type: "noteDoc" as const,
          },
        })),
      query,
    );
    this.searchIndex = 0;
    this.updateSearchCount();
    this.setSearchQueryOnExpandedEditors(query || null);
    this.jumpToCurrentMatch();
  }

  private setSearchQueryOnExpandedEditors(query: string | null): void {
    for (const handle of this.sections.values()) {
      const editor = handle.editor;
      if (!editor || editor.isDestroyed) continue;
      editor.view.dispatch(
        editor.state.tr.setMeta(
          documentSearchKey,
          query ? { query, activeIndex: 0 } : { clear: true },
        ),
      );
    }
  }

  private updateSearchCount(): void {
    if (!this.searchCountEl) return;
    this.searchCountEl.setText(
      this.searchMatches.length > 0
        ? `${this.searchIndex + 1}/${this.searchMatches.length}`
        : "0 results",
    );
  }

  private moveSearchMatch(direction: number): void {
    if (this.searchMatches.length === 0) return;
    this.searchIndex =
      (this.searchIndex + direction + this.searchMatches.length) %
      this.searchMatches.length;
    this.updateSearchCount();
    this.jumpToCurrentMatch();
  }

  private jumpToCurrentMatch(): void {
    this.cancelScrollRestore();
    const match = this.searchMatches[this.searchIndex];
    if (!match) return;
    const handle = this.sections.get(match.noteId);
    if (!handle) return;
    if (handle.editor != null) {
      this.revealSearchMatch(match);
      return;
    }
    // Mount the page quietly (no autofocus): the search input keeps focus.
    // No morph: revealSearchMatch measures the match's position right after
    // the mount, and a growing body would skew it.
    void this.expandSection(match.noteId, {
      focus: false,
      autofocus: false,
      morph: false,
    }).then(() => this.revealSearchMatch(match));
  }

  /** Browser-search behavior: scroll to the match and mark it with the
   *  active highlight. NO selection and NO focus change — the search input
   *  keeps the focus so the user can keep typing / navigating. */
  private revealSearchMatch(match: NotepadSearchMatch): void {
    const handle = this.sections.get(match.noteId);
    const editor = handle?.editor;
    if (!editor || editor.isDestroyed) return;

    // The ordinal of this match among its page's matches drives the
    // active-decoration of the page's search plugin.
    let localIndex = 0;
    for (let i = 0; i < this.searchIndex; i++) {
      if (this.searchMatches[i].noteId === match.noteId) localIndex++;
    }
    const query = this.searchInputEl?.value ?? "";
    // A match hidden inside a folded section of the page (heading/task fold)
    // has no correct coords (display:none) — expand its section first, or the
    // scroll below silently misses.
    unfoldFoldedSectionsOverlapping(editor.view, match.from, match.to);
    editor.view.dispatch(
      editor.state.tr.setMeta(documentSearchKey, {
        query,
        activeIndex: localIndex,
      }),
    );

    try {
      const coords = editor.view.coordsAtPos(match.from);
      const editorScroller = editor.view.dom.closest(".texto-editor");
      if (editorScroller) this.scrollContainerTo(editorScroller, coords.top);
      if (this.scrollerEl) this.scrollContainerTo(this.scrollerEl, coords.top);
    } catch (err) {
      // Position drift after edits — the highlight set stays as-is.
      console.error("Failed to scroll to search match:", err);
    }
  }

  // ── Comments (thread store + side panel) ──

  private allThreads(): CommentThread[] {
    if (this.threadsCache == null) {
      this.threadsCache = this.notepad?.readThreads() ?? [];
    }
    return this.threadsCache;
  }

  /** Replace the store, persist the container and re-render panel + anchors. */
  private mutateThreads(threads: CommentThread[]): void {
    this.notepad?.writeThreads(threads);
    this.threadsCache = threads;
    this.scheduleSave();
    this.refreshCommentsUI();
  }

  private updateThread(
    threadId: string,
    update: (thread: CommentThread) => void,
  ): void {
    const threads = this.allThreads();
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return;
    update(thread);
    this.mutateThreads([...threads]);
  }

  /** Panel re-render from the current store + page JSON. No editor
   *  transactions are dispatched — safe to call after any document or page
   *  change (see writePendingChanges): anchor presence and page titles go
   *  stale otherwise, e.g. deleting anchored text with the panel open left
   *  the card claiming its anchor still exists. */
  private refreshCommentsModels(): void {
    const notepad = this.notepad;
    if (!this.commentsPanelEl || !notepad) return;
    const noteTitles = new Map<string, string>();
    for (const descriptor of notepad.notes()) {
      noteTitles.set(descriptor.id, descriptor.title ?? "");
    }
    const models: ThreadViewModel[] = buildThreadViewModels(
      this.allThreads(),
      noteTitles,
      (thread) => {
        const doc = notepad.noteContent(thread.noteId);
        return doc ? jsonHasCommentMark(doc, thread.id) : false;
      },
    );
    this.commentsPanelEl.props.threads = models;
    this.commentsPanelEl.props.composer = this.commentsComposer;
    this.commentsPanelEl.props.activeThreadId = this.commentsActiveThreadId;
    void this.commentsPanelEl.next();
  }

  /** Comment-action refresh: fresh models + a decorations refresh meta on
   *  every expanded editor (counts/resolved state ride the anchor marks). */
  private refreshCommentsUI(): void {
    if (this.commentsPanelEl && this.notepad) {
      for (const handle of this.sections.values()) {
        this.flushSectionToNotepad(handle);
      }
    }
    this.refreshCommentsModels();
    for (const handle of this.sections.values()) {
      const editor = handle.editor;
      if (!editor || editor.isDestroyed) continue;
      editor.view.dispatch(refreshComments(editor.state));
    }
  }

  private buildCommentsPanel(): void {
    if (this.commentsPanelEl) return;
    const panel = makeCommentsPanelElement();
    panel.addClass("notepad-comments");
    // Props BEFORE connect: the gfc generator starts in connectedCallback
    // and only when every required prop is present — late assignments never
    // boot it (next() is a no-op while generation is null).
    panel.props.threads = [];
    panel.props.composer = null;
    panel.props.activeThreadId = null;
    panel.props.onSubmitComposer = (threadId, text) =>
      this.submitComposer(threadId, text);
    panel.props.onCancelComposer = () => this.cancelComposer();
    panel.props.onReply = (threadId, text) => this.replyToThread(threadId, text);
    panel.props.onEditComment = (threadId, commentId, text) =>
      this.editComment(threadId, commentId, text);
    panel.props.onDeleteComment = (threadId, commentId) =>
      this.deleteComment(threadId, commentId);
    panel.props.onResolveThread = (threadId, resolved) =>
      this.resolveThread(threadId, resolved);
    panel.props.onDeleteThread = (threadId) => this.deleteThread(threadId);
    panel.props.onOpenThread = (threadId) => this.jumpToThread(threadId);
    panel.props.onClose = () => this.closeCommentsPanel();
    this.commentsPanelEl = panel;
    // Phone: a tap-away scrim behind the sheet (desktop keeps the desktop
    // panel behavior — no scrim, close is the × / pane menu).
    if (Platform.isPhone) {
      const scrim = this.contentEl.createDiv("notepad-comments-scrim");
      scrim.addEventListener("click", () => this.closeCommentsPanel());
      this.commentsScrimEl = scrim;
      panel.addEventListener("pointerdown", this.onCommentsDragStart);
    }
    this.contentEl.appendChild(panel);
    this.contentEl.addClass("comments-open");
  }

  private openCommentsPanel(): void {
    this.buildCommentsPanel();
    this.refreshCommentsUI();
  }

  private closeCommentsPanel(): void {
    // A pending composer owns an anchor mark with no thread — discarding the
    // composer discards the mark (no invisible junk in the stored JSON).
    if (this.commentsComposer) this.cancelComposer();
    this.clearCommentsDragListeners();
    this.commentsDrag = null;
    this.commentsPanelEl?.setCssProps({ "--comments-drag-y": "" });
    this.commentsPanelEl?.removeClass("is-dragging");
    this.commentsScrimEl?.remove();
    this.commentsScrimEl = null;
    this.commentsPanelEl?.remove();
    this.commentsPanelEl = null;
    this.commentsActiveThreadId = null;
    this.contentEl.removeClass("comments-open");
  }

  /** Focus the start page's editor (cursor lands in its title node). The
   *  quick-create path opens the file before the view has finished mounting
   *  its sections, so wait briefly for the editor handle. Public for the
   *  plugin's quick "New um" flow (main.ts). */
  public async focusStartPage(timeoutMs = 1500): Promise<void> {
    const notepad = this.notepad;
    if (!notepad) return;
    const start = notepad.notes().find((n) => n.order === 0);
    if (!start) return;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      // The view may close (or reload its notepad) while waiting — stop then.
      if (this.notepad !== notepad) return;
      const editor = this.sections.get(start.id)?.editor;
      if (editor && !editor.isDestroyed) {
        editor.view.focus();
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
  }

  /** Bubble-menu «Comment»: mark the selection with a fresh id and open the
   *  panel composer. The thread itself is created on the first save. Public
   *  for the plugin command (main.ts «Add comment to selection»). */
  requestComment(): void {
    const editor = this.focusedEditor;
    if (!editor || editor.isDestroyed) return;
    const { state } = editor;
    const { selection } = state;
    if (selection.empty || !isTextSelection(selection)) return;
    if (state.schema.marks.comment == null) return;
    // One composer at a time: a second Comment request while the first
    // composer is pending would orphan the first anchor mark (its id is
    // dropped and no cancel path could ever remove it).
    if (this.commentsComposer) this.cancelComposer();
    const handle = [...this.sections.values()].find(
      (h) => h.editor === editor,
    );
    if (!handle || !this.notepad?.isNoteOpenable(handle.id)) return;
    // Anchors never overlap: setMark would replace an existing anchor (and
    // canceling the new composer would leave the old thread unlinked). When
    // the selection touches one, surface its thread instead.
    const { from, to } = selection;
    const overlapping = findCommentRanges(state.doc).find(
      (range) => range.from < to && range.to > from,
    );
    if (overlapping) {
      this.jumpToThread(overlapping.id);
      return;
    }
    const threadId = generateUmId();
    editor.commands.setComment({ id: threadId });
    // Some inline content forbids the mark (code-block rows allow hljsMark
    // only): setMark silently no-ops there, and opening the composer would
    // create a thread that is born "Anchor removed". Verify it landed.
    if (getCommentRanges(editor.state.doc, threadId).length === 0) {
      new Notice("Comments are not supported in this content");
      return;
    }
    this.commentsComposer = { threadId, noteId: handle.id };
    this.openCommentsPanel();
  }

  private submitComposer(threadId: string, text: string): void {
    const composer = this.commentsComposer;
    if (!composer || composer.threadId !== threadId) return;
    this.commentsComposer = null;
    const thread: CommentThread = {
      id: threadId,
      noteId: composer.noteId,
      resolved: false,
      comments: [
        {
          id: generateUmId(),
          author: commentAuthor(),
          content: text,
          createdAt: Date.now(),
        },
      ],
    };
    this.commentsActiveThreadId = threadId;
    this.mutateThreads([...this.allThreads(), thread]);
  }

  /** Composer canceled (empty submit, Esc, panel close): the anchor was
   *  never backed by a thread — remove the mark. Same fallback chain as a
   *  thread deletion: the page may already be collapsed (flushed with the
   *  pending mark, editor destroyed), so the stored JSON gets the strip.
   *  The removal is scheduled for the save chain right here: on the JSON
   *  path nothing else would (setNoteContent only dirties), and the unload
   *  path's own flush runs after this via onUnloadFile. */
  private cancelComposer(): void {
    const composer = this.commentsComposer;
    this.commentsComposer = null;
    if (!composer) return;
    this.removeAnchorFromPage(composer.noteId, composer.threadId);
    this.scheduleSave();
    this.refreshCommentsUI();
  }

  private replyToThread(threadId: string, text: string): void {
    this.updateThread(threadId, (thread) => {
      thread.comments.push({
        id: generateUmId(),
        author: commentAuthor(),
        content: text,
        createdAt: Date.now(),
      });
    });
  }

  private editComment(threadId: string, commentId: string, text: string): void {
    this.updateThread(threadId, (thread) => {
      const comment = thread.comments.find((c) => c.id === commentId);
      if (!comment) return;
      comment.content = text;
      comment.updatedAt = Date.now();
    });
  }

  private deleteComment(threadId: string, commentId: string): void {
    const threads = this.allThreads();
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return;
    if (thread.comments.length <= 1) {
      // The last comment went away — the thread is empty, delete it like
      // any other thread (which also lifts the anchor).
      this.deleteThread(threadId);
      return;
    }
    this.updateThread(threadId, (t) => {
      t.comments = t.comments.filter((c) => c.id !== commentId);
    });
  }

  private resolveThread(threadId: string, resolved: boolean): void {
    this.updateThread(threadId, (thread) => {
      thread.resolved = resolved;
      if (resolved) {
        thread.resolvedAt = Date.now();
      } else {
        delete thread.resolvedAt;
      }
    });
  }

  private deleteThread(threadId: string): void {
    const thread = this.allThreads().find((t) => t.id === threadId);
    if (!thread) return;
    this.removeThreadAnchorEverywhere(threadId);
    this.mutateThreads(this.allThreads().filter((t) => t.id !== threadId));
    if (this.commentsActiveThreadId === threadId) {
      this.commentsActiveThreadId = null;
    }
  }

  /** Lift a thread's anchor from one page: through the page editor when
   *  expanded (undoable, save scheduled by the transaction), otherwise by
   *  rewriting the stored JSON. Non-openable pages keep their content
   *  verbatim — a mark there becomes an orphan. */
  private removeAnchorFromPage(noteId: string, threadId: string): void {
    const notepad = this.notepad;
    if (!notepad) return;
    const editor = this.sections.get(noteId)?.editor;
    if (editor && !editor.isDestroyed) {
      editor.commands.unsetComment(threadId);
      return;
    }
    if (!notepad.isNoteOpenable(noteId)) return;
    const doc = notepad.noteContent(noteId);
    if (!doc) return;
    if (stripCommentMarkFromJson(doc, threadId)) {
      notepad.setNoteContent(noteId, doc);
    }
  }

  /** Lift the anchor mark of a deleted thread from EVERY openable page —
   *  not just the thread's home: a duplicated page carries a copy of the
   *  mark with the same id, and deletion must not leave a dead highlight
   *  there. */
  private removeThreadAnchorEverywhere(threadId: string): void {
    const notepad = this.notepad;
    if (!notepad) return;
    for (const descriptor of notepad.notes()) {
      if (!notepad.isNoteOpenable(descriptor.id)) continue;
      this.removeAnchorFromPage(descriptor.id, threadId);
    }
  }

  /** Panel card / anchor click: open the panel, expand the page if needed,
   *  scroll the anchor into view and highlight the card. */
  private jumpToThread(threadId: string): void {
    this.cancelScrollRestore();
    const thread = this.allThreads().find((t) => t.id === threadId);
    if (!thread) return;
    this.commentsActiveThreadId = threadId;
    this.openCommentsPanel();
    const handle = this.sections.get(thread.noteId);
    if (!handle) {
      this.refreshCommentsUI();
      return;
    }
    if (handle.editor == null) {
      void this.expandSection(thread.noteId, {
        focus: false,
        autofocus: false,
        morph: false,
      }).then(() => this.revealThreadAnchor(threadId));
      return;
    }
    this.revealThreadAnchor(threadId);
  }

  private revealThreadAnchor(threadId: string): void {
    const thread = this.allThreads().find((t) => t.id === threadId);
    const editor = thread
      ? this.sections.get(thread.noteId)?.editor
      : undefined;
    if (editor && !editor.isDestroyed) {
      const range = getCommentRanges(editor.state.doc, threadId)[0];
      if (range) {
        try {
          const coords = editor.view.coordsAtPos(range.to);
          const editorScroller = editor.view.dom.closest(".texto-editor");
          if (editorScroller) this.scrollContainerTo(editorScroller, coords.top);
          if (this.scrollerEl) this.scrollContainerTo(this.scrollerEl, coords.top);
        } catch (err) {
          // Position drift after edits — keep the panel as-is.
          console.error("Failed to scroll to comment anchor:", err);
        }
      }
    }
    this.refreshCommentsUI();
  }

  /** Scroll a scrollable ancestor so the viewport coordinate `docTop` sits
   *  about a third from the container's top. */
  // ── Bubble menus (desktop, per expanded section) ──

  private createBubbleMenus(editor: Editor, handle: SectionHandle): void {
    const bubbleMenuBarEl = makeBubbleMenuBarElement();
    const tableBubbleMenuEl = makeTableBubbleMenuElement();
    const tableCellsBubbleMenuEl = makeTableCellsBubbleMenuElement();
    const mediaBubbleMenuEl = makeMediaBubbleMenuElement();
    bubbleMenuBarEl.addClass("bubble-menu-bar-host");
    tableBubbleMenuEl.addClass("table-bubble-menu-bar-host");
    tableCellsBubbleMenuEl.addClass("bubble-menu-bar-host");
    mediaBubbleMenuEl.addClass("bubble-menu-bar-host");
    handle.bubbleEls = [
      bubbleMenuBarEl,
      tableBubbleMenuEl,
      tableCellsBubbleMenuEl,
      mediaBubbleMenuEl,
    ];
    handle.tableBubbleEl = tableBubbleMenuEl;
    this.contentEl.appendChild(bubbleMenuBarEl);
    this.contentEl.appendChild(mediaBubbleMenuEl);
    // Table controls dock into the toolbar (like mobile); there is no
    // floating table bubble menu anymore. The cells-format bubble element
    // lives inside its tippy popup once the plugin below is registered (it
    // is detached from contentEl on first show), so park it in the DOM
    // until then.
    this.contentEl.appendChild(tableCellsBubbleMenuEl);
    this.contentEl.appendChild(mediaBubbleMenuEl);
    bubbleMenuBarEl.props.editor = editor;
    tableBubbleMenuEl.props.editor = editor;
    tableCellsBubbleMenuEl.props.editor = editor;
    tableCellsBubbleMenuEl.props.pluginKey = `nb-table-cells-${handle.id}`;
    mediaBubbleMenuEl.props.editor = editor;
    // Required prop of the media menu (open/delete actions route through
    // the app); without it the element's generator never starts.
    mediaBubbleMenuEl.props.app = this.app;

    editor.registerPlugin(
      bubbleMenuPlugin({
        pluginKey: `nb-text-${handle.id}`,
        editor,
        element: bubbleMenuBarEl,
        shouldShow: function (
          this: BubbleMenuView,
          { editor, state, from, to }: ShouldShowProps,
        ) {
          const selection = state.selection;
          const hasFocus =
            editor.view.hasFocus() ||
            (this.tippy?.popper ?? this.element).contains(
              document.activeElement,
            );
          if (!hasFocus || !editor.isEditable || this.isMousePressed)
            return false;
          if (isMediaNodeSelection(state)) return false;
          // Property fields carry no formatting — the text menu stays away.
          if (selectionInProperty(state.doc, state.selection)) return false;
          // Wiki-link territory (active «[[» suggest session or a committed
          // link's label) carries no formatting controls — owner claim,
          // wikilinks round 7.
          if (selectionInWikiContext(state)) return false;
          // Code blocks accept no marks (schema `marks: ""`) — formatting
          // buttons can't do anything inside one.
          if (selectionInCodeBlock(state)) return false;
          const inTable = isInTable(state);
          // Selected text — the text menu serves it even inside a table.
          if (inTable && !selection.empty && isTextSelection(selection))
            return true;
          if (selection instanceof CellSelection) return false;
          if (inTable) return false;
          if (selection.empty) return false;
          return state.doc.textBetween(from, to).length > 0;
        },
        // the bar exceeds tippy's 350px default max-width (button compression)
        tippyOptions: { maxWidth: "none", placement: "top", offset: [0, 8] },
      }),
    );

    // Table controls live in the toolbar (rebuildToolbar docks
    // handle.tableBubbleEl while the focus is in a table). This floating
    // plugin serves only the multi-cell selection: text formatting applied
    // to every selected cell.
    editor.registerPlugin(
      bubbleMenuPlugin({
        pluginKey: `nb-table-cells-${handle.id}`,
        editor,
        element: tableCellsBubbleMenuEl,
        shouldShow: function (
          this: BubbleMenuView,
          { editor, state }: ShouldShowProps,
        ) {
          const hasFocus =
            editor.view.hasFocus() ||
            (this.tippy?.popper ?? this.element).contains(
              document.activeElement,
            );
          if (!hasFocus || !editor.isEditable || this.isMousePressed)
            return false;
          const selection = state.selection;
          return (
            selection instanceof CellSelection &&
            getTableMenuState(state).multiCell
          );
        },
        tippyOptions: { placement: "top", offset: [0, 8] },
      }),
    );

    editor.registerPlugin(
      bubbleMenuPlugin({
        pluginKey: `nb-media-${handle.id}`,
        editor,
        element: mediaBubbleMenuEl,
        shouldShow: function (
          this: BubbleMenuView,
          { editor, state }: ShouldShowProps,
        ) {
          const hasFocus =
            editor.view.hasFocus() ||
            (this.tippy?.popper ?? this.element).contains(
              document.activeElement,
            );
          if (!hasFocus || !editor.isEditable || this.isMousePressed)
            return false;
          return isMediaNodeSelection(state);
        },
        // the bar exceeds tippy's 350px default max-width (button compression)
        tippyOptions: { maxWidth: "none", placement: "top", offset: [0, 8] },
      }),
    );
  }

  // ── Phone: page sheet (⋯ menu, design S3), move mode (S6) ──

  private openPageMenu(id: string, anchor: HTMLElement): void {
    const notepad = this.notepad;
    const descriptor = notepad?.note(id);
    if (!notepad || !descriptor) return;
    const menu = new Menu().setUseNativeMenu(false);
    menu.addItem((item) => item
      .setTitle(textForLocale("Export page as website", "Экспортировать страницу как сайт"))
      .setIcon("globe")
      .onClick(() => NotepadView.onPageExportRequested?.(this, id)));
    if (descriptor.order !== 0 && notepad.isNoteOpenable(id)) {
      menu.addSeparator();
      menu.addItem((item) => item
        .setTitle(textForLocale("Delete page", "Удалить страницу"))
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => this.deleteNote(id)));
    }
    const rect = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: rect.right, y: rect.bottom });
  }

  /** The bottom sheet for one page: navigation on top ("All pages", "Find
   *  in document"), then the page actions, delete last (red). Entered from
   *  the ⋯ of a page header or a long-press on a collapsed row. The
   *  long-press entry swallows the release click that would otherwise land
   *  on the sheet; the ⋯ entry needs no such guard. */
  private openPageSheet(id: string, opts?: { swallowReleaseClick?: boolean }): void {
    if (!Platform.isPhone) return;
    const notepad = this.notepad;
    const descriptor = notepad?.note(id);
    if (!notepad || !descriptor) return;
    // A sheet over an open keyboard fights it for the bottom of the screen.
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.closeSheet();

    const scrim = this.contentEl.createDiv("notepad-sheet-scrim");
    scrim.addEventListener("click", () => this.closeSheet());
    const sheet = this.contentEl.createDiv("notepad-sheet");
    this.sheetScrimEl = scrim;
    this.sheetEl = sheet;

    sheet.createDiv("notepad-sheet-grab");
    // Bottom-sheet contract: swipe DOWN dismisses (the grab handle is the
    // affordance, the whole sheet is the target); a small drag springs
    // back. Armed per open, torn down with the sheet.
    sheet.addEventListener("pointerdown", this.onSheetDragStart);
    const head = sheet.createDiv("notepad-sheet-head");
    const title = (descriptor.title ?? "").trim();
    const titleEl = head.createDiv("notepad-sheet-title");
    if (title) titleEl.setText(title);
    else {
      titleEl.addClass("is-empty");
      titleEl.setText(textForLocale("Page", "Страница"));
    }
    const words = this.countNoteWords(id);
    const meta: string[] = [];
    const modifiedAt = descriptor.modifiedAt ?? this.file?.stat.mtime;
    if (modifiedAt != null) meta.push(formatPageDate(modifiedAt, "L LT"));
    meta.push(formatPageWordCount(words));
    if (descriptor.order > 0) meta.push(`page ${descriptor.order}`);
    head.createDiv("notepad-sheet-meta").setText(meta.join(" · "));

    const addRow = (
      icon: string,
      label: string,
      onClick: () => void,
      cls?: string,
    ): HTMLElement => {
      const row = createEl("button", {
        cls: cls ? `notepad-sheet-row ${cls}` : "notepad-sheet-row",
      });
      setIcon(row, icon);
      row.createSpan({ text: label });
      row.addEventListener("click", () => {
        this.closeSheet();
        onClick();
      });
      sheet.appendChild(row);
      return row;
    };
    const addDivider = () => sheet.createDiv("notepad-sheet-divider");

    addRow("list", textForLocale("All pages", "Все страницы"), () => this.setNavOpen(true, { animate: true }));
    addRow("search", textForLocale("Search in notebook", "Поиск в блокноте"), () => this.openNotepadSearch());
    addRow("message-square", textForLocale("Comments", "Комментарии"), () => this.openCommentsPanel());
    addDivider();
    addRow("globe", textForLocale("Export page as website", "Экспортировать страницу как сайт"), () =>
      NotepadView.onPageExportRequested?.(this, id),
    );
    addRow("plus", textForLocale("New page below", "Новая страница ниже"), () => this.addNoteAfter(id));
    if (notepad.isNoteOpenable(id) && descriptor.order !== 0) {
      addRow("copy", textForLocale("Duplicate page", "Дублировать страницу"), () => this.duplicateNote(id));
      addRow("arrow-up-down", textForLocale("Move page…", "Переместить страницу…"), () => this.enterMoveMode(id));
    }
    if (descriptor.order !== 0) {
      addRow(
        notepad.isExpanded(id) ? "chevron-down" : "chevron-up",
        notepad.isExpanded(id) ? "Collapse page" : "Expand page",
        () => this.toggleSection(id),
      );
    }
    if (notepad.isNoteOpenable(id) && descriptor.order !== 0) {
      addDivider();
      addRow("trash-2", textForLocale("Delete page", "Удалить страницу"), () => this.deleteNote(id), "is-danger");
    }

    window.addEventListener(
      "keydown",
      (this.sheetKeyDown = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.closeSheet();
        }
      }),
      true,
    );
    // The opening long-press ends ON the sheet: the browser synthesizes a
    // click at the release point, which would fire whatever sits under the
    // finger — page content or the scrim (worst case through the scrim's
    // own handler). Swallow only OUTSIDE the sheet for a beat: a tap on a
    // sheet row within that window is a genuine fast interaction. The ⋯
    // entry has no stray release click — quick scrim taps must close it.
    if (opts?.swallowReleaseClick) {
      this.sheetSwallow = (event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest?.(".notepad-sheet")) return;
        event.preventDefault();
        event.stopPropagation();
      };
      document.addEventListener("click", this.sheetSwallow, {
        capture: true,
      });
      const swallow = this.sheetSwallow;
      window.setTimeout(
        () => document.removeEventListener("click", swallow, true),
        450,
      );
    }
  }

  private sheetKeyDown: ((event: KeyboardEvent) => void) | null = null;
  private sheetSwallow: ((event: Event) => void) | null = null;

  private closeSheet(): void {
    if (this.sheetKeyDown != null) {
      window.removeEventListener("keydown", this.sheetKeyDown, true);
      this.sheetKeyDown = null;
    }
    if (this.sheetSwallow != null) {
      document.removeEventListener("click", this.sheetSwallow, true);
      this.sheetSwallow = null;
    }
    if (this.sheetDrag != null) {
      // The drag lives on window listeners; the sheet is going away —
      // release them, or a mid-drag close (Esc) leaves them dangling.
      this.clearSheetDragListeners();
      this.sheetDrag = null;
    }
    this.sheetEl?.remove();
    this.sheetEl = null;
    this.sheetScrimEl?.remove();
    this.sheetScrimEl = null;
  }

  // ── Sheet swipe-down dismiss (bottom-sheet contract) ──

  private sheetDrag: {
    pointerId: number;
    startX: number;
    startY: number;
    dy: number;
    active: boolean;
    sheet: HTMLElement;
  } | null = null;

  /** Past this downward travel a release dismisses; below it springs back. */
  private static readonly SHEET_DISMISS_PX = 96;

  private onSheetDragStart = (event: PointerEvent): void => {
    if (this.sheetDrag || !this.sheetEl) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // Scrolled sheet content owns a downward gesture (there is something
    // above to reveal); dismissal starts only from the top.
    if (this.sheetEl.scrollTop > 0) return;
    this.sheetDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dy: 0,
      active: false,
      sheet: this.sheetEl,
    };
    window.addEventListener("pointermove", this.onSheetDragMove);
    window.addEventListener("pointerup", this.onSheetDragEnd);
    window.addEventListener("pointercancel", this.onSheetDragEnd);
    window.addEventListener("touchmove", this.onSheetDragTouchMove, {
      passive: false,
    });
  };

  /** Keeps the gesture away from native scrolling while the sheet is being
   *  dragged (the pointerup of a dragged touch must not click a row). */
  private onSheetDragTouchMove = (event: TouchEvent): void => {
    if (this.sheetDrag?.active) event.preventDefault();
  };

  private onSheetDragMove = (event: PointerEvent): void => {
    const drag = this.sheetDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = event.clientY - drag.startY;
    const dx = event.clientX - drag.startX;
    if (!drag.active) {
      if (dy > 10 && Math.abs(dy) > Math.abs(dx)) {
        drag.active = true;
      } else if (Math.abs(dx) > 10 || dy < -10) {
        // Horizontal or upward: a scroll/caret gesture, not a dismissal.
        this.clearSheetDragListeners();
        this.sheetDrag = null;
        return;
      } else {
        return;
      }
    }
    drag.dy = Math.max(dy, 0);
    drag.sheet.setCssProps({ "--sheet-drag-y": `${drag.dy}px` });
  };

  private onSheetDragEnd = (event: PointerEvent): void => {
    const drag = this.sheetDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    this.clearSheetDragListeners();
    this.sheetDrag = null;
    if (!drag.active) return;
    const dismiss =
      event.type === "pointerup" && drag.dy > NotepadView.SHEET_DISMISS_PX;
    if (dismiss) {
      // Slide the sheet out the way the finger pushed it, then close. The
      // hard timeout covers frozen WAAPI (hidden pane) — same as the fold
      // morph's guard.
      const anim = drag.sheet.animate(
        [
          { transform: `translateY(${drag.dy}px)`, opacity: "1" },
          { transform: "translateY(100%)", opacity: "0.4" },
        ],
        { duration: 150, easing: "ease-in", fill: "forwards" },
      );
      anim.finished
        .then(() => this.closeSheet())
        .catch(() => this.closeSheet());
      window.setTimeout(() => this.closeSheet(), 400);
    } else {
      // Spring back to rest.
      drag.sheet.setCssProps({ "--sheet-drag-y": "" });
      drag.sheet.animate(
        [
          { transform: `translateY(${drag.dy}px)` },
          { transform: "translateY(0px)" },
        ],
        { duration: 180, easing: "ease-out" },
      );
    }
  };

  private clearSheetDragListeners(): void {
    window.removeEventListener("pointermove", this.onSheetDragMove);
    window.removeEventListener("pointerup", this.onSheetDragEnd);
    window.removeEventListener("pointercancel", this.onSheetDragEnd);
    window.removeEventListener("touchmove", this.onSheetDragTouchMove);
  }

  /** Past this downward travel a release dismisses; below it springs back. */
  private static readonly COMMENTS_DISMISS_PX = 96;

  private commentsDrag: {
    pointerId: number;
    startX: number;
    startY: number;
    dy: number;
    active: boolean;
    panel: CommentsPanelElement;
  } | null = null;

  /** Phone drag-dismiss of the comments sheet (the .notepad-sheet gesture):
   *  a downward push slides the sheet with the finger; past the threshold a
   *  release dismisses, otherwise it springs back. Engages from the grab
   *  strip / header, or when the list cannot scroll up any further — the
   *  scroll position owns the gesture otherwise. */
  private onCommentsDragStart = (event: PointerEvent): void => {
    const panel = this.commentsPanelEl;
    if (!panel || this.commentsDrag) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    const fromChrome = target?.closest(".ins-comments-head, .ins-comments-grab") != null;
    // Inputs own their gestures (caret drag, selection) — never dismiss.
    if (!fromChrome && target?.closest("input, textarea")) return;
    if (!fromChrome) {
      const list = panel.querySelector(".ins-comments-panel");
      if (list && list.scrollTop > 0) return;
    }
    this.commentsDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dy: 0,
      active: false,
      panel,
    };
    window.addEventListener("pointermove", this.onCommentsDragMove);
    window.addEventListener("pointerup", this.onCommentsDragEnd);
    window.addEventListener("pointercancel", this.onCommentsDragEnd);
    window.addEventListener("touchmove", this.onCommentsDragTouchMove, {
      passive: false,
    });
  };

  private onCommentsDragTouchMove = (event: TouchEvent): void => {
    if (this.commentsDrag?.active) event.preventDefault();
  };

  private onCommentsDragMove = (event: PointerEvent): void => {
    const drag = this.commentsDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = event.clientY - drag.startY;
    const dx = event.clientX - drag.startX;
    if (!drag.active) {
      if (dy > 10 && Math.abs(dy) > Math.abs(dx)) {
        drag.active = true;
        drag.panel.addClass("is-dragging");
      } else if (Math.abs(dx) > 10 || dy < -10) {
        // Horizontal or upward: a scroll/caret gesture, not a dismissal.
        this.clearCommentsDragListeners();
        this.commentsDrag = null;
        return;
      } else {
        return;
      }
    }
    drag.dy = Math.max(dy, 0);
    drag.panel.setCssProps({ "--comments-drag-y": `${drag.dy}px` });
  };

  private onCommentsDragEnd = (event: PointerEvent): void => {
    const drag = this.commentsDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    this.clearCommentsDragListeners();
    this.commentsDrag = null;
    if (!drag.active) return;
    const dismiss =
      event.type === "pointerup" &&
      drag.dy > NotepadView.COMMENTS_DISMISS_PX;
    drag.panel.removeClass("is-dragging");
    if (dismiss) {
      const anim = drag.panel.animate(
        [
          { transform: `translateY(${drag.dy}px)`, opacity: "1" },
          { transform: "translateY(100%)", opacity: "0.4" },
        ],
        { duration: 150, easing: "ease-in", fill: "forwards" },
      );
      anim.finished
        .then(() => this.closeCommentsPanel())
        .catch(() => this.closeCommentsPanel());
      window.setTimeout(() => this.closeCommentsPanel(), 400);
    } else {
      drag.panel.setCssProps({ "--comments-drag-y": "" });
      drag.panel.animate(
        [
          { transform: `translateY(${drag.dy}px)` },
          { transform: "translateY(0px)" },
        ],
        { duration: 180, easing: "ease-out" },
      );
    }
  };

  private clearCommentsDragListeners(): void {
    window.removeEventListener("pointermove", this.onCommentsDragMove);
    window.removeEventListener("pointerup", this.onCommentsDragEnd);
    window.removeEventListener("pointercancel", this.onCommentsDragEnd);
    window.removeEventListener("touchmove", this.onCommentsDragTouchMove);
  }

  /** The "Move…" fallback (design S6): the row lifts and a chip names the
   *  mode; the next tap on another row lands the page after it. Tapping the
   *  lifted row, the chip, or Esc cancels. */
  private enterMoveMode(id: string): void {
    const descriptor = this.notepad?.note(id);
    if (!descriptor || descriptor.order === 0) return;
    if (!this.notepad?.isNoteOpenable(id)) return;
    this.exitMoveMode();
    this.moveModeId = id;
    this.sections.get(id)?.root.addClass("is-dragging");
    const chip = this.contentEl.createDiv("notepad-move-chip");
    chip.setText("Move page · tap the destination");
    chip.addEventListener("click", () => this.exitMoveMode());
    this.moveChipEl = chip;
    window.addEventListener("keydown", (this.moveModeKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.exitMoveMode();
      }
    }), true);
  }

  private moveModeKeyDown: ((event: KeyboardEvent) => void) | null = null;

  private exitMoveMode(): void {
    if (this.moveModeKeyDown != null) {
      window.removeEventListener("keydown", this.moveModeKeyDown, true);
      this.moveModeKeyDown = null;
    }
    this.moveChipEl?.remove();
    this.moveChipEl = null;
    if (this.moveModeId != null) {
      this.sections.get(this.moveModeId)?.root.removeClass("is-dragging");
      this.moveModeId = null;
    }
  }

  /** Capture-phase click handler (armed in onOpen): while move mode is on,
   *  a tap on a page row inserts the lifted page after it and swallows the
   *  tap so no fold/expand fires underneath. Expanded pages are legitimate
   *  destinations too — above all the always-expanded title page, the only
   *  way to reach the top slot. */
  private onMoveModeClick(event: MouseEvent): void {
    if (this.moveModeId == null) return;
    const sectionEl = (event.target as HTMLElement | null)?.closest?.(
      ".notepad-section",
    );
    if (!sectionEl) return;
    event.preventDefault();
    event.stopPropagation();
    let tappedId: string | null = null;
    for (const [id, handle] of this.sections) {
      if (handle.root === sectionEl) {
        tappedId = id;
        break;
      }
    }
    if (tappedId == null) return;
    const movingId = this.moveModeId;
    this.exitMoveMode();
    if (tappedId === movingId) return; // tap on the lifted row — cancel
    const toIndex = moveTargetIndex(
      this.notepad?.notes() ?? [],
      movingId,
      tappedId,
    );
    if (toIndex == null) return;
    if (this.notepad?.moveNote(movingId, toIndex)) {
      this.render();
      void this.flushSave("move-page");
    }
  }

  // ── Phone: horizontal table scroll state (design S8) ──

  private onTableWrapperScrolled(wrapper: Element): void {
    const el = wrapper.instanceOf(HTMLElement) ? wrapper : null;
    if (el) this.syncWrapperScrollState([el]);
  }

  /** Refresh the edge-fade state of every table on a page (called once the
   *  page is painted and on window resizes). */
  private syncPhoneTableWrappers(handle: SectionHandle): void {
    if (!handle.body.isConnected) return;
    this.syncWrapperScrollState([
      ...handle.body.querySelectorAll<HTMLElement>(".table-wrapper"),
    ]);
  }

  /** Sync the visual scroll-state classes of table wrappers. The wrappers
   *  live INSIDE the ProseMirror editable DOM: an attribute write here is
   *  seen by PM's DOMObserver, which reads it as a foreign DOM change and
   *  resets a freshly dispatched TextoCellSelection to a caret (reproduced
   *  on-device: the multi-cell selection died ~18ms after dispatch, exactly
   *  at the sync's rAF). The writes never touch the document, so they run
   *  with the observer suspended — the same stop/takeRecords/start pattern
   *  PM itself uses around its own DOM writes. */
  private syncWrapperScrollState(wrappers: HTMLElement[]): void {
    if (wrappers.length === 0) return;
    const view = this.focusedEditor?.view ?? null;
    const domObserver = (
      view as unknown as {
        domObserver?: { stop(): void; start(): void };
      } | null
    )?.domObserver;
    const write = () => {
      for (const wrapper of wrappers) syncScrollShadow(wrapper);
    };
    if (domObserver) {
      domObserver.stop();
      try {
        write();
      } finally {
        domObserver.start();
      }
    } else {
      write();
    }
  }

  private tableSyncScheduled = false;

  /** One table-state sync per frame at most (transaction-driven calls). */
  private schedulePhoneTableSync(handle: SectionHandle): void {
    if (this.tableSyncScheduled) return;
    this.tableSyncScheduled = true;
    window.requestAnimationFrame(() => {
      this.tableSyncScheduled = false;
      this.syncPhoneTableWrappers(handle);
    });
  }

  // ── Notes ──

  addNote(): void {
    const notepad = this.notepad;
    if (!notepad) return;
    const notes = notepad.notes();
    const lastId = notes[notes.length - 1]?.id;
    const added = notepad.addNote(lastId, "");
    // Open the new page for editing right away and remember it expanded.
    notepad.setExpanded(added.id, true);
    this.insertAddedNote(added.id);
    void this.flushSave("add-note");
  }

  /** Insert a new note right after the given section (per-section + control). */
  private addNoteAfter(id: string): void {
    const notepad = this.notepad;
    if (!notepad || !notepad.note(id)) return;
    const added = notepad.addNote(id, "");
    notepad.setExpanded(added.id, true);
    this.insertAddedNote(added.id);
    void this.flushSave("add-note");
  }

  private insertAddedNote(id: string): void {
    const notepad = this.notepad;
    const sections = this.sectionsEl;
    const descriptor = notepad?.note(id);
    if (!notepad || !sections || !descriptor) return;
    this.cancelScrollRestore();
    const notes = notepad.notes();
    const next = notes[notes.findIndex((note) => note.id === id) + 1];
    const before = (next && this.sections.get(next.id)?.root) || sections.querySelector(":scope > .notepad-add-note");
    sections.insertBefore(this.buildSection(id, descriptor.title ?? "", descriptor.order), before ?? null);
    for (const note of notes) {
      const section = this.sections.get(note.id)?.root;
      if (!section) continue;
      const order = section.querySelector<HTMLElement>(".notepad-section-order");
      if (order) order.setText(note.order > 0 ? String(note.order) : "");
    }
    this.rebuildNavList();
    void this.expandSection(id, { focus: true, autofocus: false, morph: false });
  }

  /** Deep-copy a page right after the original (image assets stay shared).
   *  The title page cannot be duplicated (spec 9.1); neither can a page
   *  this editor cannot interpret — its content is preserved as-is. */
  private duplicateNote(id: string): void {
    const notepad = this.notepad;
    const descriptor = notepad?.note(id);
    if (!notepad || !descriptor) return;
    if (descriptor.order === 0 || !notepad.isNoteOpenable(id)) return;
    const copy = notepad.duplicateNote(id);
    if (!copy) return;
    // The copy is a new note: spec um-cli §4.5 — a transfer between notes
    // gets fresh ids in the target. duplicateNote copies the content JSON
    // verbatim (ids included); the per-editor id net cannot see
    // cross-page duplicates, so the copy is re-tagged here.
    const copyContent = notepad.noteContent(copy.id);
    if (copyContent != null) {
      notepad.setNoteContent(copy.id, reassignBlockIds(copyContent));
    }
    this.render();
    void this.flushSave("duplicate-note");
  }

  /** Remove a section's note after an explicit confirmation. Right after the
   *  deletion an Undo notice offers to put it back (the save chain keeps the
   *  delete and undo writes in order). The title page cannot be deleted
   *  (spec 9.1); neither can a page this editor cannot interpret. */
  private deleteNote(id: string): void {
    const notepad = this.notepad;
    const descriptor = notepad?.note(id);
    if (!notepad || !descriptor) return;
    if (descriptor.order === 0 || !notepad.isNoteOpenable(id)) return;

    new ConfirmModal(this.app, {
      title: textForLocale("Delete page", "Удалить страницу"),
      message: textForLocale("The page will be deleted. Continue?", "Страница будет удалена. Продолжить?"),
      confirmText: textForLocale("Delete", "Удалить"),
      cancelText: textForLocale("Cancel", "Отмена"),
      onConfirm: () => {
        if (this.notepad == null || this.notepad.note(id) == null) return;
        const removed = this.notepad.removeNote(id);
        if (removed == null) return;
        this.pendingExpansions.delete(id);
        this.render();
        void this.flushSave("delete-note");

        const name = removed.descriptor.title?.trim();
        const notice = new Notice(
          name ? `Page "${name}" deleted` : textForLocale("Page deleted", "Страница удалена"),
          7000,
        );
        this.addNoticeAction(notice, textForLocale("Undo", "Отменить"), () => {
          if (this.notepad == null) return;
          // The restored descriptor carries its persisted expanded flag.
          this.notepad.restoreNote(removed);
          this.render();
          void this.flushSave("undo-delete");
        });
      },
    }).open();
  }

  /** Attach an action button to a notice: the native Notice.addAction when
   *  the runtime has it, otherwise a plain button inside the notice. */
  private addNoticeAction(notice: Notice, title: string, cb: () => void): void {
    const withAction = notice as unknown as {
      addAction?: (
        icon: string,
        title: string,
        cb: (evt: MouseEvent) => unknown,
      ) => HTMLElement;
    };
    if (typeof withAction.addAction === "function") {
      withAction.addAction("undo", title, cb);
      return;
    }
    // `messageEl` arrived in Obsidian 1.8.7; runtimes older than that
    // (minAppVersion is 1.6.6) only carry the deprecated `noticeEl`. The
    // local type reads both without referencing the deprecated declaration.
    const container = notice as { messageEl?: HTMLElement; noticeEl: HTMLElement };
    const btn = (container.messageEl ?? container.noticeEl).createEl("button", {
      text: title,
      cls: "notepad-notice-action",
    });
    btn.addEventListener("click", () => {
      cb();
      notice.hide();
    });
  }

  // ── Saving ──

  /** Saves are chained: two flushes racing (e.g. delete's write still in
   *  flight when Undo fires) must land on disk in trigger order, or the
   *  older snapshot can overwrite the newer one. */
  private saveChain: Promise<void> = Promise.resolve();

  private scheduleSave(): void {
    if (this.saveTimer != null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, AUTOSAVE_DELAY);
    // The lease must exist while unsaved changes exist (protocol §9.2):
    // every edit path lands here, so this is the single create chokepoint.
    void this.lease.sync();
  }

  private async flushSave(
    trigger = "autosave",
    force = false,
    bypassExternalCheck = false,
  ): Promise<void> {
    const run = this.saveChain.then(() =>
      this.writePendingChanges(trigger, force, bypassExternalCheck),
    );
    this.saveChain = run.catch(() => {});
    return run;
  }

  private async writePendingChanges(
    trigger: string,
    force = false,
    bypassExternalCheck = false,
  ): Promise<void> {
    const notepad = this.notepad;
    const file = this.file;
    if (!notepad || !file) return;
    if (this.saveTimer != null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    this.fixBlockIdConflicts(trigger);
    for (const handle of this.sections.values()) {
      this.flushSectionToNotepad(handle);
    }
    // The flush above synced titles edited in expanded pages — the nav
    // must follow on save, without waiting for a collapse. The signature
    // compare skips the rebuild when nothing actually changed.
    this.syncNavTitles();
    if (!force && notepad.dirtyNotes.size === 0 && !notepad.structureChanged) {
      this.dirty = false;
      // Clean document: a lease must not outlive the dirty state (the
      // sync-finished-after-save race is closed here too). Awaited so a
      // teardown flush and its callers see the sidecar actually gone.
      await this.lease.release();
      return;
    }

    // Lock-protocol gate (issues/um-lock-lease, spec §9.2): an autosave
    // must not overwrite a live foreign commit lock (defer, retried on the
    // regular schedule) or another editor's dirty lease (that IS the
    // conflict — the same FileChangedModal resolves it). A stale sidecar
    // is broken here per the recovery rules. This gate is never bypassed,
    // not even by the keep-local external-check bypass: "keep my changes"
    // is a choice against the disk version, not against a live foreign
    // editor holding unsaved state.
    const teardownFlush = trigger === "unload-file" || trigger === "close";
    // The lock protocol runs where a second local writer can exist — the
    // desktop CLI. On mobile (no node host) there is no CLI, and sidecars
    // synced from a desktop are foreign noise that would only delay the
    // autosave: skip the gate entirely (issues/lock-protocol-mobile-scope).
    // Cross-device conflicts stay on the external-change-watch path below.
    if (detectNodeLockHost() != null) {
      let lockGate = await resolveUmLockGate(
        this.app.vault,
        file.path,
        detectNodeLockHost(),
        this.lease.currentOpId(),
      );
      if (teardownFlush && lockGate.action !== "proceed") {
        // Closing view: no scheduled retry and no dialog can survive the
        // teardown — wait out a millisecond-scale commit lock briefly;
        // anything longer (a fresh cross-host sidecar, an unreadable one,
        // a live foreign lease) gets the recovery rescue below. Every
        // blocked close-time result rescues — dropping the dirty pages
        // silently is not an option (spec §9.1, PR #26 review).
        lockGate = await this.settleGateForTeardown(file, lockGate);
      }
      if (teardownFlush && lockGate.action !== "proceed") {
        await this.rescueUnsavedToTemp(file, notepad.serialize());
        await logDiagEvent(
          this.app.vault,
          `um-unsaved rescued to temp path=${file.path} trigger=${trigger}`,
        );
        return;
      }
      if (lockGate.action === "defer") {
        if (this.file === file) this.scheduleSave();
        await logDiagEvent(
          this.app.vault,
          `um-save deferred path=${file.path} reason=${lockGate.reason} trigger=${trigger}`,
        );
        return;
      }
      if (lockGate.action === "conflict") {
        if (this.file === file) this.openConflictModal();
        await logDiagEvent(
          this.app.vault,
          `um-save blocked by foreign lease path=${file.path} trigger=${trigger}`,
        );
        return;
      }
    }

    // Pre-write gate (issues/um-external-change-watch): a flush trigger can
    // fire after an external change the watcher never processed (lost
    // "modify" event, event during a debounce window). Writing now would
    // silently overwrite that version — the 2026-11-05 issues.um incident.
    // Re-check the disk right before every real write and route an
    // unobserved external change into the conflict dialog instead.
    const decision = resolveExternalWrite({
      diskFingerprint: await umFingerprint(this.app.vault, file),
      savedFingerprint: notepad.savedFingerprint,
      conflictModalOpen: this.conflictModalOpen,
      bypassExternalCheck,
    });
    if (decision.action === "block") return;
    if (decision.action === "modal") {
      // The view may have switched files while the save chain awaited —
      // the dialog belongs to the file this flush was captured for. And a
      // teardown flush (unload-file/close) must not raise UI: the dialog's
      // resolution would race the view's death. Skipping the write keeps
      // the disk version intact (safe direction) — same as pressing Esc.
      const teardown = trigger === "unload-file" || trigger === "close";
      if (!teardown && this.file === file) this.openConflictModal();
      return;
    }

    // Clear the flags before the write, not after: writeUmFile serializes
    // synchronously, so the snapshot covers exactly this dirty state, while
    // an edit landing during the disk wait (e.g. flushed by a collapse)
    // keeps its flag and is written by the next save.
    const dirtySnapshot = new Set(notepad.dirtyNotes);
    const structureSnapshot = notepad.structureChanged;
    notepad.dirtyNotes.clear();
    notepad.structureChanged = false;
    this.dirty = false;

    try {
      await writeUmFile(file, this.app.vault, notepad, trigger);
    } catch (err) {
      // Nothing reached the disk — restore the flags so the next flush
      // retries the same content.
      for (const id of dirtySnapshot) notepad.dirtyNotes.add(id);
      notepad.structureChanged = structureSnapshot || notepad.structureChanged;
      this.dirty = true;
      new Notice(`Failed to save notebook: ${String(err)}`);
      return;
    }
    // The flush succeeded: release the lease only when the document came
    // out clean — an edit landing during the disk wait re-marked dirty
    // (its scheduleSave found the lease held and no-op'ed), and releasing
    // would leave those newer edits unprotected until the next keystroke
    // (PR #26 review).
    const stillDirty =
      notepad.dirtyNotes.size > 0 || notepad.structureChanged || this.dirty;
    if (!stillDirty) await this.lease.release();
    // The flushed pages may have changed anchor presence (text deleted or
    // undone) or the page set (deletion) — the open panel must follow.
    this.refreshCommentsModels();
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
   *  while a foreign holder blocks the write — park the serialized
   *  notepad in a temp copy next to the file (same policy as the write
   *  path: never delete the only good copy) and tell the user. */
  private async rescueUnsavedToTemp(file: TFile, bytes: Uint8Array): Promise<void> {
    try {
      const slash = file.path.lastIndexOf("/");
      const dir = slash === -1 ? "" : file.path.slice(0, slash + 1);
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const tmpPath = `${dir}.${file.name}.${unique}.tmp`;
      await this.app.vault.adapter.writeBinary(tmpPath, bytes.slice().buffer);
      new Notice(
        `Unsaved changes were rescued to ${tmpPath} — the file was locked by another editor.`,
      );
    } catch (err) {
      new Notice(`Failed to rescue unsaved changes: ${String(err)}`);
    }
  }

  // ── External changes ──

  private onFileMaybeExternallyChanged(): void {
    if (this.externalChangeTimer != null) {
      window.clearTimeout(this.externalChangeTimer);
    }
    this.externalChangeTimer = window.setTimeout(() => {
      this.externalChangeTimer = null;
      void this.processExternalChange();
    }, EXTERNAL_CHANGE_DEBOUNCE);
  }

  /** The conflict dialog shared by the "modify" watcher and the pre-write
   *  gate: the user picks which version wins, Esc keeps the status quo.
   *  The dialog captures the file and notepad it was opened for — a leaf
   *  that switched files (or a destroyed view) must not resolve the old
   *  conflict against the new state, so a late click becomes a no-op. */
  private openConflictModal(): void {
    // Single choke point for both entry paths: the watcher checks the flag
    // BEFORE its fingerprint await — a gate run that opened the dialog
    // while the watcher was suspended would otherwise stack a second
    // dialog over the already-open one (PR #22 review).
    if (this.conflictModalOpen) return;
    const capturedFile = this.file;
    const capturedNotepad = this.notepad;
    if (!capturedFile || !capturedNotepad) return;
    this.conflictModalOpen = true;
    new FileChangedModal(this.app, {
      onKeepLocal: () => {
        if (this.file !== capturedFile || this.notepad !== capturedNotepad) {
          return;
        }
        void this.flushSave("conflict-keep-local", true, true);
      },
      onTakeDisk: () => {
        if (this.file !== capturedFile || this.notepad !== capturedNotepad) {
          return;
        }
        // Reload behind the save chain: an in-flight autosave must not
        // re-enter the gate (and reopen the dialog) mid-rebuild.
        const run = this.saveChain.then(() => this.reloadFromDisk());
        this.saveChain = run.catch(() => {});
      },
      onClose: () => {
        this.conflictModalOpen = false;
      },
    }).open();
  }

  /** Decide what an observed file modification means:
   *  - fingerprint matches our last write/load → our own save, no-op;
   *  - no unsaved local edits → silently reload from disk;
   *  - unsaved local edits (conflict) → ask the user which version wins. */
  private async processExternalChange(): Promise<void> {
    const notepad = this.notepad;
    const file = this.file;
    if (!notepad || !file || this.conflictModalOpen) return;

    const fingerprint = await umFingerprint(this.app.vault, file);
    if (fingerprint === notepad.savedFingerprint) return; // our own save

    if (notepad.dirtyNotes.size > 0 || notepad.structureChanged || this.dirty) {
      this.openConflictModal();
      return;
    }

    await this.reloadFromDisk();
  }

  /** Replace the in-memory notepad and the UI with the on-disk state. */
  private async reloadFromDisk(): Promise<void> {
    const file = this.file;
    if (!file) return;
    try {
      const fresh = await readUmFile(file, this.app.vault);
      fresh.savedFingerprint = await umFingerprint(this.app.vault, file);
      // The rebuild below resets everything the sections own — keep the
      // user's view of the notepad (issues/um-external-change-watch): the
      // open pages and the scroll position survive the silent reload.
      const ui = this.captureNotepadUiState();
      this.destroyAllSections();
      this.notepad?.destroy();
      this.notepad = fresh;
      // The pending composer's anchor lived in the replaced document (its
      // page id may not even exist on disk anymore) — the old notepad is
      // dropped wholesale, so the composer goes with it.
      this.commentsComposer = null;
      this.threadsCache = null;
      this.dirty = false;
      this.render();
      await this.restoreNotepadUiState(ui);
      // The panel (if open) must drop the pre-reload cards — the fresh
      // notepad's threads replace them.
      this.refreshCommentsUI();
      // The editor now mirrors the disk (clean): a lease held from the
      // pre-reload dirty state must go, or the CLI keeps seeing a live
      // holder for a document with no unsaved changes (PR #26 review).
      await this.lease.release();
    } catch (err) {
      console.error("Failed to reload notepad from disk:", err);
    }
  }

  /** The user-visible state a silent disk reload must preserve: which
   *  sections are open and where the scroller was. */
  private captureNotepadUiState(): {
    scrollTop: number | null;
    expanded: string[];
  } {
    const expanded: string[] = [];
    for (const [id, handle] of this.sections) {
      if (handle.noteEl != null) expanded.push(id);
    }
    return { scrollTop: this.scrollerEl?.scrollTop ?? null, expanded };
  }

  /** Wait (bounded) for the in-flight expand/collapse toggles to settle —
   *  their DOM effects (mounted editors, folded rows) are what the UI-state
   *  restore reads. */
  private async waitForSectionToggles(timeoutMs = 2000): Promise<void> {
    const started = Date.now();
    while (
      (this.pendingExpansions.size > 0 || this.pendingCollapses.size > 0) &&
      Date.now() - started < timeoutMs
    ) {
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    }
  }

  /** Rebuild the captured open/closed state (a page may exist on disk while
   *  its manifest `expanded` flag differs — the UI state wins on BOTH
   *  sides: pages the user had closed are re-closed even when the incoming
   *  disk version marks them expanded, or the reload would leave extra
   *  pages open and shift the layout around the restored scroll) and put
   *  the scroller back. */
  private async restoreNotepadUiState(state: {
    scrollTop: number | null;
    expanded: string[];
  }): Promise<void> {
    const notepad = this.notepad;
    if (!notepad) return;
    // render() kicks its manifest-driven expandSections off with `void` —
    // wait for those in-flight toggles to finish, or the open-section
    // snapshot below misses sections that are still mounting (PR #22
    // review: closed pages survived the restore for exactly this reason).
    await this.waitForSectionToggles();
    const openIds = new Set<string>();
    for (const [id, handle] of this.sections) {
      if (handle.noteEl != null) openIds.add(id);
    }
    const wasOpen = new Set(state.expanded);
    // Close first: render() opened whatever the new disk version marks
    // expanded — pages the user had closed must fold before the scroll
    // restore measures the layout.
    const toClose = [...openIds].filter(
      (id) => !wasOpen.has(id) && notepad.note(id) != null,
    );
    if (toClose.length > 0) {
      // Silent reload — no fold animation on someone else's write.
      await Promise.all(
        toClose.map((id) => this.collapseSection(id, { morph: false })),
      );
    }
    const missing = state.expanded.filter(
      (id) => !openIds.has(id) && notepad.note(id) != null,
    );
    if (missing.length > 0) {
      await Promise.all(
        missing.map((id) =>
          this.expandSection(id, { focus: false, morph: false }),
        ),
      );
    }
    if (state.scrollTop != null && this.scrollerEl) {
      // The reopened sections finish laying out over several frames (morph
      // release, PM mount, assets) — a single assignment clamps to the
      // not-yet-grown scroller and the position is lost. Re-assert the
      // position across the settle frames; stop as soon as the user scrolls
      // themselves (wheel/touch), their intent wins.
      const scroller = this.scrollerEl;
      const top = state.scrollTop;
      let userScrolled = false;
      const onUserScroll = () => {
        userScrolled = true;
      };
      scroller.addEventListener("wheel", onUserScroll, { passive: true });
      scroller.addEventListener("touchmove", onUserScroll, { passive: true });
      const reassert = () => {
        if (!userScrolled && scroller.isConnected) scroller.scrollTop = top;
      };
      reassert();
      window.requestAnimationFrame(reassert);
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(reassert),
      );
      window.setTimeout(() => {
        reassert();
        scroller.removeEventListener("wheel", onUserScroll);
        scroller.removeEventListener("touchmove", onUserScroll);
      }, 150);
    }
  }
}
