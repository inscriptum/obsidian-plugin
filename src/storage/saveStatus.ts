/** Save state owned by a file view, shared with its current toolbar. */
export type SaveState = "saved" | "pending" | "saving" | "blocked" | "error";
export function saveStateLabel(state: SaveState): string {
  if (state === "saved") return "Saved";
  if (state === "error") return "Save failed";
  if (state === "blocked") return "Not saved";
  return "Saving…";
}

type Attempt = { changed: boolean; olderThanOutcome: boolean };
type Outcome = "saved" | "pending" | "blocked" | "error";

export class SaveStatus {
  private value: SaveState = "saved";
  private active = new Set<Attempt>();
  private lastOutcome: Outcome | null = null;
  private listeners = new Set<(state: SaveState) => void>();

  get state(): SaveState { return this.value; }

  subscribe(listener: (state: SaveState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(state: SaveState): void {
    if (state === this.value) return;
    this.value = state;
    for (const listener of this.listeners) listener(state);
  }

  dirty(): void {
    for (const attempt of this.active) attempt.changed = true;
    this.set(this.active.size ? "saving" : "pending");
  }

  begin(): Attempt {
    const attempt: Attempt = { changed: false, olderThanOutcome: false };
    this.active.add(attempt);
    this.set("saving");
    return attempt;
  }

  private finish(attempt: Attempt, state: Outcome): void {
    if (!this.active.has(attempt)) return;
    if (state === "error" || state === "blocked" || !attempt.olderThanOutcome) {
      // Set iteration preserves start order. Mark active attempts relative to
      // this outcome, so no ever-growing revision or attempt counter is needed.
      let before = true;
      for (const active of this.active) {
        if (active === attempt) before = false;
        else active.olderThanOutcome = before;
      }
      this.lastOutcome = state;
    } else if (this.lastOutcome === "saved") {
      // An older write finished last and may have replaced a newer snapshot.
      this.lastOutcome = "blocked";
    }
    this.active.delete(attempt);
    this.set(this.active.size ? "saving" : this.lastOutcome ?? "pending");
  }

  complete(attempt: Attempt, stillDirty: boolean): void {
    this.finish(attempt, stillDirty || attempt.changed ? "pending" : "saved");
  }

  fail(attempt: Attempt, reason: "blocked" | "error"): void {
    this.finish(attempt, reason);
  }

  defer(attempt: Attempt): void {
    this.finish(attempt, "pending");
  }

  /** Invalidate outstanding callbacks when the view switches documents. */
  reset(): void {
    this.active.clear();
    this.lastOutcome = null;
    this.set("saved");
  }
}
