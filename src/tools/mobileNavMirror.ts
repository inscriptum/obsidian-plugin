/**
 * Scroll-decision for the mobile navigation mirror (NoteView mirrors
 * body.is-hidden-nav onto our inner scroller).
 *
 * The mirror must react to user gestures only. A layout-driven clamp — our
 * toolbar reserve changing with the floating navbar while the scroller sits
 * at its bottom — also fires a scroll event, and reacting to it re-layouts
 * the toolbar and re-clamps: the self-sustaining menu loop at the bottom of
 * a long note (Android, issue mobile-bottom-menus-jump). A clamp event is
 * recognizable by its previous position lying beyond the new maximum, or
 * by both positions tracking the bottom as the maximum changes.
 */

export type MobileNavMirrorAction = "show" | "hide" | "keep";

export function mobileNavMirrorAction(
  top: number,
  lastTop: number,
  maxScroll: number,
  lastMaxScroll = maxScroll,
): MobileNavMirrorAction {
  if (lastTop > maxScroll + 1) return "keep";
  if (Math.abs(maxScroll - lastMaxScroll) > 1 &&
      lastTop >= lastMaxScroll - 2 && top >= maxScroll - 2) return "keep";
  if (top <= 2 || top < lastTop - 1) return "show";
  if (top > lastTop + 1) return "hide";
  return "keep";
}
