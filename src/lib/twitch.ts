import type { TwitchMessage } from "./types.js";
import { getBadgeDetail } from "./badges.js";
import { parseGifsTag, type TwitchGif } from "./twitchGifs.js";
import { desktopDebugLog } from "./desktopDebugLog.js";
import {
  mapTwitchPoll,
  type PollConfig,
  type TwitchPollResponse,
} from "./streamerTools/poll.js";
import {
  mapTwitchPrediction,
  type PredictionConfig,
  type TwitchPredictionResponse,
} from "./streamerTools/prediction.js";
import type {
  HypeTrainState,
  PollState,
  PredictionState,
} from "../components/chat/shared/bannerTypes.js";

const TWITCH_API_BASE = "https://api.twitch.tv/helix";
const TWITCH_AUTH_BASE = "https://id.twitch.tv/oauth2";
const BATCH_SIZE = 100;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Helix calls sit on the first-load path, so they need a deadline. Without one
 * a stalled request holds the initial loading screen until the socket dies.
 */
const TWITCH_FETCH_TIMEOUT_MS = 5000;

const fetchTwitch = async (
  input: string,
  init: RequestInit = {},
  timeoutMs = TWITCH_FETCH_TIMEOUT_MS,
): Promise<Response> => {
  const controller = new AbortController();
  // Stays armed past the response headers so a stalled body read aborts too.
  // Firing after a completed read is a no-op.
  setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Twitch API request timed out after ${timeoutMs}ms`);
    }
    throw error;
  }
};

/**
 * Create an EventSub subscription with automatic retry on 429.
 */
export async function subscribeEventSub(
  accessToken: string,
  clientId: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; body?: unknown }> {
  const url = `${TWITCH_API_BASE}/eventsub/subscriptions`;
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
    "Client-Id": clientId,
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After") || "2", 10);
      console.warn(
        `[subscribeEventSub] 429 rate limited, retrying in ${retryAfter}s (attempt ${attempt + 1})`,
      );
      await sleep(retryAfter * 1000);
      continue;
    }

    const json = await res.json().catch(() => undefined);
    return { ok: res.ok, status: res.status, body: json };
  }

  return { ok: false, status: 429 };
}

/** Resolve a broadcaster login name to a numeric ID when necessary.
 * If the input is already numeric, it is returned unchanged.
 * Logins are cached so repeated calls (per-poll hooks) don't re-fetch.
 * Returns the resolved numeric ID or the original input if resolution fails.
 */
const broadcasterIdCache = new Map<string, string>();

export const resolveBroadcasterId = async (broadcasterIdOrLogin: string) => {
  if (/^\d+$/.test(broadcasterIdOrLogin)) return broadcasterIdOrLogin;

  const cached = broadcasterIdCache.get(broadcasterIdOrLogin);
  if (cached) return cached;

  try {
    const r = await fetch(
      `/api/twitch-proxy?path=/helix/users&login=${encodeURIComponent(broadcasterIdOrLogin)}`,
    );
    if (!r.ok) return broadcasterIdOrLogin;
    const d = await r.json();
    const id = d?.data?.[0]?.id;
    if (id) {
      broadcasterIdCache.set(broadcasterIdOrLogin, id);
      return id;
    }
    return broadcasterIdOrLogin;
  } catch (e) {
    return broadcasterIdOrLogin;
  }
};

export const getTwitchAccessToken = async (
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
) => {
  try {
    const response = await fetch(`${TWITCH_AUTH_BASE}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });

    if (!response.ok) {
      throw new Error(`Twitch token exchange failed: ${response.status}`);
    }

    const data = await response.json();
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
    };
  } catch (error) {
    console.error("Twitch token exchange failed:", error);
    throw error;
  }
};

/**
 * Start the OAuth Device Code Grant flow (public client, no secret).
 * Returns the user-facing code and the URL the user must visit.
 * Twitch docs: https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#device-code-grant-flow
 */
export const startTwitchDeviceAuth = async (
  clientId: string,
  scopes: string,
): Promise<{
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}> => {
  const res = await fetch(`${TWITCH_AUTH_BASE}/device`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, scopes }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Twitch device authorization failed: ${res.status} ${text}`,
    );
  }
  const data = await res.json();
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: data.expires_in,
    interval: data.interval || 5,
  };
};

export type TwitchDevicePollResult =
  | { status: "pending" | "slow_down" | "expired" | "denied" }
  | {
      status: "success";
      accessToken: string;
      refreshToken?: string;
      expiresIn: number;
    }
  | { status: "error"; message: string };

/**
 * Poll the token endpoint while the user approves the device code.
 * Public clients exchange/refresh tokens without a client secret.
 */
export const pollTwitchDeviceToken = async (
  clientId: string,
  deviceCode: string,
  scopes: string,
): Promise<TwitchDevicePollResult> => {
  const res = await fetch(`${TWITCH_AUTH_BASE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      scopes,
      device_code: deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    }),
  });

  if (res.ok) {
    const data = await res.json();
    return {
      status: "success",
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
    };
  } else {
    // The token endpoint returns the device-flow error (authorization_pending,
    // slow_down, expired_token, access_denied, …) in the body of the 4xx
    // response, so read it deliberately.
    const body = (await res.json().catch(() => ({}))) as {
      message?: string;
      error?: string;
    };
    const code = (body.message || body.error || "").toLowerCase();
    if (code.includes("authorization_pending")) return { status: "pending" };
    if (code.includes("slow_down")) return { status: "slow_down" };
    if (code.includes("expired_token")) return { status: "expired" };
    if (code.includes("access_denied")) return { status: "denied" };
    return { status: "error", message: body.message || `HTTP ${res.status}` };
  }
};

/**
 * Send a chat message via Helix and return the message ID.
 * Requires user:write:chat scope.
 */
export const sendHelixMessage = async (
  broadcasterId: string,
  senderId: string,
  message: string,
  replyParentMessageId?: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const body: any = {
      broadcaster_id: resolvedBroadcasterId,
      sender_id: senderId,
      message,
    };
    if (replyParentMessageId) {
      body.reply_parent_message_id = replyParentMessageId;
    }

    const res = await fetch(`/api/twitch-proxy?path=/helix/chat/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to send Helix message: ${res.status} ${text}`);
    }

    const data = await res.json();
    const result = data?.data?.[0] as
      | {
          message_id?: string;
          is_sent?: boolean;
          drop_reason?: { code?: string; message?: string } | null;
        }
      | undefined;
    if (result?.is_sent === false) {
      const reason =
        result.drop_reason?.message ||
        result.drop_reason?.code ||
        "Twitch dropped the message";
      throw new Error(`Message not sent: ${reason}`);
    }
    return result?.message_id;
  } catch (error) {
    console.error("sendHelixMessage failed:", error);
    throw error;
  }
};

/**
 * Moderation helper: delete a single chat message by message ID.
 * Requires the server-side twitch token to belong to a moderator for the
 * specified broadcaster (the httpOnly cookie is used by the proxy).
 */
export const deleteTwitchMessage = async (
  broadcasterId: string,
  moderatorId: string,
  messageId: string,
) => {
  console.log("deleteTwitchMessage", messageId);
  try {
    if (messageId.startsWith("optimistic_")) {
      messageId = messageId.split("optimistic_")[1];
    }
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/chat&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}&message_id=${encodeURIComponent(messageId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const body = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to delete message: ${res.status} ${body}`);
    }

    return true;
  } catch (error) {
    console.error("deleteTwitchMessage failed:", error);
    throw error;
  }
};

/**
 * Moderation helper: ban (or timeout if duration provided) a user.
 * If `durationSeconds` is provided the action will be a temporary timeout.
 */
export const createBan = async (
  broadcasterId: string,
  moderatorId: string,
  userId: string,
  durationSeconds?: number | null,
  reason?: string | null,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const body: any = { data: { user_id: userId } };
    if (durationSeconds) body.data.duration = durationSeconds;
    if (reason) body.data.reason = reason;

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/bans&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to create ban/timeout: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("createBan failed:", error);
    throw error;
  }
};

/**
 * Moderation helper: unban (or untimeout) a user.
 */
export const removeBan = async (
  broadcasterId: string,
  moderatorId: string,
  userId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/bans&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}&user_id=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to remove ban: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("removeBan failed:", error);
    throw error;
  }
};

export interface TwitchChatSettingsUpdate {
  emote_mode?: boolean;
  follower_mode?: boolean;
  follower_mode_duration?: number;
  slow_mode?: boolean;
  slow_mode_wait_time?: number;
  subscriber_mode?: boolean;
  unique_chat_mode?: boolean;
}

/**
 * Update chat room settings such as slow mode and subscribers-only mode.
 * Requires the moderator:manage:chat_settings scope.
 */
export const updateChatSettings = async (
  broadcasterId: string,
  moderatorId: string,
  settings: TwitchChatSettingsUpdate,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/settings&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(settings),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to update chat settings: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("updateChatSettings failed:", error);
    throw error;
  }
};

/**
 * Add a user as a moderator in the broadcaster's chat room.
 * Requires the channel:manage:moderators scope.
 */
export const addChannelModerator = async (
  broadcasterId: string,
  userId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/moderators&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&user_id=${encodeURIComponent(userId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to add moderator: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("addChannelModerator failed:", error);
    throw error;
  }
};

/**
 * Remove a user as a moderator from the broadcaster's chat room.
 * Requires the channel:manage:moderators scope.
 */
export const removeChannelModerator = async (
  broadcasterId: string,
  userId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/moderators&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&user_id=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to remove moderator: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("removeChannelModerator failed:", error);
    throw error;
  }
};

/**
 * Add a user as a VIP in the broadcaster's channel.
 * Requires the channel:manage:vips scope.
 */
export const addChannelVip = async (broadcasterId: string, userId: string) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/vips&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&user_id=${encodeURIComponent(userId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to add VIP: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("addChannelVip failed:", error);
    throw error;
  }
};

/**
 * Remove a user as a VIP from the broadcaster's channel.
 * Requires the channel:manage:vips scope.
 */
export const removeChannelVip = async (
  broadcasterId: string,
  userId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/vips&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&user_id=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to remove VIP: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("removeChannelVip failed:", error);
    throw error;
  }
};

export const clearChat = async (broadcasterId: string, moderatorId: string) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/chat&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to clear chat: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("clearChat failed:", error);
    throw error;
  }
};

/**
 * Send a chat announcement via Helix API.
 * Requires moderator:manage:announcements scope.
 */
export const sendAnnouncement = async (
  broadcasterId: string,
  moderatorId: string,
  message: string,
  color?: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const body: any = { message };
    if (color) body.color = color;

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/announcements&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to send announcement: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("sendAnnouncement failed:", error);
    throw error;
  }
};

/**
 * Pin a chat message to the top of the broadcaster's chat room.
 * Requires moderator:manage:chat_messages scope.
 */
export const pinTwitchMessage = async (
  broadcasterId: string,
  moderatorId: string,
  messageId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ message_id: messageId }),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to pin message: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("pinTwitchMessage failed:", error);
    throw error;
  }
};

/**
 * Fetch the ID of the currently pinned chat message for a broadcaster.
 * Requires moderator:read:chat_messages (or moderator:manage:chat_messages).
 * Returns null when nothing is pinned.
 */
export const getPinnedTwitchMessageId = async (
  broadcasterId: string,
  moderatorId: string,
): Promise<string | null> => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to get pinned message: ${res.status} ${text}`);
    }

    const data = await res.json();
    return (data?.data?.[0]?.message_id as string | undefined) ?? null;
  } catch (error) {
    console.error("getPinnedTwitchMessageId failed:", error);
    throw error;
  }
};

/**
 * Unpin a chat message from the broadcaster's chat room.
 * Requires moderator:manage:chat_messages scope.
 */
export const unpinTwitchMessage = async (
  broadcasterId: string,
  moderatorId: string,
  messageId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}&message_id=${encodeURIComponent(messageId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to unpin message: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("unpinTwitchMessage failed:", error);
    throw error;
  }
};

/**
 * Send a shoutout via Helix API.
 * Requires moderator:manage:shoutouts scope.
 */
export const sendShoutout = async (
  fromBroadcasterId: string,
  toBroadcasterId: string,
  moderatorId: string,
) => {
  try {
    const resolvedFromId = await resolveBroadcasterId(fromBroadcasterId);
    const resolvedToId = await resolveBroadcasterId(toBroadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/chat/shoutouts&from_broadcaster_id=${encodeURIComponent(
        resolvedFromId,
      )}&to_broadcaster_id=${encodeURIComponent(resolvedToId)}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to send shoutout: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("sendShoutout failed:", error);
    throw error;
  }
};

/**
 * Warn a user in chat via Helix API.
 * Requires moderator:manage:warnings scope.
 */
export const warnChatUser = async (
  broadcasterId: string,
  moderatorId: string,
  userId: string,
  reason?: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const resolvedUserId = await resolveBroadcasterId(userId);

    const body: any = { data: { user_id: resolvedUserId } };
    if (reason) body.data.reason = reason;

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/warnings&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&moderator_id=${encodeURIComponent(moderatorId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to warn user: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("warnChatUser failed:", error);
    throw error;
  }
};

/**
 * Approve or deny a message held by AutoMod.
 * Requires moderator:manage:automod scope.
 */
export const manageHeldAutomodMessage = async (
  userId: string,
  msgId: string,
  action: "ALLOW" | "DENY",
): Promise<boolean> => {
  try {
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/moderation/automod/message`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ user_id: userId, msg_id: msgId, action }),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(
        `Failed to ${action === "ALLOW" ? "approve" : "deny"} automod message: ${res.status} ${text}`,
      );
    }

    return true;
  } catch (error) {
    console.error("manageHeldAutomodMessage failed:", error);
    throw error;
  }
};

export const startRaid = async (
  fromBroadcasterId: string,
  toBroadcasterId: string,
) => {
  try {
    const resolvedFromId = await resolveBroadcasterId(fromBroadcasterId);
    const resolvedToId = await resolveBroadcasterId(toBroadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/raids&from_broadcaster_id=${encodeURIComponent(
        resolvedFromId,
      )}&to_broadcaster_id=${encodeURIComponent(resolvedToId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to start raid: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("startRaid failed:", error);
    throw error;
  }
};

export const cancelRaid = async (broadcasterId: string) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/raids&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to cancel raid: ${res.status} ${text}`);
    }

    return true;
  } catch (error) {
    console.error("cancelRaid failed:", error);
    throw error;
  }
};

export const refreshTwitchAccessToken = async (
  refreshToken: string,
  clientId: string,
  clientSecret?: string,
) => {
  try {
    const params = new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    // Public clients (desktop device-code flow) refresh without a secret.
    if (clientSecret) params.set("client_secret", clientSecret);
    const response = await fetch(`${TWITCH_AUTH_BASE}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });

    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        throw new Error(
          `Invalid refresh token (Twitch returned ${response.status})`,
        );
      }
      throw new Error(`Failed to refresh token: ${response.status}`);
    }

    const data = await response.json();
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in,
    };
  } catch (error) {
    console.error("Twitch token refresh failed:", error);
    throw error;
  }
};

export const getTwitchUser = async (accessToken: string, clientId: string) => {
  try {
    const response = await fetch(`${TWITCH_API_BASE}/users`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Client-ID": clientId,
      },
    });

    if (!response.ok) {
      throw new Error(
        `Twitch API error: ${response.status} ${response.statusText}`,
      );
    }

    const data = await response.json();

    if (!data.data || !data.data[0]) {
      throw new Error("No user data returned from Twitch API");
    }

    const user = data.data[0];
    return {
      userId: user.id,
      displayName: user.display_name,
      login: user.login,
      profileImageUrl: user.profile_image_url,
      broadcasterType: user.broadcaster_type || "",
    };
  } catch (error) {
    console.error("Failed to get Twitch user:", error);
    throw error;
  }
};

export const getTwitchUserByLogin = async (
  accessToken: string,
  clientId: string,
  login: string,
) => {
  if (!login || !login.trim()) return null;
  if (!clientId) return null;

  try {
    const response = await fetch(
      `${TWITCH_API_BASE}/users?login=${encodeURIComponent(login.trim())}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      },
    );
    if (!response.ok) return null;
    const data = await response.json();
    const user = data?.data?.[0];
    if (!user) return null;
    return {
      userId: user.id as string,
      displayName: user.display_name as string,
      login: user.login as string,
    };
  } catch {
    return null;
  }
};

export const getTwitchUserById = async (
  accessToken: string,
  clientId: string,
  userId: string,
) => {
  if (!userId || !userId.trim()) {
    console.warn("[getTwitchUserById] called with empty userId");
    return null;
  }
  if (!clientId) {
    console.warn("[getTwitchUserById] called with empty clientId");
    return null;
  }

  try {
    const response = await fetch(
      `${TWITCH_API_BASE}/users?id=${encodeURIComponent(userId)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      },
    );

    if (!response.ok) {
      // Log the actual body for 400s to help diagnose malformed params
      const body = await response.text().catch(() => "(unreadable)");
      console.warn(
        `[getTwitchUserById] Twitch API ${response.status} for userId=${userId}:`,
        body,
      );
      return null;
    }

    const data = await response.json();

    if (!data.data || !data.data[0]) {
      return null;
    }

    const user = data.data[0];
    return {
      userId: user.id,
      displayName: user.display_name,
      login: user.login,
      profileImageUrl: user.profile_image_url,
      broadcasterType: user.broadcaster_type || "",
    };
  } catch (error) {
    console.error("Failed to get Twitch user by ID:", error);
    return null;
  }
};

/**
 * Enrich channels with profile images and live status (batched, parallelized).
 * Returns the same channels sorted online-first, then alphabetically.
 */
const enrichChannelsWithStatus = async (
  accessToken: string,
  clientId: string,
  channels: any[],
) => {
  const streamDataMap = new Map<string, any>();

  await Promise.all(
    Array.from(
      { length: Math.ceil(channels.length / BATCH_SIZE) },
      (_, idx) => {
        const batch = channels.slice(idx * BATCH_SIZE, (idx + 1) * BATCH_SIZE);

        const profilePromise = fetchTwitch(
          `${TWITCH_API_BASE}/users?${batch.map((ch: any) => `id=${ch.id}`).join("&")}`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Client-ID": clientId,
            },
          },
        )
          .then(async (res) => {
            if (!res.ok) return;
            const usersData = await res.json();
            const userProfiles = new Map(
              (usersData.data || []).map((user: any) => [
                user.id,
                user.profile_image_url,
              ]),
            );
            batch.forEach((ch: any) => {
              ch.profileImageUrl = userProfiles.get(ch.id);
            });
          })
          // Profile images are cosmetic. Never let them hide a channel list
          // that already arrived.
          .catch((error) => {
            console.warn("Failed to load channel profiles:", error);
          });

        const streamPromise = fetchTwitch(
          `${TWITCH_API_BASE}/streams?${batch.map((ch: any) => `user_id=${ch.id}`).join("&")}&first=100`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Client-ID": clientId,
            },
          },
        ).then(async (res) => {
          // Live status is not cosmetic. Reject instead of returning an empty
          // map, which would mark every channel offline and drop them from the
          // live lists.
          if (!res.ok) {
            throw new Error(`Twitch API error: ${res.status}`);
          }
          const streamsData = await res.json();
          (streamsData.data || []).forEach((s: any) => {
            streamDataMap.set(s.user_id, s);
          });
        });

        return Promise.all([profilePromise, streamPromise]);
      },
    ),
  );

  channels.forEach((ch: any) => {
    if (streamDataMap.has(ch.id)) {
      const s = streamDataMap.get(ch.id);
      ch.viewerCount = s.viewer_count;
      ch.gameName = s.game_name || "";
      ch.thumbnailUrl = s.thumbnail_url || "";
      ch.isLive = true;
    } else {
      ch.viewerCount = 0;
      ch.gameName = "";
      ch.thumbnailUrl = "";
      ch.isLive = false;
    }
  });

  return channels.sort((a, b) => {
    const aIsOnline = streamDataMap.has(a.id) ? 1 : 0;
    const bIsOnline = streamDataMap.has(b.id) ? 1 : 0;

    if (aIsOnline !== bIsOnline) {
      return bIsOnline - aIsOnline;
    }

    const nameA = (a?.displayName || a?.name || "").toLowerCase();
    const nameB = (b?.displayName || b?.name || "").toLowerCase();
    return nameA.localeCompare(nameB);
  });
};

export const getAllFollowedChannels = async (
  accessToken: string,
  clientId: string,
  userId: string,
) => {
  try {
    const followedChannels: any[] = [];
    let cursor: string | undefined = undefined;

    while (true) {
      const url = new URL(`${TWITCH_API_BASE}/channels/followed`);
      url.searchParams.set("user_id", userId);
      url.searchParams.set("first", "100");
      if (cursor) {
        url.searchParams.set("after", cursor);
      }

      const response = await fetchTwitch(url.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            `Twitch API error: 401 - Unauthorized. Token may be expired or invalid.`,
          );
        }
        throw new Error(`Twitch API error: ${response.status}`);
      }

      const data = await response.json();
      const pageChannels = (data.data || []).map((channel: any) => ({
        id: channel.broadcaster_id,
        name: channel.broadcaster_login,
        displayName:
          channel.broadcaster_name ||
          channel.display_name ||
          channel.broadcaster_login,
        title: channel.game_name || "",
        thumbnail: channel.thumbnail_url,
      }));

      followedChannels.push(...pageChannels);

      if (data.pagination?.cursor) {
        cursor = data.pagination.cursor;
      } else {
        break;
      }
    }

    return await enrichChannelsWithStatus(
      accessToken,
      clientId,
      followedChannels,
    );
  } catch (error) {
    console.error("Failed to get all followed channels:", error);
    throw error;
  }
};

/**
 * Fetch every channel where the user is a moderator (online and offline).
 * Requires the `user:read:moderated_channels` scope.
 */
export const getModeratedChannels = async (
  accessToken: string,
  clientId: string,
  userId: string,
) => {
  try {
    const moderatedChannels: any[] = [];
    let cursor: string | undefined = undefined;

    while (true) {
      const url = new URL(`${TWITCH_API_BASE}/moderation/channels`);
      url.searchParams.set("user_id", userId);
      url.searchParams.set("first", "100");
      if (cursor) {
        url.searchParams.set("after", cursor);
      }

      const response = await fetchTwitch(url.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            `Twitch API error: 401 - Unauthorized. Token may be expired or invalid.`,
          );
        }
        // Older sessions may predate the moderated-channels scope. Treat it
        // as an empty list instead of failing the whole channel fetch.
        if (response.status === 403) {
          return [];
        }
        throw new Error(`Twitch API error: ${response.status}`);
      }

      const data = await response.json();
      const pageChannels = (data.data || []).map((channel: any) => ({
        id: channel.broadcaster_id,
        name: channel.broadcaster_login,
        displayName: channel.broadcaster_name || channel.broadcaster_login,
        title: "",
      }));

      moderatedChannels.push(...pageChannels);

      if (data.pagination?.cursor) {
        cursor = data.pagination.cursor;
      } else {
        break;
      }
    }

    return await enrichChannelsWithStatus(
      accessToken,
      clientId,
      moderatedChannels,
    );
  } catch (error) {
    console.error("Failed to get moderated channels:", error);
    throw error;
  }
};

/**
 * Convenience wrapper: returns only the online followed channels.
 * Internally delegates to getAllFollowedChannels to avoid duplicate API calls.
 */
export const getFollowedChannels = async (
  accessToken: string,
  clientId: string,
  userId: string,
) => {
  const all = await getAllFollowedChannels(accessToken, clientId, userId);
  return all.filter((ch: any) => ch.viewerCount > 0);
};

/**
 * Check whether a user is following a broadcaster.
 * Returns true if `fromUserId` follows `toBroadcasterIdOrLogin`.
 */
export const isFollowingChannel = async (
  accessToken: string,
  clientId: string,
  fromUserId: string,
  toBroadcasterIdOrLogin: string,
) => {
  try {
    const toId = await resolveBroadcasterId(toBroadcasterIdOrLogin);
    const url = new URL(`${TWITCH_API_BASE}/users/follows`);
    url.searchParams.set("from_id", fromUserId);
    url.searchParams.set("to_id", toId);

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Client-ID": clientId,
      },
    });
    // Helix may return 410 (Gone) for some follow checks (deleted account / unavailable)
    // Treat 410 as "not following" instead of failing the flow.
    if (res.status === 410) {
      console.info(
        "[isFollowingChannel] Twitch API returned 410 (Gone) for follow check. Treating as not following.",
      );
      return false;
    }
    if (!res.ok) return false;
    const data = await res.json();
    return (data.total || 0) > 0;
  } catch (err) {
    console.error("isFollowingChannel failed:", err);
    return false;
  }
};

export type ChannelFollowInfo =
  | {
      status: "following";
      followedAt: Date;
      userLogin: string;
      userName: string;
    }
  | { status: "not_following" }
  | { status: "unavailable"; reason: string };

/**
 * Look up when a user started following a channel.
 * Uses the proxy so the httpOnly Twitch token is available. The Twitch
 * channels/followers endpoint requires the moderator:read:followers scope
 * and a broadcaster or moderator token for the channel.
 */
export const getChannelFollowInfo = async (
  broadcasterIdOrLogin: string,
  userId: string,
): Promise<ChannelFollowInfo> => {
  if (!broadcasterIdOrLogin || !userId) {
    return {
      status: "unavailable",
      reason: "Missing channel or user ID",
    };
  }
  const broadcasterId = await resolveBroadcasterId(broadcasterIdOrLogin);
  if (!/^\d+$/.test(broadcasterId)) {
    return {
      status: "unavailable",
      reason: "Could not resolve channel ID",
    };
  }
  try {
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/followers&broadcaster_id=${encodeURIComponent(
        broadcasterId,
      )}&user_id=${encodeURIComponent(userId)}`,
      { credentials: "same-origin" },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const reason =
        res.status === 401 || res.status === 403
          ? "Follow lookup needs broadcaster or moderator permission with the moderator:read:followers scope"
          : `Twitch API error ${res.status}${text ? `: ${text}` : ""}`;
      return { status: "unavailable", reason };
    }
    const data = await res.json();
    const entry = data?.data?.[0] as
      | {
          user_login?: string;
          user_name?: string;
          followed_at?: string;
        }
      | undefined;
    if (!entry?.followed_at) return { status: "not_following" };
    const followedAt = new Date(entry.followed_at);
    if (Number.isNaN(followedAt.getTime())) {
      return { status: "unavailable", reason: "Invalid follow timestamp" };
    }
    return {
      status: "following",
      followedAt,
      userLogin: entry.user_login ?? "",
      userName: entry.user_name ?? "",
    };
  } catch (error) {
    console.error("getChannelFollowInfo failed:", error);
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message : "Follow lookup failed",
    };
  }
};

export const getStreamStatus = async (
  accessToken: string,
  clientId: string,
  userId: string,
): Promise<{
  isLive: boolean;
  title?: string;
  gameName?: string;
  viewerCount?: number;
  startedAt?: Date;
} | null> => {
  try {
    // Support both numeric user IDs and login names (e.g. manually joined channels)
    const isNumericId = /^\d+$/.test(userId);
    const queryParam = isNumericId
      ? `user_id=${userId}`
      : `user_login=${encodeURIComponent(userId)}`;
    const response = await fetch(`${TWITCH_API_BASE}/streams?${queryParam}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Client-ID": clientId,
      },
    });

    if (!response.ok) {
      throw new Error(`Twitch API error: ${response.status}`);
    }

    const data = await response.json();
    const stream = data.data?.[0];

    if (!stream) {
      return { isLive: false };
    }

    return {
      isLive: true,
      title: stream.title,
      gameName: stream.game_name,
      viewerCount: stream.viewer_count,
      startedAt: new Date(stream.started_at),
    };
  } catch (error) {
    console.error("Failed to get stream status:", error);
    return null;
  }
};

/** Checks whether `userId` is a moderator in `broadcasterId`'s channel. */
export const checkUserModStatus = async (
  accessToken: string,
  clientId: string,
  broadcasterId: string,
  userId: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    // Broadcaster is always a 'moderator' in their own channel
    if (resolvedBroadcasterId === userId) return true;

    const response = await fetch(
      `${TWITCH_API_BASE}/moderation/channels?user_id=${userId}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      },
    );

    if (response.ok) {
      const data = await response.json();
      const channels = data.data || [];
      return channels.some(
        (ch: any) => ch.broadcaster_id === resolvedBroadcasterId,
      );
    } else if (response.status === 403) {
      // Scope missing or not a moderator.
      // We'll fall back to badge-based check in the component if this returns false.
      return false;
    }
  } catch (error) {
    console.error("Failed to check user mod status:", error);
  }
  return false;
};

export const getStreamStatuses = async (
  accessToken: string,
  clientId: string,
  userIds: string[],
): Promise<
  Record<
    string,
    {
      isLive: boolean;
      title?: string;
      gameName?: string;
      viewerCount?: number;
      startedAt?: Date;
    }
  >
> => {
  try {
    if (!userIds.length) {
      return {};
    }

    const result: Record<
      string,
      {
        isLive: boolean;
        title?: string;
        gameName?: string;
        viewerCount?: number;
        startedAt?: Date;
      }
    > = {};

    userIds.forEach((id) => {
      result[id] = { isLive: false };
    });

    // Batch into groups of BATCH_SIZE (100) to respect Twitch API limits, run in parallel
    await Promise.all(
      Array.from({ length: Math.ceil(userIds.length / BATCH_SIZE) }, (_, i) => {
        const batch = userIds.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        const params = batch.map((id) => `user_id=${id}`).join("&");
        return fetch(`${TWITCH_API_BASE}/streams?${params}&first=100`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Client-ID": clientId,
          },
        }).then(async (response) => {
          if (!response.ok) {
            throw new Error(`Twitch API error: ${response.status}`);
          }
          const data = await response.json();
          data.data?.forEach((stream: any) => {
            result[stream.user_id] = {
              isLive: true,
              title: stream.title,
              gameName: stream.game_name,
              viewerCount: stream.viewer_count,
              startedAt: new Date(stream.started_at),
            };
          });
        });
      }),
    );

    const batchCount = Math.ceil(userIds.length / BATCH_SIZE);
    console.debug(
      `Batch stream check: ${userIds.length} streamers checked in ${batchCount} request(s)`,
    );
    return result;
  } catch (error) {
    console.error("Failed to get batch stream status:", error);
    throw error;
  }
};

export const getRecentMessages = async (
  channelName: string,
): Promise<TwitchMessage[]> => {
  try {
    const response = await fetch(
      `https://recent-messages.robotty.de/api/v2/recent-messages/${channelName}`,
    );

    if (!response.ok) {
      console.warn(
        `Failed to fetch recent messages for ${channelName}:`,
        response.status,
      );
      return [];
    }

    const data = await response.json();

    const messages: TwitchMessage[] = (data.messages || [])
      .map((rawMsg: string) => {
        try {
          const tagsMatch = rawMsg.match(/^@(.+?)\s+:/);
          const userMatch = rawMsg.match(/\s:([^!]+)!/);
          const contentMatch = rawMsg.match(/PRIVMSG #[^\s]+ :(.+)$/);

          if (!userMatch || !contentMatch) {
            return null;
          }

          const loginName = userMatch[1];
          const rawContent = contentMatch[1];

          let tags: Record<string, string> = {};
          if (tagsMatch && tagsMatch[1]) {
            const tagPairs = tagsMatch[1].split(";");
            tags = Object.fromEntries(
              tagPairs.map((pair) => {
                const eqIdx = pair.indexOf("=");
                return [pair.slice(0, eqIdx), pair.slice(eqIdx + 1) || ""];
              }),
            );
          }

          // Use display-name tag when available so names render with proper casing
          const author = tags["display-name"] || loginName;

          const badges: Record<string, string> = {};
          const badgeDetails: Record<string, { url: string; title: string }> =
            {};
          if (tags["badges"]) {
            tags["badges"].split(",").forEach((badge: string) => {
              const [name, version] = badge.split("/");
              const detail = getBadgeDetail(name, version);
              if (detail) {
                badges[name] = detail.url;
                badgeDetails[name] = { url: detail.url, title: detail.title };
              }
            });
          }

          let emotes: Record<string, string[]> = {};
          if (tags["emotes"] && tags["emotes"] !== "") {
            emotes = Object.fromEntries(
              tags["emotes"].split("/").map((emote: string) => {
                const [id, positions] = emote.split(":");
                return [id, positions.split(",")];
              }),
            );
          }

          let gifs: TwitchGif[] = parseGifsTag(tags["gifs"]);

          // Parse reply-parent tags (present when this message is itself a reply)
          let replyTo:
            { id: string; author: string; content: string } | undefined =
            undefined;
          if (tags["reply-parent-msg-id"]) {
            // IRC tag values escape spaces as \s
            const parentBody = (tags["reply-parent-msg-body"] || "")
              .replace(/\\s/g, " ")
              .replace(/\\:/g, ";")
              .replace(/\\\\/g, "\\");
            replyTo = {
              id: tags["reply-parent-msg-id"],
              author:
                tags["reply-parent-display-name"] ||
                tags["reply-parent-user-login"] ||
                "",
              content: parentBody,
            };
          }

          // When a message is a reply, Twitch prepends "@login " to the content
          // in the IRC line. Strip it so the content matches what Twurple returns
          // for live messages.
          let content = rawContent;
          if (replyTo && content.startsWith("@")) {
            const spaceIdx = content.indexOf(" ");
            if (spaceIdx !== -1) {
              const emoteOffset = spaceIdx + 1;
              content = content.substring(emoteOffset);

              // Adjust emote character offsets, they point into the original
              // rawContent which still has the "@login " prefix.  After stripping
              // that prefix every position must be shifted left by emoteOffset.
              if (Object.keys(emotes).length > 0) {
                const adjusted: Record<string, string[]> = {};
                for (const [id, positions] of Object.entries(emotes)) {
                  const shiftedPositions = positions.flatMap((pos) => {
                    const [s, e] = pos.split("-").map(Number);
                    const shifted = `${s - emoteOffset}-${e - emoteOffset}`;
                    return Number(shifted.split("-")[0]) >= 0 ? [shifted] : [];
                  });
                  if (shiftedPositions.length > 0)
                    adjusted[id] = shiftedPositions;
                }
                emotes = adjusted;
              }

              // GIF ranges live in the same coordinate space as emotes, so
              // shift them left by the stripped prefix length too.
              if (gifs.length > 0) {
                const shiftedGifs: TwitchGif[] = [];
                for (const gif of gifs) {
                  const start = gif.start - emoteOffset;
                  if (start >= 0) {
                    shiftedGifs.push({
                      ...gif,
                      start,
                      end: gif.end - emoteOffset,
                    });
                  }
                }
                gifs = shiftedGifs;
              }
            }
          }

          // Use the actual Twitch message ID if available, otherwise fall back to a composite ID
          const messageId =
            tags["id"] ||
            `${tags["user-id"] || "unknown"}_${tags["tmi-sent-ts"] || Date.now()}`;

          const message: TwitchMessage = {
            id: messageId,
            platform: "twitch",
            author,
            content,
            replyTo,
            timestamp: new Date(parseInt(tags["tmi-sent-ts"]) || Date.now()),
            userId: tags["user-id"] || "",
            authorColor: tags["color"] || "#FFFFFF",
            badges,
            badgeDetails,
            emotes,
            gifs: gifs.length ? gifs : undefined,
            isBot: tags["bot"] === "1",
            mentionsUser: false,
            isPreloaded: true, // Mark as preloaded historical message
          };

          return message;
        } catch (error) {
          console.error(
            "Error parsing message:",
            rawMsg.substring(0, 100),
            error,
          );
          return null;
        }
      })
      .filter(
        (msg: TwitchMessage | null): msg is TwitchMessage => msg !== null,
      );

    const RECENT_WINDOW_MS = 12 * 60 * 60 * 1000;
    const cutoff = Date.now() - RECENT_WINDOW_MS;
    return messages.filter((msg) => msg.timestamp.getTime() > cutoff);
  } catch (error) {
    console.error("Failed to fetch recent messages:", error);
    return [];
  }
};

export const getChannelInfo = async (
  accessToken: string,
  clientId: string,
  broadcasterId: string,
): Promise<{ title: string; gameName: string; gameId: string } | null> => {
  try {
    const response = await fetch(
      `${TWITCH_API_BASE}/channels?broadcaster_id=${broadcasterId}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      },
    );
    if (!response.ok) {
      console.error("getChannelInfo failed:", response.status);
      return null;
    }
    const data = await response.json();
    const channel = data.data?.[0];
    if (!channel) return null;
    return {
      title: channel.title || "",
      gameName: channel.game_name || "",
      gameId: channel.game_id || "",
    };
  } catch (error) {
    console.error("Failed to get channel info:", error);
    return null;
  }
};

export const updateChannelInfo = async (
  accessToken: string,
  clientId: string,
  broadcasterId: string,
  updates: { title?: string; gameId?: string },
): Promise<boolean> => {
  try {
    const body: Record<string, string> = {};
    if (updates.title !== undefined) body.title = updates.title;
    if (updates.gameId !== undefined) body.game_id = updates.gameId;

    const response = await fetch(
      `${TWITCH_API_BASE}/channels?broadcaster_id=${broadcasterId}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    return response.ok;
  } catch (error) {
    console.error("Failed to update channel info:", error);
    return false;
  }
};

/**
 * Create a poll on the broadcaster's channel.
 * Requires channel:manage:polls and a broadcaster token.
 */
export const createTwitchPoll = async (
  broadcasterId: string,
  config: PollConfig,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const body: Record<string, unknown> = {
      broadcaster_id: resolvedBroadcasterId,
      title: config.title.trim(),
      choices: config.choices.map((title) => ({ title: title.trim() })),
      duration: config.duration,
      channel_points_voting_enabled: config.channelPointsVoting,
      bits_voting_enabled: config.bitsVoting,
    };
    if (config.channelPointsVoting) {
      body.channel_points_per_vote = config.channelPointsPerVote;
    }
    if (config.bitsVoting) {
      body.bits_per_vote = config.bitsPerVote;
    }

    const res = await fetch(`/api/twitch-proxy?path=/helix/polls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "Twitch did not authorize this request. Reconnect Twitch to grant poll permissions.",
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to create poll: ${res.status} ${text}`);
    }

    const data = await res.json();
    const poll = data?.data?.[0] as TwitchPollResponse | undefined;
    if (!poll) throw new Error("Failed to create poll: no poll returned");
    return mapTwitchPoll(poll);
  } catch (error) {
    console.error("createTwitchPoll failed:", error);
    throw error;
  }
};

/**
 * End the broadcaster's active poll. `TERMINATED` closes it early,
 * `ARCHIVED` closes and archives it.
 * Requires channel:manage:polls and a broadcaster token.
 */
export const endTwitchPoll = async (
  broadcasterId: string,
  pollId: string,
  status: "TERMINATED" | "ARCHIVED" = "TERMINATED",
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(`/api/twitch-proxy?path=/helix/polls`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        broadcaster_id: resolvedBroadcasterId,
        id: pollId,
        status,
      }),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "Twitch did not authorize this request. Reconnect Twitch to grant poll permissions.",
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to end poll: ${res.status} ${text}`);
    }

    const data = await res.json();
    const poll = data?.data?.[0] as TwitchPollResponse | undefined;
    return poll ? mapTwitchPoll(poll) : null;
  } catch (error) {
    console.error("endTwitchPoll failed:", error);
    throw error;
  }
};

/**
 * Fetch the broadcaster's newest poll so the banner survives a reload or a
 * join that happened after the poll began. Returns null unless that newest
 * poll is still active. Requires channel:read:polls and a broadcaster token,
 * so this is streamer-only.
 */
export const getActiveTwitchPoll = async (
  broadcasterId: string,
): Promise<PollState | null> => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/polls&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&first=1`,
      { credentials: "same-origin" },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        console.info(
          "[getActiveTwitchPoll] Twitch rejected the request: reconnect Twitch to grant the channel:read:polls scope.",
        );
        return null;
      }
      console.warn(`getActiveTwitchPoll failed: ${res.status}`);
      return null;
    }

    const data = await res.json();
    const poll = data?.data?.[0] as TwitchPollResponse | undefined;
    if (!poll || poll.status?.toUpperCase() !== "ACTIVE") return null;
    return mapTwitchPoll(poll);
  } catch (error) {
    console.error("getActiveTwitchPoll failed:", error);
    return null;
  }
};

/**
 * Create a Channel Points prediction on the broadcaster's channel.
 * Requires channel:manage:predictions, Channel Points enabled, and a
 * broadcaster token.
 */
export const createTwitchPrediction = async (
  broadcasterId: string,
  config: PredictionConfig,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(`/api/twitch-proxy?path=/helix/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        broadcaster_id: resolvedBroadcasterId,
        title: config.title.trim(),
        outcomes: config.outcomes.map((title) => ({ title: title.trim() })),
        prediction_window: config.windowSeconds,
      }),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "Twitch did not authorize this request. Reconnect Twitch to grant prediction permissions.",
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to create prediction: ${res.status} ${text}`);
    }

    const data = await res.json();
    const prediction = data?.data?.[0] as TwitchPredictionResponse | undefined;
    if (!prediction) {
      throw new Error("Failed to create prediction: no prediction returned");
    }
    return mapTwitchPrediction(prediction);
  } catch (error) {
    console.error("createTwitchPrediction failed:", error);
    throw error;
  }
};

/**
 * Update a prediction's status. `RESOLVED` requires the winning outcome id.
 * Requires channel:manage:predictions and a broadcaster token.
 */
export const updateTwitchPrediction = async (
  broadcasterId: string,
  predictionId: string,
  status: "LOCKED" | "RESOLVED" | "CANCELED",
  winningOutcomeId?: string,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const body: Record<string, unknown> = {
      broadcaster_id: resolvedBroadcasterId,
      id: predictionId,
      status,
    };
    if (status === "RESOLVED") {
      if (!winningOutcomeId) {
        throw new Error(
          "A winning outcome is required to resolve a prediction.",
        );
      }
      body.winning_outcome_id = winningOutcomeId;
    }

    const res = await fetch(`/api/twitch-proxy?path=/helix/predictions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "Twitch did not authorize this request. Reconnect Twitch to grant prediction permissions.",
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new Error(`Failed to update prediction: ${res.status} ${text}`);
    }

    const data = await res.json();
    const prediction = data?.data?.[0] as TwitchPredictionResponse | undefined;
    return prediction ? mapTwitchPrediction(prediction) : null;
  } catch (error) {
    console.error("updateTwitchPrediction failed:", error);
    throw error;
  }
};

/** Prediction states that still need a banner after a reload. */
const RESUME_PREDICTION_STATUSES = new Set(["ACTIVE", "LOCKED"]);

/**
 * Fetch the broadcaster's newest prediction so the banner survives a reload
 * or a join that happened after the prediction began. Returns null unless
 * that newest prediction is active or locked. Requires channel:read:predictions
 * and a broadcaster token, so this is streamer-only.
 */
export const getActiveTwitchPrediction = async (
  broadcasterId: string,
): Promise<PredictionState | null> => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/predictions&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}&first=1`,
      { credentials: "same-origin" },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        console.info(
          "[getActiveTwitchPrediction] Twitch rejected the request: reconnect Twitch to grant the channel:read:predictions scope.",
        );
        return null;
      }
      console.warn(`getActiveTwitchPrediction failed: ${res.status}`);
      return null;
    }

    const data = await res.json();
    const prediction = data?.data?.[0] as TwitchPredictionResponse | undefined;
    if (
      !prediction ||
      !RESUME_PREDICTION_STATUSES.has(prediction.status?.toUpperCase() ?? "")
    ) {
      return null;
    }
    return mapTwitchPrediction(prediction);
  } catch (error) {
    console.error("getActiveTwitchPrediction failed:", error);
    return null;
  }
};

interface TwitchHypeTrainStatusResponse {
  current?: {
    level?: number;
    total?: number;
    progress?: number;
    goal?: number;
    top_contributions?: Array<{
      user_name?: string;
      user_login?: string;
      total?: number;
    }>;
    expires_at?: string;
  } | null;
}

/**
 * Fetch the broadcaster's current Hype Train so the banner survives a reload
 * or a join that happened after the train began. Returns null when no train is
 * active or the response is unusable. Requires channel:read:hype_train and a
 * broadcaster token, so this is streamer-only.
 */
export const getActiveTwitchHypeTrain = async (
  broadcasterId: string,
): Promise<HypeTrainState | null> => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/hypetrain/status&broadcaster_id=${encodeURIComponent(
        resolvedBroadcasterId,
      )}`,
      { credentials: "same-origin" },
    );
    desktopDebugLog("hype-train", "status request", {
      broadcasterId: resolvedBroadcasterId,
      httpStatus: res.status,
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        console.info(
          "[getActiveTwitchHypeTrain] Twitch rejected the request: reconnect Twitch to grant the channel:read:hype_train scope.",
        );
        return null;
      }
      console.warn(`getActiveTwitchHypeTrain failed: ${res.status}`);
      return null;
    }

    const data = await res.json();
    const current = (
      data?.data?.[0] as TwitchHypeTrainStatusResponse | undefined
    )?.current;
    if (!current) {
      desktopDebugLog("hype-train", "status: no active train", {
        broadcasterId: resolvedBroadcasterId,
      });
      return null;
    }
    const endsAt = new Date(current.expires_at ?? "");
    if (Number.isNaN(endsAt.getTime())) {
      desktopDebugLog("hype-train", "status: unusable expires_at", {
        expiresAt: String(current.expires_at ?? ""),
      });
      return null;
    }

    desktopDebugLog("hype-train", "status: active train", {
      level: current.level ?? 0,
      progress: current.progress ?? 0,
      goal: current.goal ?? 0,
      total: current.total ?? 0,
      expiresAt: endsAt.toISOString(),
    });

    return {
      level: current.level ?? 0,
      progress: current.progress ?? 0,
      goal: current.goal ?? 0,
      totalPoints: current.total ?? 0,
      topContributors: (current.top_contributions ?? []).map((c) => ({
        displayName: c.user_name || c.user_login || "Unknown",
        points: c.total ?? 0,
      })),
      endsAt,
    };
  } catch (error) {
    console.error("getActiveTwitchHypeTrain failed:", error);
    desktopDebugLog("hype-train", "status lookup threw", {
      error: String(error),
    });
    return null;
  }
};

/** Error from a Twitch Helix request, carrying the HTTP status. */
export class TwitchApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TwitchApiError";
    this.status = status;
  }
}

/** Ad schedule info from GET /helix/channels/ads (broadcaster token required). */
export interface TwitchAdSchedule {
  /** Snoozes available in the current cycle; refreshes when the next ad runs. */
  snoozeCount: number;
  /** When the snooze allowance refreshes (ISO string). */
  snoozeRefreshAt: string | null;
  /** When the next automatic mid-roll is scheduled (ISO string). */
  nextAdAt: string | null;
  /** When the last ad break ran (ISO string). */
  lastAdAt: string | null;
  /** Seconds of pre-roll-free time remaining, if one is active. */
  prerollFreeTimeSeconds: number;
}

interface TwitchAdScheduleResponse {
  data: Array<{
    snooze_count: number;
    snooze_refresh_at?: number | null;
    next_ad_at?: number | null;
    last_ad_at?: number | null;
    preroll_free_time?: number;
  }>;
}

/**
 * Twitch returns ad timestamps as Unix seconds, with 0 meaning unavailable.
 */
function normalizeAdTimestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  const date = new Date(value * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Map a schedule response. The snooze endpoint returns only the snooze
 * and next-ad fields, so `previous` carries over fields it omits.
 */
function mapAdSchedule(
  data: TwitchAdScheduleResponse["data"][number],
  previous?: TwitchAdSchedule,
): TwitchAdSchedule {
  return {
    snoozeCount: data.snooze_count ?? 0,
    snoozeRefreshAt:
      data.snooze_refresh_at === undefined
        ? (previous?.snoozeRefreshAt ?? null)
        : normalizeAdTimestamp(data.snooze_refresh_at),
    nextAdAt:
      data.next_ad_at === undefined
        ? (previous?.nextAdAt ?? null)
        : normalizeAdTimestamp(data.next_ad_at),
    lastAdAt:
      data.last_ad_at === undefined
        ? (previous?.lastAdAt ?? null)
        : normalizeAdTimestamp(data.last_ad_at),
    prerollFreeTimeSeconds:
      data.preroll_free_time ?? previous?.prerollFreeTimeSeconds ?? 0,
  };
}

/**
 * Get the broadcaster's ad schedule: next ad time, snoozes left, and
 * pre-roll-free status. Requires channel:read:ads and a broadcaster token.
 */
export const getTwitchAdSchedule = async (broadcasterId: string) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/ads&broadcaster_id=${encodeURIComponent(resolvedBroadcasterId)}`,
      { credentials: "same-origin" },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new TwitchApiError(
          "Twitch did not authorize this request. Reconnect Twitch to grant ad permissions.",
          res.status,
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new TwitchApiError(
        `Failed to get ad schedule: ${res.status} ${text}`,
        res.status,
      );
    }

    const data = (await res.json()) as TwitchAdScheduleResponse;
    const schedule = data?.data?.[0];
    if (!schedule)
      throw new Error("Failed to get ad schedule: no schedule returned");
    return mapAdSchedule(schedule);
  } catch (error) {
    // 429s are expected while polling and are handled by the caller.
    if (!(error instanceof TwitchApiError && error.status === 429)) {
      console.error("getTwitchAdSchedule failed:", error);
    }
    throw error;
  }
};

/**
 * Snooze the broadcaster's next scheduled mid-roll by 5 minutes.
 * The response omits last-ad and pre-roll fields, so pass the current
 * `previous` schedule to keep them populated in the result.
 * Requires channel:manage:ads and a broadcaster token.
 */
export const snoozeTwitchNextAd = async (
  broadcasterId: string,
  previous?: TwitchAdSchedule,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);
    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/ads/schedule/snooze&broadcaster_id=${encodeURIComponent(resolvedBroadcasterId)}`,
      { method: "POST", credentials: "same-origin" },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new TwitchApiError(
          "Twitch did not authorize this request. Reconnect Twitch to grant ad permissions.",
          res.status,
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new TwitchApiError(
        `Failed to snooze ad: ${res.status} ${text}`,
        res.status,
      );
    }

    const data = (await res.json()) as TwitchAdScheduleResponse;
    const schedule = data?.data?.[0];
    if (!schedule) throw new Error("Failed to snooze ad: no schedule returned");
    return mapAdSchedule(schedule, previous);
  } catch (error) {
    console.error("snoozeTwitchNextAd failed:", error);
    throw error;
  }
};

/** Ad break lengths Twitch's Start Commercial endpoint accepts. */
export type CommercialLength = 30 | 60 | 90 | 120 | 150 | 180;

/**
 * Start a commercial (30-180 seconds) on the broadcaster's channel.
 * Requires channel:edit:commercial and a broadcaster token.
 */
export const startTwitchCommercial = async (
  broadcasterId: string,
  length: CommercialLength,
) => {
  try {
    const resolvedBroadcasterId = await resolveBroadcasterId(broadcasterId);

    const res = await fetch(
      `/api/twitch-proxy?path=/helix/channels/commercial`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          broadcaster_id: resolvedBroadcasterId,
          length,
        }),
      },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new TwitchApiError(
          "Twitch did not authorize this request. Reconnect Twitch to grant commercial permissions.",
          res.status,
        );
      }
      const text = await res.text().catch(() => "(unreadable)");
      throw new TwitchApiError(
        `Failed to start commercial: ${res.status} ${text}`,
        res.status,
      );
    }

    const data = (await res.json()) as {
      data: Array<{ length: number; message: string; retry_after: number }>;
    };
    const commercial = data?.data?.[0];
    if (!commercial)
      throw new Error("Failed to start commercial: no response returned");
    if (commercial.length <= 0) {
      throw new Error(
        commercial.message || "Failed to start commercial: Twitch refused",
      );
    }
    return commercial;
  } catch (error) {
    console.error("startTwitchCommercial failed:", error);
    throw error;
  }
};

export const searchCategories = async (
  accessToken: string,
  clientId: string,
  query: string,
): Promise<Array<{ id: string; name: string }>> => {
  if (!query.trim()) return [];
  try {
    const response = await fetch(
      `${TWITCH_API_BASE}/search/categories?query=${encodeURIComponent(query)}&first=10`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-ID": clientId,
        },
      },
    );
    if (!response.ok) {
      const text = await response.text().catch(() => "(unreadable)");
      throw new Error(
        `Failed to search categories: ${response.status} ${text}`,
      );
    }
    const data = await response.json();
    return (data.data || []).map((c: any) => ({
      id: c.id,
      name: c.name,
    }));
  } catch (error) {
    console.error("Failed to search categories:", error);
    throw error;
  }
};
