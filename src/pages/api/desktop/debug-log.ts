import type { APIRoute } from "astro";
import { IS_DESKTOP } from "../../../lib/constants";
import { checkRateLimit } from "../../../lib/rateLimit";
import { clientAddress } from "../../../lib/clientAddress";

const MAX_BODY_CHARS = 2048;
const MAX_STRING_CHARS = 200;
const MAX_FIELDS = 20;
const ALLOWED_SCOPES = new Set(["hype-train"]);

type LogValue = string | number | boolean | null;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function cleanString(value: string): string {
  return value.replace(/[\r\n\t]/g, " ").slice(0, MAX_STRING_CHARS);
}

function sanitizeData(data: unknown): Record<string, LogValue> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return {};
  }
  const out: Record<string, LogValue> = {};
  for (const [key, value] of Object.entries(data).slice(0, MAX_FIELDS)) {
    if (key.length > 64) continue;
    if (typeof value === "string") out[key] = cleanString(value);
    else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Desktop-only sink for client diagnostics. Release builds have no webview
 * console, so these lines go to the sidecar log (logs/mixchat-server.log).
 */
export const POST: APIRoute = async ({ request }) => {
  if (!IS_DESKTOP) return json({ error: "Not found" }, 404);

  if (
    !checkRateLimit(`${clientAddress(request)}:desktop-debug-log`, 120, 60_000)
  ) {
    return json({ error: "Too many requests" }, 429);
  }

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    return json({ error: "Payload too large" }, 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body !== "object" || body === null) {
    return json({ error: "Invalid body" }, 400);
  }

  const { scope, message, data } = body as Record<string, unknown>;
  if (typeof scope !== "string" || !ALLOWED_SCOPES.has(scope)) {
    return json({ error: "Unknown scope" }, 400);
  }
  const logMessage = typeof message === "string" ? cleanString(message) : "";

  console.info(
    `[debug:${scope}] ${logMessage} ${JSON.stringify(sanitizeData(data))}`,
  );
  return new Response(null, { status: 204 });
};
