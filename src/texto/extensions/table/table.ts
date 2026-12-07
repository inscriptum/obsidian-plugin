import type { AnyRecord } from "../../core/@types";

import {
  callOrReturn,
  getExtensionField,
  mergeAttributes,
  Node,
} from "../../core";
import { columnResizing, tableEditing } from "prosemirror-tables";
import { NodeView } from "prosemirror-view";

import { addCommands } from "./commands";
import { deleteTableWhenAllCellsSelected } from "./helpers";
import { cellClipboardPlugin } from "./helpers/cellClipboard";
import { cellTrailingParagraphPlugin } from "./helpers/cellTrailingParagraph";
import { createColGroup } from "./helpers/createColGroup";
import { handleCellSelection } from "./helpers/handleCellSelection";
import { normalizeColumnWidths } from "./helpers/normalizeColumnWidths";
import { TableView } from "./tableView";
import { AnyObject } from "src/texto/core/@types/AnyConfig";

interface TableOptions extends AnyObject {
  HTMLAttributes: AnyRecord;
  resizable: boolean;
  handleWidth: number;
  cellMinWidth: number;
  View: NodeView;
  lastColumnResizable: boolean;
  allowTableNodeSelection: boolean;
  isMobileView: boolean;
}

export const Table = Node.create<TableOptions, AnyObject>({
  name: "table",

  addOptions() {
    return {
      HTMLAttributes: {},
      resizable: false,
      handleWidth: 5,
      cellMinWidth: 25,
      // TODO: deleted as ...
      View: TableView as unknown as NodeView,
      lastColumnResizable: true,
      allowTableNodeSelection: false,
      isMobileView: false,
    };
  },

  addAttributes() {
    return {
      data: {
        parseHTML: (element: HTMLElement) => ({
          rowsCount: element.dataset["rowsCount"],
          colsCount: element.dataset["colsCount"],
        }),
        renderHTML: (attributes: {
          data?: { rowsCount: number; colsCount: number };
        }) => ({
          [`data-rowsCount`]: attributes.data?.rowsCount,
          [`data-colsCount`]: attributes.data?.colsCount,
        }),
      },
      borders: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          return element.dataset["borders"] === "none" ? "none" : null;
        },
        renderHTML: (attributes: { borders: string | null }) => {
          if (!attributes.borders) {
            return {};
          }
          return {
            [`data-borders`]: attributes.borders,
          };
        },
      },
    };
  },

  content: "tableRow+",

  tableRole: "table",

  isolating: true,

  group: "block",

  parseHTML() {
    return [{ tag: "table" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { colgroup, tableWidth, tableMinWidth } = createColGroup(
      node,
      this.options.cellMinWidth,
    );

    return [
      "div",
      {
        class: "table-wrapper",
        // TRAP: the mobile shell reads edge drags as drawer swipes; a resize
        // grab on a full-width table's edge column starts there (and its
        // handle may be clipped away, so the touch target is not ours). The
        // wrapper opts the table area out — see TableView for the node-view
        // path (issue table-resize-edge-swipe).
        "data-ignore-swipe": "true",
      },
      [
        "table",
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
          style: tableWidth
            ? `width: ${tableWidth}`
            : `minWidth: ${tableMinWidth}`,
        }),
        colgroup,
        ["tbody", 0],
      ],
    ];
  },

  addCommands,

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.commands.goToNextCell()) {
          return true;
        }

        if (!this.editor.can().addRowAfter()) {
          return false;
        }

        return this.editor.chain().addRowAfter().goToNextCell().run();
      },
      "Shift-Tab": () => this.editor.commands.goToPreviousCell(),
      Backspace: deleteTableWhenAllCellsSelected,
      "Mod-Backspace": deleteTableWhenAllCellsSelected,
      Delete: deleteTableWhenAllCellsSelected,
      "Mod-Delete": deleteTableWhenAllCellsSelected,
      // NO Mod-x binding here: cell cut rides the DOM cut event (see
      // cellClipboardPlugin). A keymap binding would register the shortcut
      // globally (editor.registeredShortcuts) and the host's physical-
      // shortcut router would swallow every Cmd+X — killing the native text
      // cut (issues/text-cut-mod-x).
    };
  },

  addProseMirrorPlugins() {
    const isResizable = this.options.resizable && this.editor.isEditable;
    const isMobileView = this.options.isMobileView;

    return [
      handleCellSelection(isMobileView),
      // Cells may hold images now: keep a trailing paragraph in every cell
      // whose last block is a cursor-hostile atom (cell-level twin of the
      // note trailing-paragraph invariant).
      cellTrailingParagraphPlugin(),
      // Table clipboard semantics (cell-rect paste, row insert, Excel cut);
      // before tableEditing, whose handlePaste it replaces for table content.
      cellClipboardPlugin(),
      ...(isResizable
        ? [
            columnResizing({
              handleWidth: this.options.handleWidth,
              cellMinWidth: this.options.cellMinWidth,
              View: this.options.View,
              lastColumnResizable: this.options.lastColumnResizable,
              // TODO: delete as ...
            } as unknown as Parameters<typeof columnResizing>[0]),
          ]
        : []),
      normalizeColumnWidths(),
      tableEditing({
        allowTableNodeSelection: this.options.allowTableNodeSelection,
      }),
    ];
  },

  extendNodeSchema(this, extension) {
    const context = {
      name: this.name,
      options: this.options,
      storage: this.storage,
    };

    return {
      tableRole: callOrReturn(
        getExtensionField(extension, "tableRole", context),
      ),
    };
  },
});
