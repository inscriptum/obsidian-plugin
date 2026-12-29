import { describe, expect, it } from "vitest";
import { SaveStatus } from "./saveStatus";

describe("SaveStatus", () => {
  it("reports pending changes until the corresponding write succeeds", () => {
    const status = new SaveStatus();
    const observed: string[] = [];
    status.subscribe((state) => observed.push(state));
    status.dirty();
    const first = status.begin();
    status.dirty();
    status.complete(first, true);
    expect(status.state).toBe("pending");
    const second = status.begin();
    status.complete(second, false);
    expect(observed).toEqual(["pending", "saving", "pending", "saving", "saved"]);
  });

  it("keeps saving during overlapping writes and preserves the latest failure", () => {
    const status = new SaveStatus();
    status.dirty();
    const first = status.begin();
    const second = status.begin();
    status.fail(second, "error");
    expect(status.state).toBe("saving");
    status.complete(first, false);
    expect(status.state).toBe("error");
    const retry = status.begin();
    status.complete(retry, false);
    expect(status.state).toBe("saved");
  });

  it("does not report saved if an older overlapping write finishes last", () => {
    const status = new SaveStatus();
    status.dirty();
    const first = status.begin();
    const second = status.begin();
    status.complete(second, false);
    status.fail(first, "error");
    expect(status.state).toBe("error");
    const third = status.begin();
    const fourth = status.begin();
    status.complete(fourth, false);
    status.complete(third, false);
    expect(status.state).toBe("blocked");
  });

  it("distinguishes deferred and blocked writes and ignores old callbacks after reset", () => {
    const status = new SaveStatus();
    status.dirty();
    status.defer(status.begin());
    expect(status.state).toBe("pending");
    status.fail(status.begin(), "blocked");
    expect(status.state).toBe("blocked");
    const old = status.begin();
    status.reset();
    status.fail(old, "error");
    expect(status.state).toBe("saved");
  });
  it("tracks edits per active attempt and ignores callbacks from before a reset", () => {
    const status = new SaveStatus();
    const first = status.begin();
    for (let i = 0; i < 100_000; i++) status.dirty();
    const second = status.begin();
    status.complete(first, false);
    expect(status.state).toBe("saving");
    status.complete(second, false);
    expect(status.state).toBe("saved");
    const stale = status.begin();
    status.reset();
    const current = status.begin();
    status.complete(stale, false);
    expect(status.state).toBe("saving");
    status.complete(current, false);
    expect(status.state).toBe("saved");
  });

  it("preserves attempt ordering across three overlapping writes", () => {
    const status = new SaveStatus();
    const first = status.begin();
    const second = status.begin();
    const third = status.begin();
    status.complete(second, false);
    status.fail(first, "error");
    expect(status.state).toBe("saving");
    status.complete(third, false);
    expect(status.state).toBe("saved");
  });

});
