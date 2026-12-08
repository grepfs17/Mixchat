/**
 * In-page alert and confirm dialogs.
 *
 * `window.alert` and `window.confirm` cannot be used in the Tauri shell:
 * tauri-plugin-dialog replaces them with async IPC calls. A rejected call
 * becomes an unhandled rejection, and the Promise returned by `confirm` is
 * always truthy even when the user cancels. These render the prompt in the
 * page instead and resolve with the user's choice.
 */

export type ConfirmOptions = {
  confirmLabel?: string;
  cancelLabel?: string;
  /** Renders the confirm button with the error colour. */
  destructive?: boolean;
};

export type AlertOptions = {
  okLabel?: string;
};

type DialogAction = {
  label: string;
  value: boolean;
  danger?: boolean;
  autofocus?: boolean;
};

type ActiveDialog = {
  close: (value: boolean) => void;
};

let activeDialog: ActiveDialog | null = null;

const STYLE_ID = "mixchat-confirm-style";

const CSS = `
.mixchat-confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.55);
}
.mixchat-confirm-overlay *,
.mixchat-confirm-overlay *::before,
.mixchat-confirm-overlay *::after { box-sizing: border-box; }
.mixchat-confirm-panel {
  width: min(440px, calc(100vw - 32px));
  padding: 18px;
  border: 1px solid var(--color-border-medium, #2a2a32);
  border-radius: var(--radius-lg, 0);
  background: var(--color-bg-secondary, #141417);
  box-shadow: var(--shadow-lg, 0 20px 25px -5px rgba(0, 0, 0, 0.5));
  color: var(--color-text-primary, #f1f5f9);
  font-family: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
  font-size: 13px;
  line-height: 1.5;
}
.mixchat-confirm-message {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.mixchat-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
.mixchat-confirm-button {
  padding: 6px 14px;
  border: 1px solid var(--color-border-medium, #2a2a32);
  border-radius: var(--radius-md, 0);
  background: var(--color-bg-hover, #292930);
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.mixchat-confirm-button:hover {
  background: var(--color-bg-tertiary, #1c1c20);
}
.mixchat-confirm-button:focus-visible {
  outline: 2px solid var(--color-accent, #9e4073);
  outline-offset: 2px;
}
.mixchat-confirm-button[data-variant="danger"] {
  border-color: color-mix(in srgb, var(--color-notification-error, #ef4444) 55%, transparent);
  color: var(--color-notification-error, #ef4444);
}
`;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);
}

function openDialog(
  message: string,
  actions: DialogAction[],
  ariaLabel: string,
  dismissValue: boolean,
): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(dismissValue);

  // Only one prompt can own focus. A second request dismisses the first.
  activeDialog?.close(false);

  const host = document.body || document.documentElement;
  if (!host) return Promise.resolve(dismissValue);

  ensureStyle();

  const opener =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  const overlay = document.createElement("div");
  overlay.className = "mixchat-confirm-overlay";

  const panel = document.createElement("div");
  panel.className = "mixchat-confirm-panel";
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", ariaLabel);

  const body = document.createElement("p");
  body.className = "mixchat-confirm-message";
  body.textContent = message;
  body.id = `mixchat-confirm-message-${Date.now()}`;
  panel.setAttribute("aria-describedby", body.id);

  const actionRow = document.createElement("div");
  actionRow.className = "mixchat-confirm-actions";

  let settled = false;
  let resolve!: (value: boolean) => void;

  const buttons = actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mixchat-confirm-button";
    button.textContent = action.label;
    if (action.danger) button.dataset.variant = "danger";
    button.addEventListener("click", () => close(action.value));
    actionRow.appendChild(button);
    return button;
  });

  panel.append(body, actionRow);
  overlay.appendChild(panel);

  function close(value: boolean): void {
    if (settled) return;
    settled = true;
    activeDialog = null;
    document.removeEventListener("keydown", onKeyDown, true);
    overlay.remove();
    if (opener?.isConnected) {
      try {
        opener.focus();
      } catch {
        // The opener may no longer accept focus.
      }
    }
    resolve(value);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(dismissValue);
      return;
    }
    if (event.key !== "Tab" || buttons.length === 0) return;

    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const result = new Promise<boolean>((res) => {
    resolve = res;
  });

  activeDialog = { close };
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close(dismissValue);
  });
  document.addEventListener("keydown", onKeyDown, true);

  host.appendChild(overlay);
  const initialIndex = actions.findIndex((action) => action.autofocus);
  (buttons[initialIndex] ?? buttons[0])?.focus();

  return result;
}

export function confirmAction(
  message: string,
  options: ConfirmOptions = {},
): Promise<boolean> {
  return openDialog(
    message,
    [
      { label: options.cancelLabel ?? "Cancel", value: false, autofocus: true },
      {
        label: options.confirmLabel ?? "Confirm",
        value: true,
        danger: options.destructive,
      },
    ],
    "Confirm action",
    false,
  );
}

export async function alertAction(
  message: string,
  options: AlertOptions = {},
): Promise<void> {
  await openDialog(
    message,
    [{ label: options.okLabel ?? "OK", value: true, autofocus: true }],
    "Alert",
    true,
  );
}
