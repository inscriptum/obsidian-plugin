/** Match the notepad's folded-row word count: count tokens in text nodes. */
export function countPageWords(node: unknown): number {
  if (node == null || typeof node !== "object") return 0;
  const rec = node as { text?: unknown; content?: unknown };
  const own = typeof rec.text === "string"
    ? rec.text.split(/\s+/).filter(Boolean).length
    : 0;
  return own + (Array.isArray(rec.content)
    ? rec.content.reduce<number>((sum, child) => sum + countPageWords(child), 0)
    : 0);
}

export function formatPageWordCount(words: number): string {
  return words === 0 ? "Empty" : words === 1 ? "1 word" : `${words} words`;
}
