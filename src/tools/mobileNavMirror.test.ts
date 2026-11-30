import { describe, expect, it } from "vitest";
import { mobileNavMirrorAction } from "./mobileNavMirror";

describe("mobileNavMirrorAction", () => {
  it("ignores bottom anchoring as the toolbar reserve grows", () => {
    expect(mobileNavMirrorAction(2805, 2729, 2805, 2729)).toBe("keep");
    expect(mobileNavMirrorAction(2729, 2805, 2729, 2805)).toBe("keep");
    expect(mobileNavMirrorAction(2650, 2729, 2805, 2729)).toBe("show");
  });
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

  it("documents the race compromise: a gesture coinciding with a shrink is kept once", () => {
    // The clamp signature cannot distinguish a real gesture from a layout
    // shrink arriving in the same inter-event window (keyboard closing,
    // navbar raising). The compromise: swallow one frame; the next event
    // restores gesture logic (see the test below). A clean gesture without
    // a geometry change can never produce this signature.
    expect(mobileNavMirrorAction(300, 500, 400)).toBe("keep");
    expect(mobileNavMirrorAction(300, 500, 500)).toBe("show");
  });

  it("keeps the state when a clamp lands within the top zone", () => {
    // A large shrink can trim the offset into the top zone (top <= 2). The
    // position change is layout-driven, not a gesture, so the mirror keeps
    // the current state instead of the legacy "top of note always shows".
    expect(mobileNavMirrorAction(1, 400, 2)).toBe("keep");
    expect(mobileNavMirrorAction(0, 400, 0)).toBe("keep");
    // A real gesture at the top still shows (no shrink involved).
    expect(mobileNavMirrorAction(1, 400, 1000)).toBe("show");
  });

  it("treats a 1px shrink as jitter and a 2px shrink as a clamp", () => {
    // lastTop === maxScroll + 1 is indistinguishable from the ±1 jitter
    // threshold (which keeps anyway); from +2 up the clamp guard applies.
    expect(mobileNavMirrorAction(400, 401, 400)).toBe("keep");
    expect(mobileNavMirrorAction(300, 402, 400)).toBe("keep");
  });

  it("still shows the navigation when the user scrolls up away from the bottom", () => {
    // After the clamp settled (lastTop = 4470, max = 4470) a real upward
    // swipe moves top below the maximum by more than the jitter threshold.
    expect(mobileNavMirrorAction(4300, 4470, 4470)).toBe("show");
  });
});
