import type { JSONContent } from "../../texto/core/@types";
import type { CommentThread } from "../../texto/extensions/comment";

/** Sidebar segment filter: Open / Resolved. */
export type CommentsFilter = "open" | "resolved";

export interface ThreadViewModel {
  thread: CommentThread;
  quote: string | null;
}

/** Collect marked runs once per page, including runs split by formatting. */
export function buildThreadViewModels(
  threads: CommentThread[],
  readPage: (id: string) => JSONContent | null | undefined,
): ThreadViewModel[] {
  const pages = new Map<string, Map<string, string>>();
  return threads.map((thread) => {
    let quotes = pages.get(thread.noteId);
    if (!quotes) {
      const runs = new Map<string, string>();
      // Inline formatting splits text nodes within the same text block.
      const lastSegment = new Map<string, JSONContent>();
      const visit = (node: JSONContent, parentSegment: JSONContent) => {
        for (const mark of node.marks ?? []) {
          const id = mark.attrs?.id;
          if (mark.type === "comment" && typeof id === "string") {
            const previous = runs.get(id) ?? "";
            const text = node.text ?? " ";
            const separate =
              lastSegment.get(id) !== parentSegment &&
              /\S$/.test(previous) &&
              /^\S/.test(text);
            runs.set(id, previous + (separate ? " " : "") + text);
            lastSegment.set(id, parentSegment);
          }
        }
        let segment = node;
        for (const child of node.content ?? []) {
          visit(child, segment);
          if (child.type === "hardBreak") segment = child;
        }
      };
      const doc = readPage(thread.noteId);
      if (doc) visit(doc, doc);
      pages.set(thread.noteId, runs);
      quotes = runs;
    }
    return { thread, quote: quotes.get(thread.id)?.trim() ?? null };
  });
}

/** Newest comment touch (creation or edit) — the Open list sorts by it. */
export function lastActivityAt(thread: CommentThread): number {
  return thread.comments.reduce(
    (max, comment) => Math.max(max, comment.updatedAt ?? comment.createdAt),
    0,
  );
}

/** The segment's threads, newest activity (Open) / resolution (Resolved)
 *  first. Pure — returns a fresh array. */
export function filterThreads(
  items: ThreadViewModel[],
  filter: CommentsFilter,
): ThreadViewModel[] {
  const matching = items.filter((item) =>
    filter === "open" ? !item.thread.resolved : item.thread.resolved,
  );
  return matching.sort((a, b) =>
    filter === "open"
      ? lastActivityAt(b.thread) - lastActivityAt(a.thread)
      : (b.thread.resolvedAt ?? 0) - (a.thread.resolvedAt ?? 0),
  );
}
