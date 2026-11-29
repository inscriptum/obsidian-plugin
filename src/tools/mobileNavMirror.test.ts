import { describe, expect, it } from "vitest";
import { mobileNavMirrorAction } from "./mobileNavMirror";

describe("mobileNavMirrorAction", () => {
  it("hides the navigation on a downward user scroll", () => {
    expect(mobileNavMirrorAction(600, 500, 1000)).toBe("hide");
  });

  it("shows the navigation on an upward user scroll", () => {
    expect(mobileNavMirrorAction(400, 500, 1000)).toBe("show");
  });

  it("shows the navigation near the top of the note", () => {
    expect(mobileNavMirrorAction(1, 50, 1000)).toBe("show");
    expect(mobileNavMirrorAction(0, 0, 1000)).toBe("show");
  });

  it("keeps the state on sub-threshold jitter", () => {
    expect(mobileNavMirrorAction(501, 500, 1000)).toBe("keep");
    expect(mobileNavMirrorAction(499, 500, 1000)).toBe("keep");
    expect(mobileNavMirrorAction(500, 500, 1000)).toBe("keep");
  });

  it("ignores layout-driven clamps at the bottom (the menu loop)", () => {
    // The scroller shrank while the user rested at the bottom: the old
    // position now lies beyond the new maximum, and the browser trimmed it.
    // Not a gesture — the mirror must keep the current state, whatever the
    // trimmed position suggests, or the toolbar reserve re-layouts and
    // re-clamps forever.
    expect(mobileNavMirrorAction(4470, 4671, 4470)).toBe("keep");
    expect(mobileNavMirrorAction(4470, 4671, 4471)).toBe("keep");
  });

  it("still shows the navigation when the user scrolls up away from the bottom", () => {
    // After the clamp settled (lastTop = 4470, max = 4470) a real upward
    // swipe moves top below the maximum by more than the jitter threshold.
    expect(mobileNavMirrorAction(4300, 4470, 4470)).toBe("show");
  });
});
