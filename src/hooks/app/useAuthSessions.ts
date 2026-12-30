import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PlatformSession } from "../../lib/types";
import { listenForOAuthSession } from "../../lib/oauthSession";
import {
  closeTwitchLoginWindows,
  isTauriShell,
  openExternalUrl,
  openTwitchActivation,
  openTwitchHelp,
} from "../../lib/desktopShell";
import { useTokenRefresh } from "./useTokenRefresh";
import { IS_DESKTOP, IS_TWITCH_ONLY, TWITCH_SCOPES } from "../../lib/constants";
import { KICK_SCOPES } from "../../lib/kick";
import { alertAction } from "../../lib/confirm";

export interface TwitchDeviceState {
  userCode: string;
  verificationUri: string;
  status: "waiting" | "error";
  error?: string;
}

/**
 * Fetch a PKCE challenge for the desktop Google flow. The server stores the
 * matching code_verifier in an httpOnly cookie.
 */
async function fetchPkceChallenge(): Promise<string | undefined> {
  try {
    const res = await fetch("/api/auth/google/pkce", { method: "POST" });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { codeChallenge?: string };
    return body.codeChallenge;
  } catch {
    return undefined;
  }
}

async function fetchKickPkceChallenge(): Promise<string | undefined> {
  try {
    const res = await fetch("/api/auth/kick/pkce", { method: "POST" });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { codeChallenge?: string };
    return body.codeChallenge;
  } catch {
    return undefined;
  }
}

const SESSIONS_KEY = "mixchat_sessions:v1";

/**
 * Safe wrapper around `popup.closed`.
 * Browsers warn when accessing `.closed` on a cross-origin popup whose
 * server sent a `Cross-Origin-Opener-Policy` header (e.g. Google OAuth).
 * This suppresses the console spam while still detecting closed popups.
 */
function isPopupClosed(popup: Window | null): boolean {
  try {
    return !popup || popup.closed;
  } catch {
    return true;
  }
}

/**
 * Fetch a CSRF state token from the server. The server sets an httpOnly
 * cookie that the callback validates before setting any auth cookies.
 * On failure (network error, etc.) falls back to a client-generated UUID
 * so the user can still attempt login. The server will reject the flow
 * if the cookie is missing, but the UX degrades gracefully.
 */
async function fetchOAuthState(flow?: string): Promise<string> {
  try {
    const params = flow ? `?flow=${encodeURIComponent(flow)}` : "";
    const res = await fetch(`/api/auth/oauth-state${params}`);
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const body = (await res.json()) as { state: string };
    return body.state;
  } catch (err) {
    console.warn(
      "Failed to fetch OAuth state from server: login may fail if server is unreachable",
      err,
    );
    // Return a client-generated UUID as last resort. The server will reject
    // the flow (oauth_state cookie won't match), but the error page will
    // make the cause obvious to the user.
    return flow === "drive"
      ? `${crypto.randomUUID()}:drive`
      : crypto.randomUUID();
  }
}

/**
 * Build the Google OAuth request URL. The state parameter is provided by
 * the caller (fetched from the server for CSRF protection). For the Drive
 * flow the state is suffixed with `:drive` so the server-side callback can
 * detect which OAuth flow it is serving.
 *
 * Module-scope: no closure dependencies on the hook, so useCallback
 * would only add React noise.
 */
function buildGoogleAuthUrl(
  scope: string,
  state: string,
  codeChallenge?: string,
): string {
  const clientId = import.meta.env.PUBLIC_YOUTUBE_CLIENT_ID;
  const redirectUri = import.meta.env.PUBLIC_YOUTUBE_REDIRECT_URI;
  try {
    sessionStorage.setItem("youtube_oauth_state", state);
  } catch (_) {
    // sessionStorage may be unavailable in private browsing mode or when
    // the quota is exhausted.
    console.warn("sessionStorage unavailable for OAuth CSRF state");
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  // Desktop (public client) uses PKCE and sends no client secret.
  if (codeChallenge) {
    params.set("code_challenge", codeChallenge);
    params.set("code_challenge_method", "S256");
  }
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/**
 * Open an OAuth popup, centred over the main window. Returns `null` if
 * the browser blocked the popup. Module-scope for the same reason as
 * `buildGoogleAuthUrl`.
 */
function openCenteredPopup(target: string, url: string): Window | null {
  const width = 600;
  const height = 700;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;
  return window.open(
    url,
    target,
    `width=${width},height=${height},left=${left},top=${top}`,
  );
}

export type AuthSessions = {
  twitch?: PlatformSession;
  youtube?: PlatformSession;
  kick?: PlatformSession;
};

function stripTokens<T extends Record<string, PlatformSession | undefined>>(
  sessions: T,
): T {
  const stripped = {} as T;
  for (const key of Object.keys(sessions) as Array<keyof T>) {
    const session = sessions[key];
    if (session) {
      const { accessToken: _dropped, ...rest } = session;
      stripped[key] = rest as T[typeof key];
    }
  }
  return stripped;
}

const REFRESH_OPTIONS = {
  warningThreshold: 10 * 60 * 1000,
  checkInterval: 120 * 1000,
  maxRetries: 3,
} as const;

/**
 * Session-restore flag shared via useSyncExternalStore.
 *
 * The restore itself is a synchronous localStorage read in a mount effect
 * (required for SSR hydration: the server cannot see localStorage, so the
 * first client render must match the server's "still restoring" snapshot).
 * Flipping a useState from true to false in that effect costs an extra
 * render; an external store lets the effect mark completion and notifies
 * only subscribers. getServerSnapshot stays true so hydration matches.
 */
const restoreListeners = new Set<() => void>();
let restoreCompleted = false;

function markRestoreCompleted(): void {
  if (restoreCompleted) return;
  restoreCompleted = true;
  for (const listener of restoreListeners) listener();
}

function subscribeRestore(onStoreChange: () => void): () => void {
  restoreListeners.add(onStoreChange);
  return () => {
    restoreListeners.delete(onStoreChange);
  };
}

function getRestoreSnapshot(): boolean {
  return !restoreCompleted;
}

function getRestoreServerSnapshot(): boolean {
  return true;
}

export type UseAuthSessionsResult = {
  sessions: AuthSessions;
  isLoggingIn: boolean;
  isLoading: boolean;
  isRestoringSession: boolean;
  setIsLoading: (value: boolean) => void;
  twitchLogin: () => void;
  twitchLogout: () => void;
  youtubeLogin: () => void;
  youtubeDriveLogin: () => void;
  youtubeLogout: () => void;
  kickLogin: () => void;
  kickLogout: () => void;
  clearTwitchSession: () => void;
  /** Desktop Device Code Grant modal state (null when closed). */
  twitchDevice: TwitchDeviceState | null;
  cancelTwitchDevice: () => void;
};

export function useAuthSessions(): UseAuthSessionsResult {
  const [sessions, setSessions] = useState<AuthSessions>({});
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const isRestoringSession = useSyncExternalStore(
    subscribeRestore,
    getRestoreSnapshot,
    getRestoreServerSnapshot,
  );
  const [twitchDevice, setTwitchDevice] = useState<TwitchDeviceState | null>(
    null,
  );
  const deviceAbortRef = useRef(false);

  // Skip the very first save run: the mount effect closes over the initial
  // `{}` and would clobber the localStorage copy that the load-effect is
  // about to read in the same commit.
  const isFirstSaveRef = useRef(true);
  // Track popup-poll intervals so they can be cleaned up on unmount.
  const popupPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Cancels an in-flight Tauri Google handoff poll.
  const googleHandoffRequestRef = useRef(0);

  useEffect(() => {
    return () => {
      if (popupPollRef.current) {
        clearInterval(popupPollRef.current);
        popupPollRef.current = null;
      }
      deviceAbortRef.current = true;
      googleHandoffRequestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (isFirstSaveRef.current) {
      isFirstSaveRef.current = false;
      return;
    }
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(stripTokens(sessions)));
  }, [sessions]);

  const handleTwitchSessionUpdate = useCallback(
    (updatedSession: PlatformSession) => {
      setSessions((prev) => ({ ...prev, twitch: updatedSession }));
    },
    [],
  );

  const handleTwitchRefreshError = useCallback((error: Error) => {
    console.error("Token refresh permanently failed:", error);
    setSessions({});
    localStorage.removeItem(SESSIONS_KEY);
  }, []);

  const handleYoutubeSessionUpdate = useCallback(
    (updatedSession: PlatformSession) => {
      setSessions((prev) => ({
        ...prev,
        youtube: {
          ...updatedSession,
          // Preserve hasDriveScope across token refreshes. The refreshed
          // session from the API doesn't include this client-side flag.
          hasDriveScope: prev.youtube?.hasDriveScope,
        },
      }));
    },
    [],
  );

  const handleYoutubeRefreshError = useCallback((error: Error) => {
    console.error("YouTube token refresh permanently failed:", error);
    setSessions((prev) => {
      const next = { ...prev };
      delete next.youtube;
      return next;
    });
  }, []);

  const handleKickSessionUpdate = useCallback(
    (updatedSession: PlatformSession) => {
      setSessions((prev) => ({ ...prev, kick: updatedSession }));
    },
    [],
  );

  const handleKickRefreshError = useCallback((error: Error) => {
    console.error("Kick token refresh permanently failed:", error);
    setSessions((prev) => {
      const next = { ...prev };
      delete next.kick;
      return next;
    });
  }, []);

  const cancelTwitchDevice = useCallback(() => {
    deviceAbortRef.current = true;
    setTwitchDevice(null);
    setIsLoggingIn(false);
    closeTwitchLoginWindows();
  }, []);

  const startTwitchDeviceLogin = useCallback(() => {
    void (async () => {
      deviceAbortRef.current = false;
      setIsLoggingIn(true);
      let interval = 5;
      try {
        const res = await fetch("/api/auth/twitch/device/start", {
          method: "POST",
        });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        interval = data.interval || 5;
        setTwitchDevice({
          userCode: data.userCode,
          verificationUri: data.verificationUri,
          status: "waiting",
        });
        openTwitchHelp();
        openTwitchActivation(data.verificationUri);
      } catch {
        if (!deviceAbortRef.current) {
          setTwitchDevice({
            userCode: "",
            verificationUri: "",
            status: "error",
            error: "Couldn't start Twitch sign-in. Please try again.",
          });
          setIsLoggingIn(false);
        }
        return;
      }

      while (!deviceAbortRef.current) {
        await new Promise((r) => setTimeout(r, interval * 1000));
        if (deviceAbortRef.current) break;
        try {
          const res = await fetch("/api/auth/twitch/device/poll");
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.status === "success" && data.session) {
              setSessions((prev) => ({ ...prev, twitch: data.session }));
              setTwitchDevice(null);
              setIsLoggingIn(false);
              closeTwitchLoginWindows();
              return;
            }
            if (data.status === "pending") continue;
            if (data.status === "slow_down") {
              interval += 5;
              continue;
            }
            if (!deviceAbortRef.current) {
              setTwitchDevice((prev) =>
                prev
                  ? {
                      ...prev,
                      status: "error",
                      error: data.message || "Twitch sign-in failed.",
                    }
                  : prev,
              );
              setIsLoggingIn(false);
            }
            return;
          } else {
            // Terminal states (denied / expired / error) are returned with a
            // 4xx status. Read the JSON payload deliberately to surface them.
            const data = await res.json().catch(() => ({}));
            if (!deviceAbortRef.current) {
              const msg =
                data.status === "denied"
                  ? "Authorization was denied."
                  : data.status === "expired"
                    ? "The code expired, please try again."
                    : data.message || "Twitch sign-in failed.";
              setTwitchDevice((prev) =>
                prev ? { ...prev, status: "error", error: msg } : prev,
              );
              setIsLoggingIn(false);
            }
            return;
          }
        } catch {
          /* transient network error, keep polling */
        }
      }
    })();
  }, []);

  useTokenRefresh(
    sessions.twitch || null,
    handleTwitchSessionUpdate,
    handleTwitchRefreshError,
    REFRESH_OPTIONS,
  );
  useTokenRefresh(
    sessions.youtube || null,
    handleYoutubeSessionUpdate,
    handleYoutubeRefreshError,
    REFRESH_OPTIONS,
  );
  useTokenRefresh(
    sessions.kick || null,
    handleKickSessionUpdate,
    handleKickRefreshError,
    REFRESH_OPTIONS,
  );

  // Restore from localStorage on mount. On reload the accessToken has been
  // stripped for security, so seed expiresAt = now to force an immediate refresh.
  useEffect(() => {
    const saved = localStorage.getItem(SESSIONS_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as AuthSessions;
        const restored: AuthSessions = { ...parsed };
        if (restored.twitch && !restored.twitch.expiresAt) {
          restored.twitch = {
            ...restored.twitch,
            expiresAt: new Date().getTime(),
          };
        }
        if (restored.youtube && !restored.youtube.expiresAt) {
          restored.youtube = {
            ...restored.youtube,
            expiresAt: new Date().getTime(),
          };
        }
        if (restored.kick && !restored.kick.expiresAt) {
          restored.kick = {
            ...restored.kick,
            expiresAt: new Date().getTime(),
          };
        }
        // In Twitch-only mode, discard any non-Twitch session persisted from
        // a previous visit. Those integrations must not activate from stale
        // browser state.
        if (IS_TWITCH_ONLY) {
          delete restored.youtube;
          delete restored.kick;
        }
        setSessions(restored);
        if (!restored.twitch) {
          setIsLoading(false);
        }
      } catch (e) {
        console.error("Failed to load sessions:", e);
        setIsLoading(false);
      }
    } else {
      setIsLoading(false);
    }
    markRestoreCompleted();
  }, []);

  /**
   * Initiate the Twitch OAuth flow. Fetches a CSRF state token from the
   * server so the callback can validate it before setting auth cookies.
   * Falls back to a client-generated UUID if the server is unreachable.
   */
  const twitchLogin = useCallback(() => {
    // Desktop uses the public-client Device Code Grant (no client secret).
    if (IS_DESKTOP) {
      startTwitchDeviceLogin();
      return;
    }

    const clientId = import.meta.env.PUBLIC_TWITCH_CLIENT_ID;
    const redirectUri = import.meta.env.PUBLIC_TWITCH_REDIRECT_URI;

    if (!clientId) {
      void alertAction("Twitch Client ID not configured");
      return;
    }

    void (async () => {
      const state = await fetchOAuthState();
      // Persist to sessionStorage for the inline-script client-side check.
      sessionStorage.setItem("twitch_oauth_state", state);
      // Also persist to localStorage as a fallback for mobile browsers where
      // window.open creates a new tab instead of a popup (new tabs do not
      // inherit sessionStorage).
      try {
        localStorage.setItem(
          "twitch_oauth_state_fb",
          JSON.stringify({
            state,
            returnUrl: window.location.href,
            exp: Date.now() + 5 * 60 * 1000,
          }),
        );
      } catch (_) {
        /* storage may be unavailable (private mode, quota) */
      }

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: TWITCH_SCOPES,
        state,
      });

      const authUrl = `https://id.twitch.tv/oauth2/authorize?${params}`;

      // On mobile, popups are not supported. Navigate the current tab instead.
      const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(
        navigator.userAgent,
      );
      if (isMobileDevice) {
        window.location.href = authUrl;
        return;
      }

      // Desktop: open OAuth in a popup so the main window's React state is preserved.
      const width = 600;
      const height = 700;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;

      const popup = window.open(
        authUrl,
        "twitch_oauth",
        `width=${width},height=${height},left=${left},top=${top}`,
      );

      if (isPopupClosed(popup)) {
        window.location.href = authUrl;
        return;
      }

      setIsLoggingIn(true);

      const removeMessageListener = listenForOAuthSession(
        "twitch",
        popup,
        (session) =>
          setSessions((prev) => ({
            ...prev,
            twitch: session as PlatformSession,
          })),
        () => setIsLoggingIn(false),
      );

      // Storage event listener covers cross-origin popups and new-tab/mobile
      // flows where the callback can't postMessage back to this window.
      const onStorage = (e: StorageEvent) => {
        if (e.key === "mixchat_youtube_auth" && e.newValue) {
          try {
            const { session } = JSON.parse(e.newValue);
            if (session && session.platform === "youtube") {
              setSessions((prev) => ({ ...prev, youtube: session }));
              localStorage.removeItem("mixchat_youtube_auth");
            }
          } catch (err) {
            console.error("Failed to parse youtube auth storage event", err);
          }
        }
        if (e.key === "mixchat_sessions:v1" && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            if (parsed && parsed.twitch) {
              setSessions((prev) => ({ ...prev, twitch: parsed.twitch }));
              setIsLoggingIn(false);
              if (!isPopupClosed(popup)) popup!.close();
              removeMessageListener();
              window.removeEventListener("storage", onStorage);
            }
          } catch (err) {
            console.error("Failed to parse sessions storage event", err);
          }
        }
      };
      window.addEventListener("storage", onStorage);

      // Clean up if popup is closed without completing auth.
      const pollClosed = setInterval(() => {
        if (isPopupClosed(popup)) {
          clearInterval(pollClosed);
          setIsLoggingIn(false);
          removeMessageListener();
          window.removeEventListener("storage", onStorage);
        }
      }, 500);

      return () => {
        clearInterval(pollClosed);
        removeMessageListener();
        window.removeEventListener("storage", onStorage);
      };
    })();
  }, [startTwitchDeviceLogin]);

  /**
   * Fire-and-forget POST to /api/auth/logout so the server clears the
   * httpOnly auth cookies for the given platforms. Uses `keepalive: true`
   * so the request still completes if the user navigates away immediately
   * after clicking sign out. The trailing `.catch` neutralises the async
   * rejection so it isn't logged as an unhandled promise warning.
   */
  const postLogout = useCallback((platforms: string[]) => {
    fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platforms }),
      keepalive: true,
    }).catch(() => {
      /* network unavailable, local state still clears */
    });
  }, []);

  const twitchLogout = useCallback(() => {
    setSessions((prev) => {
      const next = { ...prev };
      delete next.twitch;
      return next;
    });
    postLogout(["twitch"]);
  }, [postLogout]);

  /**
   * Google OAuth in the Tauri shell. Google blocks embedded webviews, so the
   * sign-in page opens in the system browser and the app polls the server for
   * the completed handoff. The poll response sets the auth cookies in the
   * app's own cookie jar.
   */
  const startTauriGoogleLogin = useCallback((flow: "youtube" | "drive") => {
    void (async () => {
      const requestId = googleHandoffRequestRef.current + 1;
      googleHandoffRequestRef.current = requestId;
      setIsLoggingIn(true);

      try {
        const startRes = await fetch("/api/auth/google/desktop/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ flow }),
        });
        if (startRes.status === 404) {
          throw new Error(
            "Google sign-in is disabled on this server. In a desktop dev run, start Mixchat with MIXCHAT_DESKTOP_DEV=1.",
          );
        }
        if (!startRes.ok) {
          throw new Error(`Server returned ${startRes.status}`);
        }
        const start = (await startRes.json()) as {
          handoffId?: string;
          authUrl?: string;
          error?: string;
        };
        if (!start.handoffId || !start.authUrl) {
          throw new Error(start.error || "Invalid Google login response");
        }

        // Open the system browser without navigating the webview. The old
        // location.href approach made WebView2 reload the app page.
        const opened = await openExternalUrl(start.authUrl);
        if (!opened) {
          // Older shells without the command still intercept window.open.
          window.open(start.authUrl, "_blank", "noopener,noreferrer");
        }

        const deadline = Date.now() + 3 * 60 * 1000;
        while (Date.now() < deadline) {
          if (googleHandoffRequestRef.current !== requestId) return;
          await new Promise((resolve) => setTimeout(resolve, 1000));
          if (googleHandoffRequestRef.current !== requestId) return;

          const pollRes = await fetch("/api/auth/google/desktop/poll", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ handoffId: start.handoffId }),
          });
          // A 4xx will not fix itself, so fail now instead of polling until
          // the deadline. 5xx and network hiccups are worth retrying.
          if (pollRes.status >= 400 && pollRes.status < 500) {
            throw new Error(`Google sign-in failed (HTTP ${pollRes.status}).`);
          }
          if (!pollRes.ok) continue;

          const result = (await pollRes.json()) as {
            status?: string;
            flow?: string;
            session?: PlatformSession;
            message?: string;
          };

          if (result.status === "pending") continue;
          if (result.status === "expired") {
            throw new Error("Google sign-in expired. Please try again.");
          }
          if (result.status === "error") {
            throw new Error(result.message || "Google sign-in failed.");
          }
          if (result.status === "complete") {
            if (result.flow === "drive") {
              setSessions((prev) =>
                prev.youtube
                  ? {
                      ...prev,
                      youtube: { ...prev.youtube, hasDriveScope: true },
                    }
                  : prev,
              );
            } else if (result.session) {
              const session = result.session;
              setSessions((prev) => ({ ...prev, youtube: session }));
            }
            setIsLoggingIn(false);
            return;
          }
        }

        throw new Error("Timed out waiting for Google sign-in.");
      } catch (error) {
        if (googleHandoffRequestRef.current !== requestId) return;
        console.error("Google desktop login failed", error);
        setIsLoggingIn(false);
        await alertAction(
          error instanceof Error ? error.message : "Google sign-in failed.",
        );
      }
    })();
  }, []);

  /**
   * Open the YouTube OAuth popup. Fetches a CSRF state token from the
   * server so the callback can validate it before setting auth cookies.
   * Falls back to a full-page redirect when the popup is blocked.
   */
  const openYoutubeOAuth = useCallback(() => {
    if (isTauriShell() || IS_DESKTOP) {
      // Desktop builds must use the server handoff. The popup path would pair
      // the baked client ID with the user's runtime client secret.
      startTauriGoogleLogin("youtube");
      return;
    }

    if (!import.meta.env.PUBLIC_YOUTUBE_CLIENT_ID) {
      void alertAction("YouTube Client ID not configured");
      return;
    }

    void (async () => {
      const state = await fetchOAuthState();
      const codeChallenge = IS_DESKTOP ? await fetchPkceChallenge() : undefined;
      const url = buildGoogleAuthUrl(
        "https://www.googleapis.com/auth/youtube.force-ssl",
        state,
        codeChallenge,
      );
      const popup = openCenteredPopup("youtube_oauth", url);

      if (isPopupClosed(popup)) {
        window.location.href = url;
        return;
      }

      setIsLoggingIn(true);

      const removeMessageListener = listenForOAuthSession(
        "youtube",
        popup,
        (session) =>
          setSessions((prev) => ({
            ...prev,
            youtube: session as PlatformSession,
          })),
        () => setIsLoggingIn(false),
      );

      const pollClosed = setInterval(() => {
        if (isPopupClosed(popup)) {
          clearInterval(pollClosed);
          popupPollRef.current = null;
          setIsLoggingIn(false);
          removeMessageListener();
        }
      }, 500);
      popupPollRef.current = pollClosed;
    })();
  }, [startTauriGoogleLogin]);

  /**
   * Open the Drive-only OAuth popup. Fetches a CSRF state token from the
   * server so the callback can validate it before setting auth cookies.
   * Falls back to a full-page redirect when the popup is blocked.
   */
  const openDriveOAuth = useCallback(() => {
    if (isTauriShell() || IS_DESKTOP) {
      // Same handoff-only rule as the YouTube popup above.
      startTauriGoogleLogin("drive");
      return;
    }

    if (!import.meta.env.PUBLIC_YOUTUBE_CLIENT_ID) {
      void alertAction("YouTube Client ID not configured");
      return;
    }

    void (async () => {
      const state = await fetchOAuthState("drive");
      const codeChallenge = IS_DESKTOP ? await fetchPkceChallenge() : undefined;
      const url = buildGoogleAuthUrl(
        "https://www.googleapis.com/auth/drive.file",
        state,
        codeChallenge,
      );
      const popup = openCenteredPopup("youtube_drive_oauth", url);

      if (isPopupClosed(popup)) {
        window.location.href = url;
        return;
      }

      setIsLoggingIn(true);

      const pollClosed = setInterval(() => {
        if (isPopupClosed(popup)) {
          clearInterval(pollClosed);
          popupPollRef.current = null;
          setIsLoggingIn(false);
        }
      }, 500);
      popupPollRef.current = pollClosed;
    })();
  }, [startTauriGoogleLogin]);

  const youtubeLogin = useCallback(
    () => openYoutubeOAuth(),
    [openYoutubeOAuth],
  );

  const youtubeDriveLogin = useCallback(
    () => openDriveOAuth(),
    [openDriveOAuth],
  );

  // Listen for the Drive OAuth popup completing. The callback sends a
  // 'mixchat_drive_granted' postMessage so we can update hasDriveScope
  // without requiring a full YouTube re-auth.
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === "mixchat_drive_granted") {
        setSessions((prev) => {
          if (!prev.youtube) return prev;
          return {
            ...prev,
            youtube: { ...prev.youtube, hasDriveScope: true },
          };
        });
        setIsLoggingIn(false);
      }
    };
    window.addEventListener("message", onMessage);

    // Also handle storage event fallback for mobile/new-tab flows.
    const onStorage = (e: StorageEvent) => {
      if (e.key === "mixchat_drive_granted" && e.newValue) {
        setSessions((prev) => {
          if (!prev.youtube) return prev;
          return {
            ...prev,
            youtube: { ...prev.youtube, hasDriveScope: true },
          };
        });
        setIsLoggingIn(false);
        try {
          localStorage.removeItem("mixchat_drive_granted");
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const youtubeLogout = useCallback(() => {
    setSessions((prev) => {
      const next = { ...prev };
      delete next.youtube;
      return next;
    });
    // Drive tokens are tied to the same Google account as the YouTube
    // tokens, so signing out of YouTube must also clear the Drive
    // cookies. Otherwise a stale drive_token could be applied to a
    // future Drive request when the same browser signs in to a
    // *different* Google account on a later date.
    postLogout(["youtube", "drive"]);
  }, [postLogout]);

  const kickLogin = useCallback(() => {
    if (IS_TWITCH_ONLY) return;
    const clientId = import.meta.env.PUBLIC_KICK_CLIENT_ID;
    const redirectUri =
      import.meta.env.PUBLIC_KICK_REDIRECT_URI ||
      `${window.location.origin}/auth/kick/callback`;
    if (!clientId) {
      void alertAction("Kick Client ID not configured");
      return;
    }

    void (async () => {
      const state = await fetchOAuthState();
      const codeChallenge = await fetchKickPkceChallenge();
      if (!codeChallenge) {
        void alertAction("Couldn't start Kick sign-in. Please try again.");
        return;
      }
      try {
        sessionStorage.setItem("kick_oauth_state", state);
      } catch (_) {
        console.warn("sessionStorage unavailable for OAuth CSRF state");
      }

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: KICK_SCOPES,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      const authUrl = `https://id.kick.com/oauth/authorize?${params}`;
      const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(
        navigator.userAgent,
      );
      if (isMobileDevice) {
        window.location.href = authUrl;
        return;
      }

      const popup = openCenteredPopup("kick_oauth", authUrl);
      if (isPopupClosed(popup)) {
        window.location.href = authUrl;
        return;
      }

      setIsLoggingIn(true);
      const removeMessageListener = listenForOAuthSession(
        "kick",
        popup,
        (session) =>
          setSessions((prev) => ({
            ...prev,
            kick: session as PlatformSession,
          })),
        () => setIsLoggingIn(false),
      );
      const pollClosed = setInterval(() => {
        if (isPopupClosed(popup)) {
          clearInterval(pollClosed);
          popupPollRef.current = null;
          setIsLoggingIn(false);
          removeMessageListener();
          // The popup may have written the stripped session before closing.
          try {
            const saved = localStorage.getItem(SESSIONS_KEY);
            if (saved) {
              const parsed = JSON.parse(saved) as AuthSessions;
              if (parsed.kick) {
                setSessions((prev) =>
                  prev.kick ? prev : { ...prev, kick: parsed.kick },
                );
              }
            }
          } catch {
            /* storage unavailable */
          }
        }
      }, 500);
      popupPollRef.current = pollClosed;
    })();
  }, []);

  const kickLogout = useCallback(() => {
    setSessions((prev) => {
      const next = { ...prev };
      delete next.kick;
      return next;
    });
    postLogout(["kick"]);
  }, [postLogout]);

  const clearTwitchSession = useCallback(() => {
    setSessions({});
    localStorage.removeItem(SESSIONS_KEY);
  }, []);

  return {
    sessions,
    isLoggingIn,
    isLoading,
    isRestoringSession,
    setIsLoading,
    twitchLogin,
    twitchLogout,
    youtubeLogin,
    youtubeDriveLogin,
    youtubeLogout,
    kickLogin,
    kickLogout,
    clearTwitchSession,
    twitchDevice,
    cancelTwitchDevice,
  };
}
