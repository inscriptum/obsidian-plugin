import type { Extensions } from "./core/@types";
import type { ImageOptionsHooks } from "./extensions/image";
import type { AttachmentOptionsHooks } from "./extensions/attachment";
import type { StateOptionsHooks } from "./extensions/state";
import type { WikiHooks } from "./extensions/wikilink";
import { WikiLink, WikiLinkNode } from "./extensions/wikilink";
import type { CommentHooks } from "./extensions/comment";
import { Comments } from "./extensions/comment";
import { NoteDoc, PlainDoc, TitleDoc } from "./extensions/note-doc";
import { Link } from "./extensions/link";
import { Cleanup } from "./extensions/cleanup";
import { ListKeymap } from "./extensions/list-keymap";
import { Image } from "./extensions/image";
import { Attachment } from "./extensions/attachment";
import {
  HljsCodeBlock,
  HljsCodeBlockRow,
  HljsMark,
} from "./extensions/code-block-hljs";
import { Mermaid } from "./extensions/mermaid";
import { Table, TableCell, TableHeader, TableRow } from "./extensions/table";
import { TaskList } from "./extensions/task-list";
import { DEFAULT_CHECKBOX_ICONS } from "./extensions/task-item/checkbox-icons";
import { TaskItem } from "./extensions/task-item";
import { TaskItemFolding } from "./extensions/task-item-folding";
import { BubbleMenu } from "./extensions/bubble-menu";
import { State } from "./extensions/state";
import { BlockIds } from "./extensions/block-ids";
import { TextAlign } from "./extensions/text-align";

import { Blockquote } from "./extensions/blockquote";
import { Bold } from "./extensions/bold";
import { BulletList } from "./extensions/bullet-list";
import { Code } from "./extensions/code";
import { Gapcursor } from "./extensions/gapcursor";
import { Dropcursor } from "./extensions/dropcursor";
import { DragHandle } from "./extensions/drag-handle";
import { HardBreak } from "./extensions/hard-break";
import { Heading } from "./extensions/heading";
import { HeadingFolding } from "./extensions/heading/folding";
import { Highlight } from "./extensions/highlight";
import { History } from "./extensions/history";
import { HorizontalRule } from "./extensions/horizontal-rule";
import { Italic } from "./extensions/italic";
import { ListItem } from "./extensions/list-item";
import { OrderedList } from "./extensions/ordered-list";
import { Paragraph } from "./extensions/paragraph";
import { Strike } from "./extensions/strike";
import { Text } from "./extensions/text";
import { TextStyle } from "./extensions/text-style";
import { Underline } from "./extensions/underline";
import { Color } from "./extensions/color";

export interface ExtensionHooks {
  state?: StateOptionsHooks;
  image?: ImageOptionsHooks;
  attachment?: AttachmentOptionsHooks;
  /** Vault file provider for the «[[» links (WikiLink mark + suggest
   *  popup). Absent — the feature is off: «[[» stays plain text. */
  wiki?: WikiHooks;
  openDiagramLink?: (uri: string) => Promise<void>;
  /** Comment thread store of the open notepad (.um pages only). Absent —
   *  anchors render inert (mark registered, no decorations). */
  comments?: CommentHooks;
}

export interface GetExtensionsOptions {
  /** Mobile version of Obsidian (touch gestures, table resize handles). */
  isMobileView?: boolean;
  /** Enable in-document folds for UM pages on touch devices. */
  mobileFolding?: boolean;
  /** Editor profile (spec 8.6): which top node the schema gets. "note" is
   *  the historical composition — the plain .note document with a
   *  mandatory title; "title"/"plain" are the notepad page families. The
   *  profiles share everything except the top node. */
  profile?: "note" | "title" | "plain";
  /** EXPERIMENTAL dependent sub-tasks (owner setting, default off): on,
   *  checking a task checks its descendants and unchecking any task
   *  unchecks its parent chain; off, every checkbox toggles alone. */
  dependentSubtasks?: boolean;
}

export function getExtensions(
  hooks: ExtensionHooks = {},
  options: GetExtensionsOptions = {},
): Extensions {
  const profile = options.profile ?? "note";
  // The profile's top node takes NoteDoc's position in the list; the
  // plugin order therefore stays identical across profiles.
  const topNode =
    profile === "title" ? TitleDoc : profile === "plain" ? PlainDoc : NoteDoc;
  // Comment anchors are a .um-only feature (owner decision, issue comments):
  // the .note profile never learns the mark, so HTML clipboard from a .um
  // page loses it silently on paste into a .note.
  const commentExtensions: Extensions =
    profile === "note"
      ? []
      : [Comments.configure({ hooks: hooks.comments ?? null })];
  return [
    State.configure({
      nodeTypes: ["image", "attachment"],
      hooks: hooks.state,
    }),
    // Stable ids on every addressable block (spec um-cli §4.4–4.5) — the
    // app's own addressing layer for the future CLI; image/attachment keep
    // their media-lifecycle `key` (State) alongside the id.
    BlockIds,
    // Horizontal alignment of text blocks (issues/text-align): a global
    // attrs.align on paragraph/heading, left = no attribute.
    TextAlign,
    topNode,
    Link,
    // The node registers even without hooks: documents written by any
    // wikilink generation must load (rendered, inert) where the feature
    // is off.
    WikiLinkNode,
    WikiLink.configure({ hooks: hooks.wiki ?? null }),
    Cleanup,
    ListKeymap,
    Image.configure({
      hooks: hooks.image,
      errorIconId: "inscriptum-ico-fileUnknown",
    }),
    Attachment.configure({
      hooks: hooks.attachment,
      fileIconId: "inscriptum-ico-file",
    }),
    HljsCodeBlock,
    HljsCodeBlockRow,
    HljsMark,
    Mermaid.configure({ openDiagramLink: hooks.openDiagramLink }),
    Table.configure({
      resizable: true,
      isMobileView: options.isMobileView ?? false,
    }),
    TableCell,
    TableHeader,
    TableRow,
    TaskList,
    // Custom SVG checkbox icons instead of native input[type=checkbox],
    // Icons are declared hidden in note.element.tsx and referenced by id.
    // nested: true — Tab/Shift-Tab sink/lift task items into subtasks
    // (Tiptap TaskItem behavior); content becomes "paragraph block*".
    TaskItem.configure({
      nested: true,
      // Chevron only where the folding plugin is active — on mobile the
      // plugin is off and the chevron would be a dead control.
      taskFolding: options.isMobileView !== true || options.mobileFolding === true,
      checkboxIconLinks: [...DEFAULT_CHECKBOX_ICONS],
      dependentSubtasks: options.dependentSubtasks === true,
    }),
    // Collapse subtasks of a task item (desktop-only, like heading folding).
    TaskItemFolding.configure({
      enabled: options.isMobileView !== true || options.mobileFolding === true,
    }),
    BubbleMenu.configure({ element: null }),
    Paragraph,
    Text,
    Heading,
    // Desktop-only first iteration: fold sections under headings (chevron,
    // decoration-based hiding; no document mutation). NoteView passes
    // isMobileView so mobile keeps the previous behavior.
    HeadingFolding.configure({
      enabled: options.isMobileView !== true || options.mobileFolding === true,
    }),
    // Desktop-only: drag & drop reordering of top-level blocks (floating
    // drag handle; canonical PM move-drag + dropcursor insertion indicator).
    DragHandle.configure({
      enabled: options.isMobileView !== true,
    }),
    Blockquote,
    BulletList,
    OrderedList,
    ListItem,
    Bold,
    Italic,
    Strike,
    TextStyle,
    Color,
    HardBreak,
    Code,
    Underline,
    Gapcursor,
    // Insertion indicator while dragging (canonical prosemirror-dropcursor;
    // harmless on mobile where no drag ever starts).
    Dropcursor,
    Highlight.configure({ multicolor: true }),
    ...commentExtensions,
    HorizontalRule,
    History,
  ];
}
