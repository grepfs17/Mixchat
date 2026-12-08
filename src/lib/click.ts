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
