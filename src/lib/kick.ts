/**
 * Kick shared types, channel/emote/history normalizers, and Pusher chat
 * event parsing. Safe to import from both client and server code.
 */
import type { KickMessage } from "./kickTypes";

export const KICK_SCOPES =
  "user:read channel:read chat:write moderation:ban moderation:chat_message:manage";

export const KICK_EMOTE_TOKEN_RE = /\[emote:(\d+):([^\]]+)\]/g;

export interface KickChannelInfo {
  id: number;
  userId: number;
  slug: string;
  username: string;
  avatarUrl?: string;
  chatroomId: number;
  isLive: boolean;
  streamTitle?: string;
  categoryName?: string;
  viewerCount?: number;
  followersCount?: number;
  thumbnailUrl?: string;
  playbackUrl?: string;
}

export interface KickEmote {
  id: number;
  name: string;
  subscribersOnly: boolean;
}

export interface KickEmoteSet {
  id: string;
  name: string;
  emotes: KickEmote[];
}

export interface KickModerationEvent {
  type: "ban";
  id?: string;
  user: { id: string; username: string; slug?: string };
  permanent: boolean;
  durationMinutes?: number;
  moderatorName?: string;
  expiresAt?: string;
}

export interface KickDeleteEvent {
  type: "delete";
  messageId: string;
}

export type KickChatEvent =
  | { type: "message"; message: KickMessage }
  | KickDeleteEvent
  | KickModerationEvent;

export interface KickHistoryResponse {
  messages: KickMessage[];
}

export const KICK_EMOTE_CDN = "https://files.kick.com/emotes";

export function kickEmoteUrl(id: string | number): string {
  return `${KICK_EMOTE_CDN}/${id}/fullsize`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function badgeTitle(name: string, type?: string): string {
  const raw = (name || type || "badge").replace(/[_-]+/g, " ").trim();
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function isOwnerBadge(name: string, type?: string): boolean {
  const value = `${name} ${type ?? ""}`.toLowerCase();
  return (
    value.includes("broadcaster") ||
    value.includes("streamer") ||
    value.includes("owner")
  );
}

function isModeratorBadge(name: string, type?: string): boolean {
  const value = `${name} ${type ?? ""}`.toLowerCase();
  return value.includes("moderator") || value.includes("lead_mod");
}

function parseKickSender(sender: unknown): {
  author: string;
  authorId?: string;
  authorSlug?: string;
  authorColor?: string;
  badges?: Record<string, string>;
  badgeDetails?: Record<string, { url: string; title: string }>;
  authorIsModerator: boolean;
  authorIsOwner: boolean;
} {
  const s = asRecord(sender) ?? {};
  const identity = asRecord(s.identity) ?? {};
  const badgesV2 = Array.isArray(identity.badges_v2)
    ? (identity.badges_v2 as Array<Record<string, unknown>>)
    : [];
  const legacyBadges = Array.isArray(identity.badges)
    ? (identity.badges as Array<Record<string, unknown>>)
    : [];

  const badgeDetails: Record<string, { url: string; title: string }> = {};
  const badges: Record<string, string> = {};
  let authorIsModerator = false;
  let authorIsOwner = false;

  const sorted = [...badgesV2]
    .filter((b) => b && b.selected !== false)
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));

  for (const badge of sorted) {
    const name = String(badge.name ?? badge.badge_type ?? "badge");
    const type = typeof badge.badge_type === "string" ? badge.badge_type : "";
    const image = typeof badge.image_url === "string" ? badge.image_url : "";
    if (isOwnerBadge(name, type)) authorIsOwner = true;
    if (isModeratorBadge(name, type)) authorIsModerator = true;
    if (!image) continue;
    const key = `${name}`;
    badges[key] = image;
    badgeDetails[key] = { url: image, title: badgeTitle(name, type) };
  }

  for (const badge of legacyBadges) {
    if (!badge || typeof badge !== "object") continue;
    const type = String(badge.type ?? "");
    const text = String(badge.text ?? type);
    if (isOwnerBadge(text, type)) authorIsOwner = true;
    if (isModeratorBadge(text, type)) authorIsModerator = true;
  }

  return {
    author: String(s.username ?? s.slug ?? "Unknown"),
    authorId: s.id != null ? String(s.id) : undefined,
    authorSlug: typeof s.slug === "string" ? s.slug : undefined,
    authorColor:
      typeof identity.color === "string" && identity.color
        ? identity.color
        : undefined,
    badges: Object.keys(badges).length > 0 ? badges : undefined,
    badgeDetails:
      Object.keys(badgeDetails).length > 0 ? badgeDetails : undefined,
    authorIsModerator,
    authorIsOwner,
  };
}

function parseReplyMetadata(metadata: unknown): KickMessage["replyTo"] {
  const meta = asRecord(metadata);
  if (!meta) return undefined;
  const original = asRecord(meta.original_message);
  if (!original) return undefined;
  const originalSender = asRecord(meta.original_sender);
  const id = original.id != null ? String(original.id) : "";
  if (!id) return undefined;
  return {
    id,
    author: String(
      originalSender?.username ?? originalSender?.slug ?? "Unknown",
    ),
    content: String(original.content ?? ""),
  };
}

/** Normalize a Kick chat message object from Pusher or REST history. */
export function normalizeKickMessage(raw: unknown): KickMessage | null {
  const data = asRecord(raw);
  if (!data) return null;
  const id = data.id != null ? String(data.id) : "";
  if (!id) return null;

  const sender = parseKickSender(data.sender);
  const created = data.created_at ? new Date(String(data.created_at)) : null;
  const timestamp =
    created && Number.isFinite(created.getTime()) ? created : new Date();
  const replyTo = parseReplyMetadata(data.metadata);

  return {
    id,
    platform: "kick",
    author: sender.author,
    userId: sender.authorId,
    authorId: sender.authorId,
    authorSlug: sender.authorSlug,
    authorColor: sender.authorColor,
    content: String(data.content ?? ""),
    timestamp,
    badges: sender.badges,
    badgeDetails: sender.badgeDetails,
    authorIsModerator: sender.authorIsModerator,
    authorIsOwner: sender.authorIsOwner,
    replyTo,
    messageType: "chat",
  };
}

export function parseKickDeleteEvent(raw: unknown): KickDeleteEvent | null {
  const data = asRecord(raw);
  if (!data) return null;
  const nested = asRecord(data.message);
  const messageId =
    nested?.id ?? data.message_id ?? data.messageId ?? data.id ?? null;
  if (messageId == null || messageId === "") return null;
  return { type: "delete", messageId: String(messageId) };
}

export function parseKickBanEvent(raw: unknown): KickModerationEvent | null {
  const data = asRecord(raw);
  if (!data) return null;
  const user = asRecord(data.user);
  if (!user || user.id == null) return null;
  const bannedBy = asRecord(data.banned_by);
  const moderatorName =
    bannedBy?.username &&
    String(bannedBy.username).toLowerCase() !== "moderator"
      ? String(bannedBy.username)
      : undefined;
  const duration =
    typeof data.duration === "number" && Number.isFinite(data.duration)
      ? data.duration
      : undefined;
  return {
    type: "ban",
    id: data.id != null ? String(data.id) : undefined,
    user: {
      id: String(user.id),
      username: String(user.username ?? user.slug ?? "Unknown"),
      slug: typeof user.slug === "string" ? user.slug : undefined,
    },
    permanent: data.permanent === true || duration === undefined,
    durationMinutes: duration,
    moderatorName,
    expiresAt:
      typeof data.expires_at === "string" ? data.expires_at : undefined,
  };
}

/**
 * Parse one Pusher event from a Kick chatroom channel. Returns null for
 * events the chat UI does not handle.
 */
export function parseKickChatEvent(
  eventName: string,
  rawData: unknown,
): KickChatEvent | null {
  let data = rawData;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (eventName.includes("ChatMessageEvent")) {
    const message = normalizeKickMessage(data);
    return message ? { type: "message", message } : null;
  }
  if (eventName.includes("MessageDeletedEvent")) {
    return parseKickDeleteEvent(data);
  }
  if (eventName.includes("UserBannedEvent")) {
    return parseKickBanEvent(data);
  }
  return null;
}

/** Normalize the Kick v2 channel response used by API routes and clients. */
export function normalizeKickChannelResponse(
  raw: unknown,
  fallbackSlug = "",
): KickChannelInfo | null {
  const data = asRecord(raw);
  if (!data) return null;
  const id = Number(data.id);
  const userId = Number(data.user_id);
  if (!Number.isFinite(id) || !Number.isFinite(userId)) return null;
  const user = asRecord(data.user) ?? {};
  const chatroom = asRecord(data.chatroom) ?? {};
  const livestream = asRecord(data.livestream);
  const categories = Array.isArray(livestream?.categories)
    ? (livestream?.categories as unknown[])
    : [];
  const firstCategory = asRecord(categories[0]);
  const thumbnailRaw = livestream?.thumbnail;
  const thumbnail = asRecord(thumbnailRaw);
  const chatroomId = Number(chatroom.id ?? id);

  return {
    id,
    userId,
    slug: String(data.slug ?? fallbackSlug),
    username: String(user.username ?? data.slug ?? fallbackSlug),
    avatarUrl:
      typeof user.profile_pic === "string" ? user.profile_pic : undefined,
    chatroomId: Number.isFinite(chatroomId) ? chatroomId : id,
    isLive: Boolean(livestream?.is_live),
    streamTitle:
      typeof livestream?.session_title === "string"
        ? livestream.session_title
        : undefined,
    categoryName:
      typeof firstCategory?.name === "string"
        ? firstCategory.name
        : typeof livestream?.category === "string"
          ? livestream.category
          : undefined,
    viewerCount:
      typeof livestream?.viewer_count === "number"
        ? livestream.viewer_count
        : undefined,
    followersCount:
      typeof data.followers_count === "number"
        ? data.followers_count
        : undefined,
    thumbnailUrl:
      typeof thumbnailRaw === "string"
        ? thumbnailRaw
        : typeof thumbnail?.url === "string"
          ? thumbnail.url
          : typeof thumbnail?.src === "string"
            ? thumbnail.src
            : undefined,
    playbackUrl:
      typeof data.playback_url === "string" ? data.playback_url : undefined,
  };
}

/** Normalize the Kick `/emotes/{slug}` array into a flat emote map. */
export function normalizeKickEmotesResponse(raw: unknown): {
  sets: KickEmoteSet[];
  emoteMap: Record<string, string>;
} {
  const sets: KickEmoteSet[] = [];
  const emoteMap: Record<string, string> = {};
  const list = Array.isArray(raw) ? raw : [];
  for (const entry of list) {
    const set = asRecord(entry);
    if (!set) continue;
    const emotesRaw = Array.isArray(set.emotes)
      ? (set.emotes as Array<Record<string, unknown>>)
      : [];
    const emotes: KickEmote[] = [];
    for (const emote of emotesRaw) {
      const id = Number(emote?.id);
      const name = typeof emote?.name === "string" ? emote.name : "";
      if (!Number.isFinite(id) || !name) continue;
      const subscribersOnly = emote?.subscribers_only === true;
      emotes.push({ id, name, subscribersOnly });
      emoteMap[name] = kickEmoteUrl(id);
    }
    sets.push({
      id: String(set.id ?? set.name ?? "emotes"),
      name: String(set.name ?? "Emotes"),
      emotes,
    });
  }
  return { sets, emoteMap };
}

/** Strip Kick native emote tokens down to their emote names. */
export function getKickMessageText(message: { content: string }): string {
  return message.content.replace(KICK_EMOTE_TOKEN_RE, "$2");
}

/** Normalize Kick's timeout minimum (1 minute) and maximum (7 days). */
export const KICK_MIN_TIMEOUT_SECONDS = 60;
export const KICK_MAX_TIMEOUT_SECONDS = 10080 * 60;

export function kickTimeoutSecondsToMinutes(seconds: number): number {
  const clamped = Math.max(
    KICK_MIN_TIMEOUT_SECONDS,
    Math.min(KICK_MAX_TIMEOUT_SECONDS, Math.floor(seconds)),
  );
  return Math.max(1, Math.min(10080, Math.ceil(clamped / 60)));
}
