import { Node } from "../../core";
import { NoteTitle } from "./NoteTitle";
import { titleHeaderPlugin } from "./plugins/titleHeader.plugin";
import { trailingParagraphPlugin } from "./trailingParagraph";
import {
  NoteProperty,
  NotePropertyName,
  NotePropertyValue,
  notePropertyPlugin,
} from "../note-property";

/**
 * Top node of a title-page document (spec 9.1, schema family `title`,
 * version 3): the title, then any number of property rows, then regular
 * content blocks.
 */
export const TitleDoc = Node.create({
  name: "titleDoc",
  topNode: true,
  content: "noteTitle noteProperty* (block | attachment | image)+",

  addExtensions() {
    return [NoteTitle, NoteProperty, NotePropertyName, NotePropertyValue];
  },

  addProseMirrorPlugins() {
    return [
      titleHeaderPlugin(),
      notePropertyPlugin(),
      trailingParagraphPlugin(),
    ];
  },
});
