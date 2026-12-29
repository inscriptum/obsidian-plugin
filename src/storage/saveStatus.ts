/** Save state owned by a file view, shared with its current toolbar. */
export type SaveState = "saved" | "pending" | "saving" | "blocked" | "error";
export function saveStateLabel(state: SaveState): string {
  if (state === "saved") return "Saved";
  if (state === "error") return "Save failed";
  if (state === "blocked") return "Not saved";
  return "Saving…";
}

type Attempt = { id: number; revision: number };

export class SaveStatus {
  private value: SaveState = "saved";
  private revision = 0;
  private nextId = 0;
  private active = new Set<number>();
  private lastOutcome: { id: number; state: "saved" | "pending" | "blocked" | "error" } | null = null;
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
    this.revision++;
    this.set(this.active.size ? "saving" : "pending");
  }

  begin(): Attempt {
    const attempt = { id: ++this.nextId, revision: this.revision };
    this.active.add(attempt.id);
    this.set("saving");
    return attempt;
  }

  private finish(attempt: Attempt, state: "saved" | "pending" | "blocked" | "error"): void {
    if (!this.active.delete(attempt.id)) return;
    if (state === "error" || state === "blocked") {
      // A late failure must not be hidden by a newer attempt that already finished.
      this.lastOutcome = { id: attempt.id, state };
    } else if (this.lastOutcome && attempt.id < this.lastOutcome.id) {
      // An older write finished last and may have replaced a newer snapshot.
      if (this.lastOutcome.state === "saved") {
        this.lastOutcome = { id: this.lastOutcome.id, state: "blocked" };
      }
    } else {
      this.lastOutcome = { id: attempt.id, state };
    }
    if (this.active.size) {
      this.set("saving");
    } else {
      this.set(this.lastOutcome.state);
    }
  }

  complete(attempt: Attempt, stillDirty: boolean): void {
    this.finish(attempt, stillDirty || attempt.revision !== this.revision ? "pending" : "saved");
  }

  fail(attempt: Attempt, reason: "blocked" | "error"): void {
    this.finish(attempt, reason);
  }

  defer(attempt: Attempt): void {
    this.finish(attempt, "pending");
  }

  /** Invalidate outstanding callbacks when the view switches documents. */
  reset(): void {
    this.revision++;
    this.active.clear();
    this.lastOutcome = null;
    this.set("saved");
  }
}
