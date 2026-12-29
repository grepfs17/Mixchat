export type DesktopShell = "tauri" | "electron";

const SHELL_STORAGE_KEY = "mixchat_desktop_shell:v1";

declare global {
  interface Window {
    /** Set by the desktop shell during webview initialization. */
    __MIXCHAT_SHELL__?: string;
    /** Injected by Tauri for the app's own commands. */
    __TAURI_INTERNALS__?: {
      invoke: (
        command: string,
        args?: Record<string, unknown>,
      ) => Promise<unknown>;
    };
  }
}

function normalizeShell(value: string | null | undefined): DesktopShell | null {
  return value === "tauri" || value === "electron" ? value : null;
}

export function getDesktopShell(): DesktopShell | null {
  if (typeof window === "undefined") return null;

  const injected = normalizeShell(window.__MIXCHAT_SHELL__);
  if (injected) {
    try {
      sessionStorage.setItem(SHELL_STORAGE_KEY, injected);
    } catch {
      /* storage may be unavailable */
    }
    return injected;
  }

  // The shell appends this query parameter. It is the reliable marker when
  // initialization scripts do not run on the loopback URL.
  const fromQuery = normalizeShell(
    new URLSearchParams(window.location.search).get("mixchat-shell"),
  );
  if (fromQuery) {
    try {
      sessionStorage.setItem(SHELL_STORAGE_KEY, fromQuery);
    } catch {
      /* storage may be unavailable */
    }
    return fromQuery;
  }

  try {
    return normalizeShell(sessionStorage.getItem(SHELL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function isTauriShell(): boolean {
  return getDesktopShell() === "tauri";
}

/**
 * Opens a URL in the system browser. Desktop builds go through the local server
 * so the webview never navigates or reloads. Returns false when the request
 * failed.
 */
export async function openExternalUrl(url: string): Promise<boolean> {
  if (getDesktopShell()) {
    try {
      const response = await fetch("/api/desktop/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      if (response.ok) return true;
    } catch (error) {
      console.error(
        "Failed to open external URL through the desktop server",
        error,
      );
    }
  }

  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

export interface YouTubeChatRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Official YouTube chat popout, with the full signed-in chat UI. */
export function youtubeChatPopoutUrl(videoId: string): string {
  return `https://www.youtube.com/live_chat?is_popout=1&dark_theme=1&v=${encodeURIComponent(videoId)}`;
}

function invokeShell(
  command: string,
  args?: Record<string, unknown>,
): Promise<unknown> {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return Promise.reject(new Error("Desktop shell IPC is unavailable"));
  }
  return internals.invoke(command, args);
}

/**
 * Places the shell's YouTube popout window over the split panel. The shell owns
 * the window, so the page only reports the rectangle in content-webview
 * coordinates.
 */
export function youtubeChatSync(
  videoId: string,
  rect: YouTubeChatRect,
): Promise<void> {
  if (!isTauriShell()) return Promise.resolve();
  return invokeShell("youtube_chat_sync", { videoId, ...rect }).then(
    () => undefined,
  );
}

/** Removes the popout window when the panel unmounts. */
export function youtubeChatDetach(): Promise<void> {
  if (!isTauriShell()) return Promise.resolve();
  return invokeShell("youtube_chat_detach").then(() => undefined);
}

/**
 * Opens Twitch's device activation page. Tauri keeps it in an app webview so
 * the same login stores Twitch cookies for the embedded player.
 */
export function openTwitchActivation(activationUrl: string): void {
  if (isTauriShell()) {
    window.open(
      `/desktop/twitch-activate?url=${encodeURIComponent(activationUrl)}`,
      "_blank",
      "noopener,noreferrer",
    );
    return;
  }
  window.open(activationUrl, "_blank", "noopener,noreferrer");
}

/**
 * Opens the Twitch login guide in a shell child window. The shell opens it
 * alongside the device-code modal and closes it when the login ends.
 */
export function openTwitchHelp(): void {
  if (!isTauriShell()) return;
  window.open("/desktop/twitch-help", "_blank", "noopener,noreferrer");
}

/**
 * Closes the Twitch login child windows (guide and activation page) when the
 * device login succeeds or is cancelled. Uses the same window.open
 * interception as the other shell actions.
 */
export function closeTwitchLoginWindows(): void {
  if (!isTauriShell()) return;
  window.open("/desktop/twitch-close", "_blank", "noopener,noreferrer");
}
