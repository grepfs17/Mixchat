import type { MouseEvent } from "react";

/**
 * Clicks that should trigger the element's default in-app action: a plain left
 * click with no modifier. Modified and middle clicks keep their fallback
 * behavior (open a new tab, copy link, and so on).
 */
interface PlainLeftClickLike {
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function isPlainLeftClick(event: PlainLeftClickLike): boolean {
  return (
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * Anchor handler that upgrades a plain left click to an in-app action while
 * keeping the element's real href for modified, middle, and context-menu
 * clicks. Use it when the action is unconditional. A handler that decides per
 * click (for example, only when navigation succeeds) should stay inline.
 */
export function inAppAnchorClick(
  action: () => void,
): (event: MouseEvent<HTMLAnchorElement>) => void {
  return (event) => {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    action();
  };
}
