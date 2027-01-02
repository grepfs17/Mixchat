import { useEffect, useState } from "react";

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

const scopeResultCache = new Map<string, TwitchScopeCheckState>();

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
    const cached = scopeResultCache.get(token);
    if (cached) {
      setState(cached);
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = SCOPE_RETRY_BASE_MS;
    let failed = false;
    let inFlight = false;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    function scheduleRetry() {
      if (cancelled) return;
      clearRetry();
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void runCheck();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, SCOPE_RETRY_MAX_MS);
    }

    async function runCheck() {
      if (cancelled || inFlight) return;
      inFlight = true;
      clearRetry();
      try {
        const res = await fetch("/api/auth/twitch/scopes", {
          credentials: "same-origin",
        });
        if (!res.ok) {
          if (!cancelled) {
            failed = true;
            setState((prev) => ({ ...prev, status: "error" }));
            scheduleRetry();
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
        scopeResultCache.set(token, next);
        failed = false;
        setState(next);
      } catch {
        if (!cancelled) {
          failed = true;
          setState((prev) => ({ ...prev, status: "error" }));
          scheduleRetry();
        }
      } finally {
        inFlight = false;
      }
    }

    function handleVisibilityChange() {
      if (failed && document.visibilityState === "visible") void runCheck();
    }
    function handleFocus() {
      if (failed) void runCheck();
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
  }, [accessToken, userId]);

  return state;
}
