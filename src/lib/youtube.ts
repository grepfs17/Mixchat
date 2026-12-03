import { AsyncLocalStorage } from "node:async_hooks";
import { Innertube, Parser } from "youtubei.js";
import { googleFetch } from "./google";
import { getPoToken, invalidatePoToken } from "./potoken";
import { YT_USER_AGENT } from "./constants";

let yt: Innertube | null = null;
let isInitializing = false;

const moderationScope = new AsyncLocalStorage<true>();

/**
 * Marks requests made inside `fn` as viewer moderation actions. A 403 there
 * means the moderator lacks permission, not that the proxy is blocked, so it
 * must not count against proxy health.
 */
export function runAsModerationAction<T>(fn: () => Promise<T>): Promise<T> {
  return moderationScope.run(true, fn);
}

Parser.setParserErrorHandler(({ error_type }) => {
  if (error_type === "class_not_found") return;
});

function invalidateInnertube(): void {
  yt = null;
  if (!YT_PROXIES.length) {
    invalidatePoToken();
  }
}

let last403Time = 0;
const COOLDOWN_AFTER_403_MS = 30_000;

const YT_PROXIES: string[] = process.env.YT_PROXY
  ? process.env.YT_PROXY.split(",")
      .map((u: string) => u.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  : [];
const YT_PROXY_TOKEN = process.env.YT_PROXY_TOKEN;

let proxyFailCounts: Record<string, number> = {};
let proxyCooldownUntil: Record<string, number> = {};
const PROXY_MAX_FAILS = 3;
const PROXY_COOLDOWN_MS = 30_000;

function selectProxy(
  proxies: string[] = YT_PROXIES,
  videoId?: string,
): string | undefined {
  if (!proxies.length) return undefined;
  const now = Date.now();

  // Without a videoId, return first available (backward compat).
  if (!videoId) {
    for (const proxy of proxies) {
      if (proxyCooldownUntil[proxy] && now < proxyCooldownUntil[proxy])
        continue;
      return proxy;
    }
    return proxies[0];
  }

  // Hash-based distribution: same videoId always maps to the same proxy,
  // different videos spread evenly. Failover to next available on cooldown.
  const idx = simpleHash(videoId) % proxies.length;
  for (let i = 0; i < proxies.length; i++) {
    const proxy = proxies[(idx + i) % proxies.length];
    if (proxyCooldownUntil[proxy] && now < proxyCooldownUntil[proxy]) continue;
    return proxy;
  }
  return proxies[idx]; // all cooled down, return hash pick anyway
}

/** Deterministic string hash (djb2 variant). Non-cryptographic, good distribution. */
function simpleHash(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function markProxyFailed(proxy: string, cooldownMs?: number): void {
  proxyFailCounts[proxy] = (proxyFailCounts[proxy] || 0) + 1;
  const effectiveCooldown =
    Number.isFinite(cooldownMs) && cooldownMs! > 0
      ? cooldownMs!
      : PROXY_COOLDOWN_MS;
  if (proxyFailCounts[proxy] >= PROXY_MAX_FAILS || cooldownMs) {
    proxyCooldownUntil[proxy] = Date.now() + effectiveCooldown;
    console.warn(
      `[YouTube Proxy] ${proxy} failed ${proxyFailCounts[proxy]} time(s). Cooling down for ${effectiveCooldown / 1000}s`,
    );
    proxyFailCounts[proxy] = 0;
  }
}

function markProxyOk(proxy: string): void {
  delete proxyFailCounts[proxy];
  delete proxyCooldownUntil[proxy];
}

export function _resetProxyState(): void {
  proxyFailCounts = {};
  proxyCooldownUntil = {};
}

export function _getProxyState() {
  return { failCounts: proxyFailCounts, cooldownUntil: proxyCooldownUntil };
}

export function _resetThrottleState(): void {
  throttleTimestamps.clear();
}

export function _getThrottleState() {
  return Object.fromEntries(throttleTimestamps);
}

export { selectProxy, markProxyFailed, markProxyOk, PROXY_MAX_FAILS };
export { extractVideoId, getThrottleKey, simpleHash };

const LIVE_CHAT_POLL_MIN_MS = parseInt(
  process.env.YT_CHAT_POLL_MIN_MS || "2000",
  10,
);
const METADATA_POLL_MIN_MS = parseInt(
  process.env.YT_METADATA_POLL_MIN_MS || "30000",
  10,
);

// Per-videoId throttle timestamps so each session polls independently.
// Key format: "live_chat:<videoId>" or "metadata:<videoId>"
const throttleTimestamps = new Map<string, number>();

function extractVideoId(body: string | undefined): string | null {
  if (!body) return null;
  try {
    const parsed = JSON.parse(body);
    // InnerTube live_chat/get_live_chat sends videoId at top level
    if (parsed.videoId) return String(parsed.videoId);
    // updated_metadata may also carry videoId
    if (parsed.context?.videoId) return String(parsed.context.videoId);
  } catch {}
  return null;
}

function getThrottleKey(
  urlStr: string,
  body?: string,
  namespace?: string,
): string | null {
  let key: string | null = null;
  if (urlStr.includes("/live_chat/get_live_chat")) {
    const videoId = extractVideoId(body);
    key = videoId ? `live_chat:${videoId}` : "live_chat";
  } else if (urlStr.includes("/updated_metadata")) {
    const videoId = extractVideoId(body);
    key = videoId ? `metadata:${videoId}` : "metadata";
  }
  if (!key) return null;
  return namespace ? `${namespace}|${key}` : key;
}

function getThrottleBaseKey(compositeKey: string): string {
  // Authenticated sessions are namespaced per viewer so they poll independently.
  const pipe = compositeKey.indexOf("|");
  const unnamespaced =
    pipe >= 0 ? compositeKey.slice(pipe + 1) : compositeKey;
  const idx = unnamespaced.indexOf(":");
  return idx >= 0 ? unnamespaced.slice(0, idx) : unnamespaced;
}

function getThrottleInterval(compositeKey: string): number {
  const base = getThrottleBaseKey(compositeKey);
  return base === "live_chat" ? LIVE_CHAT_POLL_MIN_MS : METADATA_POLL_MIN_MS;
}

// Evict stale throttle entries every 60s to prevent unbounded growth.
setInterval(() => {
  const now = Date.now();
  for (const [key, expiresAt] of throttleTimestamps) {
    if (now > expiresAt) throttleTimestamps.delete(key);
  }
}, 60_000);

export interface YouTubeAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

const AUTH_REFRESH_MARGIN_MS = 5 * 60_000;

/**
 * InnerTube accepts a viewer's OAuth token on the live-chat endpoints, but not
 * on player/next/browse. Sending it there makes the whole session fall back to
 * guest, which silently hides moderator-only AutoMod holds. Only these
 * endpoints carry the token.
 */
export function isAuthenticatedChatRequest(url: string): boolean {
  return (
    url.includes("/youtubei/v1/live_chat/") ||
    url.includes("/youtubei/v1/updated_metadata")
  );
}

function getOAuthClientCredentials(): {
  clientId?: string;
  clientSecret?: string;
} {
  return {
    clientId:
      import.meta.env.PUBLIC_YOUTUBE_CLIENT_ID ||
      process.env.PUBLIC_YOUTUBE_CLIENT_ID,
    clientSecret:
      import.meta.env.YOUTUBE_CLIENT_SECRET ||
      process.env.YOUTUBE_CLIENT_SECRET,
  };
}

/**
 * Refreshes a viewer's access token. Called lazily from the fetch wrapper so
 * long-lived SSE chats outlive the one-hour token lifetime.
 */
async function refreshAuthTokens(auth: YouTubeAuthTokens): Promise<void> {
  if (!auth.refreshToken) return;

  const { clientId, clientSecret } = getOAuthClientCredentials();
  if (!clientId) return;

  const data = await refreshYoutubeToken(
    auth.refreshToken,
    clientId,
    clientSecret,
  );
  if (!data?.access_token) return;

  auth.accessToken = data.access_token;
  const expiresIn = Number(data.expires_in) || 3600;
  auth.expiresAt = Date.now() + expiresIn * 1000;
}

async function buildInnertubeOptions(): Promise<Record<string, any>> {
  const innertubeOptions: Record<string, any> = {};
  let clientType = (process.env.YT_CLIENT || "WEB").toUpperCase();

  if (clientType === "TV") clientType = "TVHTML5";
  if (clientType === "TVHTML5_TV")
    clientType = "TVHTML5_SIMPLY_EMBEDDED_PLAYER";

  innertubeOptions.client_type = clientType;

  if (process.env.YT_USER_AGENT) {
    innertubeOptions.user_agent = process.env.YT_USER_AGENT;
  } else if (clientType === "WEB") {
    innertubeOptions.user_agent = YT_USER_AGENT;
  }

  innertubeOptions.generate_session_locally =
    process.env.YT_GENERATE_SESSION_LOCALLY === "false" ? false : true;

  // Proxies handle PoToken and visitor data. Otherwise generate or use env vars.
  if (!YT_PROXIES.length) {
    const envPoToken = process.env.YT_POTOKEN;
    const envVisitorData = process.env.YT_VISITOR_DATA;

    if (envPoToken) {
      innertubeOptions.po_token = envPoToken;
    }
    if (envVisitorData) {
      innertubeOptions.visitor_data = envVisitorData;
    }

    const autoPotoken =
      !envPoToken &&
      !envVisitorData &&
      clientType === "WEB" &&
      process.env.YT_POTOKEN !== "off";

    if (autoPotoken) {
      try {
        const tokenData = await getPoToken();
        innertubeOptions.po_token = tokenData.poToken;
        innertubeOptions.visitor_data = tokenData.visitorData;
      } catch (poErr) {
        const msg = poErr instanceof Error ? poErr.message : String(poErr);
        console.warn(
          "[YouTube] Auto PoToken generation failed, continuing without it:",
          msg,
        );
      }
    }
  }

  if (process.env.YT_DEBUG === "1") {
    console.debug(`[YouTube] Initializing Innertube (${clientType} client)`, {
      hasPoToken: !!innertubeOptions.po_token,
      hasVisitorData: !!innertubeOptions.visitor_data,
      useProxy: !!YT_PROXIES.length,
    });
  }

  return innertubeOptions;
}

function normalizeHeaders(raw: any): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;

  if (typeof raw.entries === "function") {
    for (const [k, v] of raw.entries()) {
      try {
        headers[k.toLowerCase()] = String(v);
      } catch {}
    }
  } else if (typeof raw.forEach === "function") {
    try {
      raw.forEach((v: any, k: string) => {
        try {
          headers[k.toLowerCase()] = String(v);
        } catch {}
      });
    } catch {}
  } else if (typeof raw === "object") {
    for (const k of Object.keys(raw)) {
      try {
        headers[k.toLowerCase()] = String(raw[k]);
      } catch {}
    }
  }

  return headers;
}

interface InnertubeFetchOptions {
  auth?: YouTubeAuthTokens;
  /** Namespace throttling so authenticated viewers don't serialize each other. */
  throttleNamespace?: string;
  /** Don't poison the shared anonymous session on a viewer-specific 403. */
  allowGlobalInvalidation: boolean;
  /** Matches the client's configured user agent (undefined for non-WEB). */
  baseUserAgent?: string;
}

export function createInnertubeFetch({
  auth,
  throttleNamespace,
  allowGlobalInvalidation,
  baseUserAgent,
}: InnertubeFetchOptions) {
  const baseReferer = (process.env.ORIGIN || "https://www.youtube.com/").replace(
    /\/?$/,
    "/",
  );

  return async (input: any, init?: any): Promise<Response> => {
    const isModerationAction = moderationScope.getStore() === true;
    let urlStr = "";
    try {
      if (typeof input === "string") urlStr = input;
      else if (input && typeof input === "object" && "url" in input)
        urlStr = String((input as any).url);
      else urlStr = String(input);
    } catch {
      urlStr = String(input);
    }

    if (auth) {
      try {
        if (Date.now() > auth.expiresAt - AUTH_REFRESH_MARGIN_MS) {
          await refreshAuthTokens(auth);
        }
      } catch (err) {
        console.warn(
          "[YouTube] OAuth token refresh failed:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    const body = typeof init?.body === "string" ? init.body : undefined;
    const throttleKey = getThrottleKey(urlStr, body, throttleNamespace);
    if (throttleKey) {
      const interval = getThrottleInterval(throttleKey);
      if (interval > 0) {
        const now = Date.now();
        const lastRun = throttleTimestamps.get(throttleKey) || 0;
        const elapsed = Math.max(0, now - lastRun);
        const wait = Math.max(0, interval - elapsed);
        // Set expiry so the cleanup interval can evict stale entries
        throttleTimestamps.set(throttleKey, now + wait + interval);
        if (wait > 0 && Number.isFinite(wait))
          await new Promise((r) => setTimeout(r, wait));
      }
    }

    const incomingHeaders = normalizeHeaders(init?.headers);
    if (auth) {
      // Never leak the token to non-InnerTube fetches (thumbnails/player JS).
      // Player/next must stay anonymous: a rejected token there drops the
      // whole session to guest and hides moderator-only chat items.
      if (isAuthenticatedChatRequest(urlStr)) {
        incomingHeaders.authorization = `Bearer ${auth.accessToken}`;
      } else {
        delete incomingHeaders.authorization;
      }
    }

    // Proxy InnerTube API calls. Thumbnails and player assets stay direct.
    if (YT_PROXIES.length) {
      try {
        const targetUrl = new URL(urlStr);
        if (
          targetUrl.hostname === "www.youtube.com" &&
          targetUrl.pathname.startsWith("/youtubei/")
        ) {
          const proxyPath = targetUrl.pathname + targetUrl.search;

          const proxyHeaders: Record<string, string> = {
            "Content-Type":
              incomingHeaders["content-type"] ||
              (body ? "application/json" : "application/x-www-form-urlencoded"),
          };
          if (YT_PROXY_TOKEN) {
            proxyHeaders["Authorization"] = `Bearer ${YT_PROXY_TOKEN}`;
          }
          // Keep the proxy secret in Authorization and forward the viewer
          // token separately so the proxy can map it to YouTube's header.
          const userAuthorization = incomingHeaders.authorization;
          if (userAuthorization?.startsWith("Bearer ")) {
            proxyHeaders["X-YouTube-User-Authorization"] = userAuthorization;
          }

          const method = init?.method || (body ? "POST" : "GET");

          const requestVideoId = extractVideoId(body) ?? undefined;
          const startIndex = YT_PROXIES.indexOf(
            selectProxy(YT_PROXIES, requestVideoId)!,
          );
          const order =
            startIndex >= 0
              ? [
                  ...YT_PROXIES.slice(startIndex),
                  ...YT_PROXIES.slice(0, startIndex),
                ]
              : YT_PROXIES;

          const now = Date.now();
          const available = order.filter(
            (p) => !proxyCooldownUntil[p] || now >= proxyCooldownUntil[p],
          );
          const tryOrder = available.length ? available : order;
          let lastError: Error | null = null;
          let lastStatus = 0;

          for (const proxy of tryOrder) {
            const proxyUrl = `${proxy}/api/youtube${proxyPath}`;

            if (process.env.YT_DEBUG === "1") {
              console.debug("[YouTube Proxy] Trying:", proxyUrl);
            }

            try {
              const proxyRes = await fetch(proxyUrl, {
                method,
                headers: proxyHeaders,
                body,
              });

              if (proxyRes.status === 503) {
                const errBody = await proxyRes.text().catch(() => "");
                let retryAfter: number | undefined;
                try {
                  const parsed = JSON.parse(errBody);
                  if (parsed.retryAfter) {
                    const ms = Number(parsed.retryAfter) * 1000;
                    if (Number.isFinite(ms) && ms > 0) retryAfter = ms;
                  }
                } catch {}
                console.error(
                  `[YouTube Proxy] ${proxy} returned 503 (YouTube blocked):`,
                  errBody.slice(0, 500),
                );
                markProxyFailed(proxy, retryAfter);
                lastError = new Error(errBody || "503");
                lastStatus = 503;
                continue;
              }

              if (proxyRes.status >= 500) {
                console.error(
                  `[YouTube Proxy] ${proxy} server error ${proxyRes.status}`,
                );
                markProxyFailed(proxy);
                lastError = new Error(`Server error ${proxyRes.status}`);
                lastStatus = proxyRes.status;
                continue;
              }

              if (proxyRes.status === 403) {
                // A moderator action is rejected by YouTube for permission
                // reasons. Another proxy would get the same answer, so return
                // it without penalizing this proxy.
                if (isModerationAction) return proxyRes;
                markProxyFailed(proxy);
                lastError = new Error(`Forbidden (403)`);
                lastStatus = 403;
                continue;
              }

              markProxyOk(proxy);
              return proxyRes;
            } catch (fetchErr: any) {
              console.error(
                `[YouTube Proxy] ${proxy} request failed:`,
                fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
              );
              markProxyFailed(proxy);
              lastError =
                fetchErr instanceof Error
                  ? fetchErr
                  : new Error(String(fetchErr));
              continue;
            }
          }

          console.error("[YouTube Proxy] All proxies failed");
          if (lastStatus === 403 && allowGlobalInvalidation) {
            // Don't invalidate Innertube here: a 403 on one video
            // doesn't mean the session is broken for other videos.
            last403Time = Date.now();
          }
          return new Response(lastError?.message || "All proxies failed", {
            status: lastStatus || 502,
            headers: { "Content-Type": "application/json" },
          });
        }
      } catch (parseErr) {
        if (process.env.YT_DEBUG === "1")
          console.debug(
            "[YouTube Proxy] URL parse failed, falling back to direct fetch",
            parseErr,
          );
      }
    }

    // Direct fetch (no proxy, or non-YouTube URL like thumbnails)
    if ("x-goog-visitor-id" in incomingHeaders) {
      if (!incomingHeaders["x-goog-visitor-id"]?.trim())
        delete incomingHeaders["x-goog-visitor-id"];
    }

    if (!incomingHeaders["user-agent"] && baseUserAgent)
      incomingHeaders["user-agent"] = baseUserAgent;
    if (!incomingHeaders["referer"]) incomingHeaders["referer"] = baseReferer;
    if (!incomingHeaders["accept-language"])
      incomingHeaders["accept-language"] = "en-US,en;q=0.9";

    if (process.env.YT_DEBUG === "1") {
      const keys = Object.keys(incomingHeaders);
      console.debug(
        "[YouTube] direct fetch:",
        urlStr.slice(0, 100),
        keys.join(", "),
      );
    }

    const merged = { ...(init || {}), headers: incomingHeaders };
    const res = await fetch(input, merged);

    if (res.status === 403) {
      if (allowGlobalInvalidation) {
        last403Time = Date.now();
        console.error("[YouTube] Direct fetch 403, invalidating session.", {
          url: urlStr,
        });
        invalidateInnertube();
      }
    } else if (res.status >= 400) {
      console.error("[YouTube] Direct fetch non-OK", {
        url: urlStr,
        status: res.status,
      });
    }

    return res;
  };
}

export async function getInnertube() {
  if (yt) return yt;

  const timeSince403 = Date.now() - last403Time;
  if (timeSince403 < COOLDOWN_AFTER_403_MS) {
    const wait = COOLDOWN_AFTER_403_MS - timeSince403;
    throw new Error(
      `[YouTube] Cooling down after 403, retrying in ${Math.ceil(wait / 1000)}s`,
    );
  }

  if (isInitializing) {
    throw new Error("[YouTube] Innertube initialization already in progress");
  }
  isInitializing = true;

  try {
    const innertubeOptions = await buildInnertubeOptions();
    innertubeOptions.fetch = createInnertubeFetch({
      allowGlobalInvalidation: true,
      baseUserAgent: innertubeOptions.user_agent,
    });

    yt = await Innertube.create(innertubeOptions);
    return yt;
  } catch (error) {
    yt = null;
    if (error instanceof Error && /status code 403/i.test(error.message)) {
      last403Time = Date.now();
    }
    throw error;
  } finally {
    isInitializing = false;
  }
}

/**
 * InnerTube client whose live-chat requests carry a viewer's OAuth token, so
 * moderator-only AutoMod events stay scoped to that viewer. The session itself
 * stays signed out: the fetch wrapper owns auth and refreshes the token.
 */
export async function createAuthenticatedInnertube(
  tokens: YouTubeAuthTokens,
  options: {
    throttleNamespace?: string;
    /**
     * InnerTube client used for the authenticated requests. OAuth only works
     * with the TV client now, so authenticated chat must not use WEB.
     */
    clientType?: string;
  } = {},
): Promise<{ yt: Innertube; auth: YouTubeAuthTokens }> {
  const auth: YouTubeAuthTokens = { ...tokens };

  // Refresh now so the long-lived session starts with a full token lifetime.
  try {
    await refreshAuthTokens(auth);
  } catch (err) {
    console.warn(
      "[YouTube] OAuth token refresh failed; using current token:",
      err instanceof Error ? err.message : String(err),
    );
  }

  const innertubeOptions = await buildInnertubeOptions();
  if (options.clientType) innertubeOptions.client_type = options.clientType;
  innertubeOptions.fetch = createInnertubeFetch({
    auth,
    throttleNamespace: options.throttleNamespace,
    allowGlobalInvalidation: false,
    baseUserAgent: innertubeOptions.user_agent,
  });

  const client = await Innertube.create(innertubeOptions);

  return { yt: client, auth };
}

export async function getYoutubeAccessToken(
  code: string,
  clientId: string,
  redirectUri: string,
  options: { clientSecret?: string; codeVerifier?: string } = {},
) {
  const { clientSecret, codeVerifier } = options;
  const params = new URLSearchParams({
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  // Confidential (web) clients send the secret. Public (desktop) clients use
  // PKCE and must NOT send a secret.
  if (clientSecret) params.set("client_secret", clientSecret);
  if (codeVerifier) params.set("code_verifier", codeVerifier);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to get YouTube access token: ${err}`);
  }

  return res.json();
}

export async function getYoutubeUser(accessToken: string) {
  let data: any;
  try {
    data = await googleFetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      { action: "channels.list", caller: "getYoutubeUser" },
    );
  } catch (e: any) {
    const raw = e?.message ?? String(e);
    const message = raw.replace(/^Google API error:\s*/i, "");
    throw new Error(`Failed to get YouTube user: ${message}`);
  }

  if (!data.items || data.items.length === 0) {
    const err = new Error("No YouTube channel found for this user");
    err.name = "NoChannelError";
    throw err;
  }

  const channel = data.items[0];
  return {
    userId: channel.id,
    displayName: channel.snippet.title,
    profileImageUrl: channel.snippet.thumbnails.default?.url,
  };
}

export async function refreshYoutubeToken(
  refreshToken: string,
  clientId: string,
  clientSecret?: string,
) {
  const params = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  // Public (desktop PKCE) clients refresh without a client secret.
  if (clientSecret) params.set("client_secret", clientSecret);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });

  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      throw new Error(`Invalid refresh token (Google returned ${res.status})`);
    }
    const err = await res.text();
    throw new Error(`Failed to refresh YouTube token: ${err}`);
  }

  return res.json();
}
