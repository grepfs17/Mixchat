import { useEffect, useState } from "react";
import type { TwitchScopeRole } from "../../lib/constants";

export interface TwitchScopeCheckState {
  status: "idle" | "checking" | "ok" | "missing" | "error";
  missingScopes: string[];
  grantedScopes: string[];
  requiredScopes: string[];
}

const EMPTY_STATE: TwitchScopeCheckState = {
  status: "idle",
  missingScopes: [],
  grantedScopes: [],
  requiredScopes: [],
};

const SCOPE_RETRY_BASE_MS = 15_000;
const SCOPE_RETRY_MAX_MS = 120_000;
const SCOPE_CACHE_MAX_ENTRIES = 20;

const scopeResultCache = new Map<string, TwitchScopeCheckState>();

function readCachedScopeResult(
  token: string,
): TwitchScopeCheckState | undefined {
  const cached = scopeResultCache.get(token);
  if (!cached) return undefined;
  scopeResultCache.delete(token);
  scopeResultCache.set(token, cached);
  return cached;
}

function writeCachedScopeResult(
  token: string,
  state: TwitchScopeCheckState,
): void {
  if (scopeResultCache.has(token)) {
    scopeResultCache.delete(token);
  } else if (scopeResultCache.size >= SCOPE_CACHE_MAX_ENTRIES) {
    const oldest = scopeResultCache.keys().next().value;
    if (oldest !== undefined) scopeResultCache.delete(oldest);
  }
  scopeResultCache.set(token, state);
}

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

export function __resetTwitchScopeCheckCacheForTests(): void {
  scopeResultCache.clear();
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Check whether the logged-in Twitch session still has every scope in the
 * app's current TWITCH_SCOPES list. Results are cached per access token,
 * and failed checks retry with backoff or when the window regains focus.
 */
export function useTwitchScopeCheck(
  session: { accessToken?: string; userId?: string } | undefined,
  role: TwitchScopeRole = "viewer",
): TwitchScopeCheckState {
  const accessToken = session?.accessToken;
  const userId = session?.userId;
  const [state, setState] = useState<TwitchScopeCheckState>(EMPTY_STATE);

  useEffect(() => {
    if (!accessToken || !userId) {
      setState(EMPTY_STATE);
      return;
    }

    const token = accessToken;
    const cacheKey = `${role}:${token}`;
    const cached = readCachedScopeResult(cacheKey);
    if (cached) {
      setState(cached);
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = SCOPE_RETRY_BASE_MS;
    let retryNotBefore = 0;
    let failed = false;
    let inFlight = false;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      retryNotBefore = 0;
    };

    function scheduleRetry(delayMs: number, blockUserEvents = false) {
      if (cancelled) return;
      clearRetry();
      const delay = Math.max(0, delayMs);
      if (blockUserEvents) retryNotBefore = Date.now() + delay;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        retryNotBefore = 0;
        void runCheck();
      }, delay);
    }

    function scheduleBackoffRetry() {
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, SCOPE_RETRY_MAX_MS);
      scheduleRetry(delay);
    }

    async function runCheck() {
      if (cancelled || inFlight) return;
      inFlight = true;
      clearRetry();
      try {
        const res = await fetch(
          `/api/auth/twitch/scopes?role=${encodeURIComponent(role)}`,
          { credentials: "same-origin" },
        );
        if (!res.ok) {
          if (!cancelled) {
            if (res.status === 401) {
              failed = false;
              setState((prev) => ({ ...prev, status: "error" }));
              return;
            }
            failed = true;
            setState((prev) => ({ ...prev, status: "error" }));
            if (res.status === 429) {
              const retryAfter = parseRetryAfterMs(
                res.headers.get("Retry-After"),
              );
              scheduleRetry(
                retryAfter !== null
                  ? Math.max(retryAfter, SCOPE_RETRY_BASE_MS)
                  : retryDelay,
                true,
              );
              retryDelay = Math.min(retryDelay * 2, SCOPE_RETRY_MAX_MS);
            } else {
              scheduleBackoffRetry();
            }
          }
          return;
        }
        const data = (await res.json()) as {
          missingScopes?: unknown;
          grantedScopes?: unknown;
          requiredScopes?: unknown;
        };
        const missingScopes = toStringArray(data.missingScopes);
        const grantedScopes = toStringArray(data.grantedScopes);
        const requiredScopes = toStringArray(data.requiredScopes);
        if (cancelled) return;
        const next: TwitchScopeCheckState = {
          status: missingScopes.length > 0 ? "missing" : "ok",
          missingScopes,
          grantedScopes,
          requiredScopes,
        };
        writeCachedScopeResult(cacheKey, next);
        failed = false;
        setState(next);
      } catch {
        if (!cancelled) {
          failed = true;
          setState((prev) => ({ ...prev, status: "error" }));
          scheduleBackoffRetry();
        }
      } finally {
        inFlight = false;
      }
    }

    function canRetryFromUserEvent() {
      return failed && Date.now() >= retryNotBefore;
    }
    function handleVisibilityChange() {
      if (canRetryFromUserEvent() && document.visibilityState === "visible") {
        void runCheck();
      }
    }
    function handleFocus() {
      if (canRetryFromUserEvent()) void runCheck();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    setState((prev) => ({
      ...prev,
      status: "checking",
    }));
    void runCheck();

    return () => {
      cancelled = true;
      clearRetry();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, [accessToken, userId, role]);

  return state;
}
