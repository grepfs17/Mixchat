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

function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Check whether the logged-in Twitch session still has every scope in the
 * app's current TWITCH_SCOPES list. Re-runs when the access token changes,
 * so reconnecting Twitch clears the prompt once scopes are complete.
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

    let cancelled = false;
    setState((prev) => ({
      ...prev,
      status: "checking",
    }));

    fetch("/api/auth/twitch/scopes", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) {
          if (!cancelled) {
            setState((prev) => ({ ...prev, status: "error" }));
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
        setState({
          status: missingScopes.length > 0 ? "missing" : "ok",
          missingScopes,
          grantedScopes,
          requiredScopes,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setState((prev) => ({ ...prev, status: "error" }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, userId]);

  return state;
}
