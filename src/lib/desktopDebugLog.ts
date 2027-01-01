import { IS_DESKTOP } from "./constants";

type DebugValue = string | number | boolean | null | undefined;

/**
 * Logs to the browser console and, in the desktop build, to the sidecar log
 * through `POST /api/desktop/debug-log`. Delivery is best effort.
 */
export function desktopDebugLog(
  scope: string,
  message: string,
  data: Record<string, DebugValue> = {},
): void {
  console.info(`[${scope}] ${message}`, data);
  if (!IS_DESKTOP) return;
  void fetch("/api/desktop/debug-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope, message, data }),
    keepalive: true,
  }).catch(() => {});
}
