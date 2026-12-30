/**
 * Server-side Kick helpers: public web API lookups (channel, emotes, chat
 * history), realtime connection negotiation, OAuth token exchange, and the
 * official Public API fetch wrapper.
 */
import {
  normalizeKickChannelResponse,
  normalizeKickEmotesResponse,
  normalizeKickMessage,
  type KickChannelInfo,
  type KickEmoteSet,
} from "./kick";
import type { KickMessage } from "./kickTypes";

const KICK_WEB_ORIGIN = "https://kick.com";
const KICK_WEB_API_ORIGIN = "https://web.kick.com";
const KICK_API_ORIGIN = "https://api.kick.com";
const KICK_OAUTH_ORIGIN = "https://id.kick.com";

const KICK_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export class KickApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "KickApiError";
    this.status = status;
  }
}

export async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new KickApiError(
        `Kick request timed out after ${timeoutMs}ms`,
        504,
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.clone().json();
    return (
      body?.message ||
      body?.error ||
      body?.data?.message ||
      body?.data?.error ||
      `Kick API error: ${res.status}`
    );
  } catch {
    const text = await res.text().catch(() => "");
    return text || `Kick API error: ${res.status}`;
  }
}

export async function fetchKickChannel(slug: string): Promise<KickChannelInfo> {
  const res = await fetchJsonWithTimeout(
    `${KICK_WEB_ORIGIN}/api/v2/channels/${encodeURIComponent(slug)}`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": KICK_USER_AGENT,
      },
    },
  );
  if (!res.ok) {
    const status =
      res.status === 404 ? 404 : res.status >= 500 ? 502 : res.status;
    throw new KickApiError(
      res.status === 404
        ? "Kick channel not found"
        : await readErrorMessage(res),
      status,
    );
  }
  const data = await res.json();
  const channel = normalizeKickChannelResponse(data, slug);
  if (!channel) {
    throw new KickApiError("Unexpected Kick channel response", 502);
  }
  return channel;
}

export async function fetchKickEmoteSets(
  slug: string,
): Promise<{ sets: KickEmoteSet[]; emoteMap: Record<string, string> }> {
  const res = await fetchJsonWithTimeout(
    `${KICK_WEB_ORIGIN}/emotes/${encodeURIComponent(slug)}`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": KICK_USER_AGENT,
      },
    },
  );
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  const data = await res.json();
  return normalizeKickEmotesResponse(data);
}

export async function fetchKickHistory(
  channelId: number,
  limit = 50,
): Promise<KickMessage[]> {
  const res = await fetchJsonWithTimeout(
    `${KICK_WEB_ORIGIN}/api/v2/channels/${encodeURIComponent(String(channelId))}/messages`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": KICK_USER_AGENT,
      },
    },
  );
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  const data = await res.json();
  const rawMessages = Array.isArray(data?.data?.messages)
    ? (data.data.messages as unknown[])
    : [];
  const normalized = rawMessages
    .map((raw) => normalizeKickMessage(raw))
    .filter((m): m is KickMessage => Boolean(m));
  normalized.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  return normalized.slice(-limit);
}

export interface KickRealtimeConnection {
  provider: "pusher";
  appKey: string;
  cluster: string;
}

export async function fetchKickChatConnection(
  chatroomId: number,
): Promise<KickRealtimeConnection> {
  const res = await fetchJsonWithTimeout(
    `${KICK_WEB_API_ORIGIN}/api/v1/realtime/channels/${encodeURIComponent(String(chatroomId))}/chat/connection`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": KICK_USER_AGENT,
      },
      body: JSON.stringify({
        client: { id: crypto.randomUUID(), type: "web" },
        capabilities: { accepted_providers: [{ provider: "pusher" }] },
      }),
    },
  );
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  const data = await res.json();
  const connection = Array.isArray(data?.data?.connections)
    ? data.data.connections[0]
    : null;
  const credentials = connection?.credentials;
  if (
    connection?.provider !== "pusher" ||
    typeof credentials?.app_key !== "string" ||
    typeof credentials?.cluster !== "string"
  ) {
    throw new KickApiError("Kick realtime connection unavailable", 502);
  }
  return {
    provider: "pusher",
    appKey: credentials.app_key,
    cluster: credentials.cluster,
  };
}

export interface KickTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  refreshExpiresIn?: number;
  scope?: string;
}

function parseTokenResponse(data: unknown): KickTokenResponse {
  const record =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  if (!record || typeof record.access_token !== "string") {
    throw new KickApiError("Kick token response missing access_token", 502);
  }
  return {
    accessToken: record.access_token,
    refreshToken:
      typeof record.refresh_token === "string"
        ? record.refresh_token
        : undefined,
    expiresIn:
      typeof record.expires_in === "number" && record.expires_in > 0
        ? record.expires_in
        : 7200,
    refreshExpiresIn:
      typeof record.refresh_expires_in === "number"
        ? record.refresh_expires_in
        : undefined,
    scope: typeof record.scope === "string" ? record.scope : undefined,
  };
}

export async function getKickAccessToken(
  code: string,
  options: {
    clientId: string;
    clientSecret?: string;
    redirectUri: string;
    codeVerifier?: string;
  },
): Promise<KickTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: options.clientId,
    code,
    redirect_uri: options.redirectUri,
  });
  if (options.clientSecret) body.set("client_secret", options.clientSecret);
  if (options.codeVerifier) body.set("code_verifier", options.codeVerifier);

  const res = await fetchJsonWithTimeout(`${KICK_OAUTH_ORIGIN}/oauth/token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  return parseTokenResponse(await res.json());
}

export async function refreshKickToken(
  refreshToken: string,
  clientId: string,
  clientSecret?: string,
  redirectUri?: string,
): Promise<KickTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
  });
  if (clientSecret) body.set("client_secret", clientSecret);
  if (redirectUri) body.set("redirect_uri", redirectUri);

  const res = await fetchJsonWithTimeout(`${KICK_OAUTH_ORIGIN}/oauth/token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  return parseTokenResponse(await res.json());
}

export interface KickUserProfile {
  userId: string;
  name: string;
  profilePicture?: string;
  email?: string;
}

export async function getKickUser(
  accessToken: string,
): Promise<KickUserProfile> {
  const res = await fetchJsonWithTimeout(`${KICK_API_ORIGIN}/public/v1/users`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new KickApiError(await readErrorMessage(res), res.status);
  }
  const data = await res.json();
  const user = Array.isArray(data?.data) ? data.data[0] : null;
  if (!user || user.user_id == null) {
    throw new KickApiError("Kick user profile unavailable", 502);
  }
  return {
    userId: String(user.user_id),
    name: String(user.name ?? ""),
    profilePicture:
      typeof user.profile_picture === "string"
        ? user.profile_picture
        : undefined,
    email: typeof user.email === "string" ? user.email : undefined,
  };
}

/** Authenticated request against the official Kick Public API. */
export async function kickApiFetch(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetchJsonWithTimeout(`${KICK_API_ORIGIN}${path}`, {
    ...init,
    headers,
  });
}

export async function readKickApiError(
  res: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = await res.clone().json();
    const message =
      body?.message || body?.error || body?.data?.message || body?.data?.error;
    return typeof message === "string" && message ? message : fallback;
  } catch {
    return fallback;
  }
}

export function getKickEnv() {
  return {
    clientId: import.meta.env.PUBLIC_KICK_CLIENT_ID as string | undefined,
    clientSecret: import.meta.env.KICK_CLIENT_SECRET as string | undefined,
    redirectUri: import.meta.env.PUBLIC_KICK_REDIRECT_URI as string | undefined,
  };
}
