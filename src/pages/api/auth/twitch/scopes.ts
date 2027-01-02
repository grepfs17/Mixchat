import { createHash } from "node:crypto";
import type { APIRoute } from "astro";
import { checkRateLimit } from "../../../../lib/rateLimit";
import { clientAddress } from "../../../../lib/clientAddress";
import {
  TWITCH_REQUIRED_SCOPES,
  normalizeTwitchScopeRole,
} from "../../../../lib/constants";
import { LruCache } from "../../../../lib/lruCache";

const TWITCH_VALIDATE_URL = "https://id.twitch.tv/oauth2/validate";
const SCOPE_CACHE_TTL_MS = 120_000;
const SCOPE_CACHE_MAX_ENTRIES = 500;

interface ScopeCacheEntry {
  expiresAt: number;
  grantedScopes: string[];
}

const scopeCache = new LruCache<string, ScopeCacheEntry>(
  SCOPE_CACHE_MAX_ENTRIES,
);

function hashToken(accessToken: string): string {
  return createHash("sha256").update(accessToken).digest("hex");
}

function pruneExpiredScopes(now = Date.now()): void {
  scopeCache.prune((entry) => now >= entry.expiresAt);
}

function readCachedScopes(tokenHash: string): string[] | null {
  const now = Date.now();
  pruneExpiredScopes(now);
  const entry = scopeCache.get(tokenHash);
  if (!entry || now >= entry.expiresAt) return null;
  return entry.grantedScopes;
}

function writeCachedScopes(tokenHash: string, grantedScopes: string[]): void {
  const now = Date.now();
  pruneExpiredScopes(now);
  scopeCache.set(tokenHash, {
    expiresAt: now + SCOPE_CACHE_TTL_MS,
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
 * scopes required for the user's role in the current channel. Uses Twitch's
 * validate endpoint so old sessions are detected even if they predate newly
 * added scopes.
 */
export const GET: APIRoute = async ({ request, cookies }) => {
  const role = normalizeTwitchScopeRole(
    new URL(request.url).searchParams.get("role"),
  );
  const requiredScopes = TWITCH_REQUIRED_SCOPES[role];
  const accessToken = cookies.get("twitch_token")?.value;
  if (!accessToken) {
    return json({ error: "Not authenticated" }, 401);
  }

  if (!checkRateLimit(`${clientAddress(request)}:twitch-scopes`, 30, 60_000)) {
    return json({ error: "Too many requests" }, 429, { "Retry-After": "60" });
  }

  const tokenHash = hashToken(accessToken);
  let grantedScopes = readCachedScopes(tokenHash);
  if (!grantedScopes) {
    // Cache-miss validations are also capped per token hash and globally so
    // rotating cookies or X-Forwarded-For cannot multiply upstream calls.
    if (
      !checkRateLimit(`twitch-scopes-validate:${tokenHash}`, 10, 60_000) ||
      !checkRateLimit("twitch-scopes-validate:global", 300, 60_000)
    ) {
      return json({ error: "Too many requests" }, 429, { "Retry-After": "60" });
    }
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
      writeCachedScopes(tokenHash, grantedScopes);
    } catch (error) {
      console.error("Twitch scope validation failed:", error);
      return json({ error: "Twitch validation failed" }, 502);
    }
  }

  const grantedSet = new Set(grantedScopes);
  const missingScopes = requiredScopes.filter(
    (scope) => !grantedSet.has(scope),
  );

  return json({
    requiredScopes,
    grantedScopes,
    missingScopes,
  });
};
