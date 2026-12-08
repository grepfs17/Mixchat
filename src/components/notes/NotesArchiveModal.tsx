import { useCallback, useEffect, useRef } from "react";
import NotesArchive from "./NotesArchive";
import { isPlainLeftClick } from "../../lib/click";
import { dispatchOpenVodEvent } from "../../lib/openVodEvent";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function isTabbable(element: HTMLElement): boolean {
  if (element.hasAttribute("hidden")) return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  return !element.closest("[hidden]");
}

/** Keeps Tab inside the dialog, as aria-modal="true" promises. */
function trapTabKey(container: HTMLElement, event: KeyboardEvent): void {
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(isTabbable);
  if (focusable.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  const inside =
    active instanceof HTMLElement &&
    (active === container || container.contains(active));

  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (!inside || active === last) {
    event.preventDefault();
    first.focus();
  }
}

interface NotesArchiveModalProps {
  onClose: () => void;
}

/** App-level modal wrapper around the local-only notes archive. */
export default function NotesArchiveModal({
  onClose,
}: NotesArchiveModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  // A drag that starts inside the dialog and ends on the backdrop still fires
  // a click on the backdrop, so only a press that began there closes it.
  const backdropPressedRef = useRef(false);

  useEffect(() => {
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const container = dialogRef.current;
      if (!container) return;
      trapTabKey(container, event);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocusedRef.current?.focus();
    };
  }, [onClose]);

  // Notes-archive links open the VOD without reloading the app when this viewer
  // is already on that channel, and fall back to the deep-link navigation when
  // nothing handles the request.
  const handleOpenVod = useCallback(
    (channel: string, vodId: string | null, offsetMs: number | null) => {
      const handled = dispatchOpenVodEvent({ channel, vodId, offsetMs });
      if (handled) onClose();
      return handled;
    },
    [onClose],
  );

  return (
    <div
      className="notes-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (!backdropPressedRef.current) return;
        if (event.target !== event.currentTarget) return;
        if (!isPlainLeftClick(event)) return;
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="notes-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-archive-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <NotesArchive onClose={onClose} onOpenVod={handleOpenVod} />
      </div>
    </div>
  );
}
