import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { FaSyncAlt, FaTwitch } from "react-icons/fa";
import {
  isTopModalLayer,
  registerModalLayer,
  trapTabKey,
  unregisterModalLayer,
} from "../lib/modalA11y";
import "../styles/TwitchScopesModal.css";

interface TwitchScopesModalProps {
  missingScopes: string[];
  onReconnect: () => void;
  onClose: () => void;
}

export default function TwitchScopesModal({
  missingScopes,
  onReconnect,
  onClose,
}: TwitchScopesModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const backdropPressedRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const layerId = registerModalLayer();
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModalLayer(layerId)) return;
      if (event.key === "Escape") {
        onCloseRef.current();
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
      unregisterModalLayer(layerId);
      previouslyFocusedRef.current?.focus();
    };
  }, []);

  if (missingScopes.length === 0) return null;

  return createPortal(
    <div
      className="twitch-scopes-overlay"
      role="presentation"
      onMouseDown={(event) => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (!backdropPressedRef.current) return;
        if (event.target !== event.currentTarget) return;
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="twitch-scopes-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="twitch-scopes-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="twitch-scopes-icon" aria-hidden="true">
          <FaTwitch size={22} />
        </div>
        <h2 id="twitch-scopes-title">Twitch login needs updating</h2>
        <p>
          Your current Twitch session is missing{" "}
          {missingScopes.length === 1
            ? "1 permission"
            : `${missingScopes.length} permissions`}{" "}
          added to Mixchat. Some features will not work until you reconnect
          Twitch.
        </p>
        <div className="twitch-scopes-list-wrap">
          <div className="twitch-scopes-list-title">Missing permissions</div>
          <ul className="twitch-scopes-list">
            {missingScopes.map((scope) => (
              <li key={scope}>
                <code>{scope}</code>
              </li>
            ))}
          </ul>
        </div>
        <div className="twitch-scopes-actions">
          <button
            type="button"
            className="twitch-scopes-reconnect"
            onClick={onReconnect}
          >
            <FaSyncAlt size={13} />
            Reconnect Twitch
          </button>
          <button
            type="button"
            className="twitch-scopes-later"
            onClick={onClose}
          >
            Not now
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
