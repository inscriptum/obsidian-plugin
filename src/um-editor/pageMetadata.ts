import { moment } from "obsidian";

export { countPageWords, formatPageWordCount } from "../export/pageWords";

/** Obsidian's moment uses the same active locale as the notepad UI. */
export function formatPageDate(epochMs: number, format: string): string {
  return (moment as unknown as {
    (t: number): { format(f: string): string };
  })(epochMs).format(format);
}
