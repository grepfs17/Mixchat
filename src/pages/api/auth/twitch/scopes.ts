import type { APIRoute } from "astro";
import { checkRateLimit } from "../../../../lib/rateLimit";
import { clientAddress } from "../../../../lib/clientAddress";
import { TWITCH_SCOPES } from "../../../../lib/constants";

const TWITCH_VALIDATE_URL = "https://id.twitch.tv/oauth2/validate";
const REQUIRED_SCOPES = TWITCH_SCOPES.split(/\s+/).filter(Boolean);
const SCOPE_CACHE_TTL_MS = 120_000;
const SCOPE_CACHE_MAX_ENTRIES = 500;

interface ScopeCacheEntry {
  expiresAt: number;
  grantedScopes: string[];
}

const scopeCache = new Map<string, ScopeCacheEntry>();

function readCachedScopes(accessToken: string): string[] | null {
  const entry = scopeCache.get(accessToken);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    scopeCache.delete(accessToken);
    return null;
  }
  scopeCache.delete(accessToken);
  scopeCache.set(accessToken, entry);
  return entry.grantedScopes;
}

function writeCachedScopes(accessToken: string, grantedScopes: string[]): void {
  if (scopeCache.size >= SCOPE_CACHE_MAX_ENTRIES) {
    const oldest = scopeCache.keys().next().value;
    if (oldest !== undefined) scopeCache.delete(oldest);
  }
  scopeCache.set(accessToken, {
    expiresAt: Date.now() + SCOPE_CACHE_TTL_MS,
    grantedScopes,
  });
}

export function __resetScopeCacheForTests(): void {
  scopeCache.clear();
}

const json = (
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });

/**
 * Compare the scopes granted to the current httpOnly Twitch token against the
 * app's current TWITCH_SCOPES. Uses Twitch's validate endpoint so old sessions
 * are detected even if they predate newly added scopes.
 */
export const GET: APIRoute = async ({ request, cookies }) => {
  if (!checkRateLimit(`${clientAddress(request)}:twitch-scopes`, 30, 60_000)) {
    return json({ error: "Too many requests" }, 429, { "Retry-After": "60" });
  }

  const accessToken = cookies.get("twitch_token")?.value;
  if (!accessToken) {
    return json({ error: "Not authenticated" }, 401);
  }

  let grantedScopes = readCachedScopes(accessToken);
  if (!grantedScopes) {
    try {
      const res = await fetch(TWITCH_VALIDATE_URL, {
        headers: { Authorization: `OAuth ${accessToken}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          return json({ error: "Session expired" }, 401);
        }
        return json({ error: "Twitch validation failed" }, 502);
      }

      const data = (await res.json()) as { scopes?: unknown };
      grantedScopes = Array.isArray(data.scopes)
        ? data.scopes.filter(
            (scope): scope is string => typeof scope === "string",
          )
        : [];
      writeCachedScopes(accessToken, grantedScopes);
    } catch (error) {
      console.error("Twitch scope validation failed:", error);
      return json({ error: "Twitch validation failed" }, 502);
    }
  }

  const grantedSet = new Set(grantedScopes);
  const missingScopes = REQUIRED_SCOPES.filter(
    (scope) => !grantedSet.has(scope),
  );

  return json({
    requiredScopes: REQUIRED_SCOPES,
    grantedScopes,
    missingScopes,
  });
};
