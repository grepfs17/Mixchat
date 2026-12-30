/**
 * Browser-side Kick API helpers. All calls go through same-origin routes so
 * tokens stay in httpOnly cookies and the unofficial Kick endpoints can be
 * fetched without CORS issues.
 */
import type { KickChannelInfo } from "./kick";
import type { KickMessage } from "./kickTypes";

const CHANNEL_CACHE_TTL_MS = 60_000;
const channelCache = new Map<
  string,
  { expiresAt: number; value: KickChannelInfo }
>();
const channelInFlight = new Map<string, Promise<KickChannelInfo>>();

export class KickClientError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "KickClientError";
    this.status = status;
  }
}

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.clone().json();
    return typeof body?.error === "string" && body.error
      ? body.error
      : fallback;
  } catch {
    return fallback;
  }
}

export function clearKickChannelCache(slug?: string): void {
  if (slug) {
    channelCache.delete(slug.toLowerCase());
    return;
  }
  channelCache.clear();
}

export function getCachedKickChannel(slug: string): KickChannelInfo | null {
  const entry = channelCache.get(slug.toLowerCase());
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry.value;
}

export async function getKickChannelInfo(
  slug: string,
): Promise<KickChannelInfo> {
  const key = slug.toLowerCase();
  const cached = channelCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const inflight = channelInFlight.get(key);
  if (inflight) return inflight;

  const request = (async () => {
    const res = await fetch(
      `/api/kick-channel?slug=${encodeURIComponent(slug)}`,
    );
    if (!res.ok) {
      throw new KickClientError(
        await readError(res, `Kick channel lookup failed (${res.status})`),
        res.status,
      );
    }
    const data = (await res.json()) as KickChannelInfo;
    channelCache.set(key, {
      expiresAt: Date.now() + CHANNEL_CACHE_TTL_MS,
      value: data,
    });
    return data;
  })().finally(() => {
    channelInFlight.delete(key);
  });
  channelInFlight.set(key, request);
  return request;
}

export async function getKickChannelEmotes(
  slug: string,
): Promise<Record<string, string>> {
  const res = await fetch(`/api/kick-emotes?slug=${encodeURIComponent(slug)}`);
  if (!res.ok) {
    throw new KickClientError(
      await readError(res, `Kick emotes lookup failed (${res.status})`),
      res.status,
    );
  }
  const data = (await res.json()) as { emoteMap?: Record<string, string> };
  return data.emoteMap && typeof data.emoteMap === "object"
    ? data.emoteMap
    : {};
}

export async function getKickChatConnection(chatroomId: number): Promise<{
  provider: "pusher";
  appKey: string;
  cluster: string;
}> {
  const res = await fetch(
    `/api/kick-chat-connection?chatroomId=${encodeURIComponent(String(chatroomId))}`,
  );
  if (!res.ok) {
    throw new KickClientError(
      await readError(res, `Kick chat connection failed (${res.status})`),
      res.status,
    );
  }
  return (await res.json()) as {
    provider: "pusher";
    appKey: string;
    cluster: string;
  };
}

export async function getKickHistory(
  channelId: number,
): Promise<KickMessage[]> {
  const res = await fetch(
    `/api/kick-history?channelId=${encodeURIComponent(String(channelId))}`,
  );
  if (!res.ok) {
    throw new KickClientError(
      await readError(res, `Kick chat history failed (${res.status})`),
      res.status,
    );
  }
  const data = (await res.json()) as {
    messages?: Array<Record<string, unknown>>;
  };
  const messages = Array.isArray(data.messages) ? data.messages : [];
  return messages.map((raw) => ({
    ...(raw as unknown as KickMessage),
    platform: "kick",
    timestamp:
      raw.timestamp instanceof Date
        ? raw.timestamp
        : new Date(String(raw.timestamp ?? Date.now())),
    messageType: (raw.messageType as KickMessage["messageType"]) ?? "chat",
  }));
}

export async function sendKickChatMessage(input: {
  broadcasterUserId: number;
  content: string;
  replyToMessageId?: string;
}): Promise<{ messageId?: string }> {
  const res = await fetch("/api/kick-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new KickClientError(
      await readError(res, `Failed to send Kick message (${res.status})`),
      res.status,
    );
  }
  const data = (await res.json()) as { messageId?: string };
  return { messageId: data.messageId };
}

export type KickModerationAction =
  | { action: "delete"; messageId: string }
  | {
      action: "ban";
      broadcasterUserId: number;
      userId: string;
      reason?: string;
    }
  | {
      action: "timeout";
      broadcasterUserId: number;
      userId: string;
      durationMinutes: number;
      reason?: string;
    }
  | {
      action: "unban";
      broadcasterUserId: number;
      userId: string;
    };

export async function runKickModerationAction(
  action: KickModerationAction,
): Promise<void> {
  const res = await fetch("/api/kick-moderation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
  if (!res.ok) {
    throw new KickClientError(
      await readError(res, `Kick moderation failed (${res.status})`),
      res.status,
    );
  }
}

export async function deleteKickMessage(messageId: string): Promise<void> {
  await runKickModerationAction({ action: "delete", messageId });
}

export async function banKickUser(
  broadcasterUserId: number,
  userId: string,
  reason?: string,
): Promise<void> {
  await runKickModerationAction({
    action: "ban",
    broadcasterUserId,
    userId,
    reason,
  });
}

export async function timeoutKickUser(
  broadcasterUserId: number,
  userId: string,
  durationMinutes: number,
  reason?: string,
): Promise<void> {
  await runKickModerationAction({
    action: "timeout",
    broadcasterUserId,
    userId,
    durationMinutes,
    reason,
  });
}

export async function unbanKickUser(
  broadcasterUserId: number,
  userId: string,
): Promise<void> {
  await runKickModerationAction({
    action: "unban",
    broadcasterUserId,
    userId,
  });
}
