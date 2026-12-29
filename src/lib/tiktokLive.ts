import {
  TikTokLiveConnection,
  WebcastEvent,
} from "tiktok-live-connector";
import type { TikTokMessage } from "./tiktokTypes";

const DEFAULT_TT_TARGET_IDC = "useast1a";

interface TikTokConnectionOptions {
  /** Authenticated session needed for sending chat messages. */
  forSend?: boolean;
}

export function getTikTokOwnerTwitch(): string | null {
  const login = process.env.TIKTOK_OWNER_TWITCH?.trim().toLowerCase();
  if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return null;
  return login;
}

export function tiktokSendConfigured(): boolean {
  return Boolean(
    process.env.TIKTOK_API_KEY?.trim() &&
      process.env.TIKTOK_SESSION_ID?.trim() &&
      getTikTokOwnerTwitch(),
  );
}

export function createTikTokConnection(
  username: string,
  options: TikTokConnectionOptions = {},
): TikTokLiveConnection {
  const apiKey = process.env.TIKTOK_API_KEY?.trim() || undefined;
  const sessionId = process.env.TIKTOK_SESSION_ID?.trim();
  const ttTargetIdc =
    process.env.TIKTOK_TT_TARGET_IDC?.trim() || DEFAULT_TT_TARGET_IDC;

  const session =
    options.forSend && sessionId
      ? {
          cookie: {
            type: "cookie" as const,
            value: { sessionId, ttTargetIdc },
          },
        }
      : undefined;

  const connectionOptions: Record<string, unknown> = {
    processInitialData: !options.forSend,
    fetchRoomInfoOnConnect: !options.forSend,
    enableExtendedGiftInfo: !options.forSend,
  };
  if (apiKey) connectionOptions.apiKey = apiKey;
  if (session) connectionOptions.session = session;

  return new TikTokLiveConnection(
    username,
    connectionOptions as ConstructorParameters<typeof TikTokLiveConnection>[1],
  );
}

export const TIKTOK_REQUEST_TIMEOUT_MS = 20_000;

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`TikTok ${label} timed out`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  });
}

export async function sendTikTokMessage(
  username: string,
  message: string,
): Promise<void> {
  if (!tiktokSendConfigured()) {
    throw new Error("TikTok sending is not configured");
  }
  const connection = createTikTokConnection(username, { forSend: true });
  const roomId = await withTimeout(
    connection.fetchRoomId(),
    TIKTOK_REQUEST_TIMEOUT_MS,
    "room lookup",
  );
  await withTimeout(
    connection.sendMessage(message, roomId),
    TIKTOK_REQUEST_TIMEOUT_MS,
    "send",
  );
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function firstPositiveNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function joinTextPieces(pieces: unknown): string {
  if (!Array.isArray(pieces)) return "";
  return pieces
    .map((piece) => {
      if (typeof piece === "string") return piece;
      if (piece && typeof piece === "object") {
        const value = (piece as { stringValue?: unknown }).stringValue;
        return typeof value === "string" ? value : "";
      }
      return "";
    })
    .join("")
    .trim();
}

/** Extract the human-readable text from a TikTok protobuf `Text` node. */
export function extractProtoText(text: unknown): string {
  if (!text || typeof text !== "object") return "";
  const node = text as {
    pieces?: unknown;
    defaultPattern?: string;
  };
  const joined = joinTextPieces(node.pieces);
  if (joined) return joined;
  const pattern =
    typeof node.defaultPattern === "string" ? node.defaultPattern.trim() : "";
  if (pattern && !/\{[0-9]+\}/.test(pattern)) return pattern;
  return "";
}

/** TikTok `CommonMessageData.createTime` is in ms or seconds depending on version. */
export function parseTikTokTimestamp(common: unknown): Date {
  const raw = Number((common as { createTime?: unknown } | null)?.createTime);
  if (!Number.isFinite(raw) || raw <= 0) return new Date();
  const now = Date.now();
  const candidates = [raw, raw * 1000, raw / 1000];
  let best = candidates[0];
  let bestDiff = Infinity;
  for (const candidate of candidates) {
    const diff = Math.abs(now - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return new Date(best);
}

function fallbackMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getMessageId(common: unknown, prefix: string): string {
  const msgId = firstString((common as { msgId?: unknown } | null)?.msgId);
  return msgId || fallbackMessageId(prefix);
}

function extractBadgeStructText(badge: any): string {
  const value = firstString(
    badge?.str?.str,
    badge?.text?.defaultPattern,
    joinTextPieces(badge?.text?.pieces),
    badge?.combine?.str,
    badge?.combine?.text?.defaultPattern,
    joinTextPieces(badge?.combine?.text?.pieces),
  );
  if (!value) return "";
  if (value.length > 28) return "";
  if (/ttlive_|_ttlive/i.test(value)) return "";
  return value;
}

export interface ParsedTikTokAuthor {
  author: string;
  authorChannelId?: string;
  badges?: string[];
  authorIsModerator?: boolean;
  authorIsOwner?: boolean;
  authorIsMember?: boolean;
}

export function parseTikTokAuthor(
  user: any,
  identity?: any,
): ParsedTikTokAuthor {
  const author =
    firstString(user?.nickname, user?.displayId, user?.id) || "Unknown";
  const authorChannelId = firstString(user?.displayId, user?.id);

  const authorIsModerator = Boolean(
    identity?.isModeratorOfAnchor || user?.userRole === 2,
  );
  const authorIsOwner = Boolean(identity?.isAnchor || user?.userRole === 1);
  const authorIsMember = Boolean(
    identity?.isSubscriberOfAnchor ||
      user?.subscribeInfo?.isSubscribe ||
      user?.isSubscribe,
  );

  const badges: string[] = [];
  const addBadge = (label: string | undefined) => {
    if (!label) return;
    if (!badges.includes(label)) badges.push(label);
  };

  if (authorIsOwner && !authorIsModerator) addBadge("Host");
  if (authorIsMember) addBadge("Subscriber");

  const fansClub = user?.fansClub?.data;
  const fansLevel =
    firstPositiveNumber(fansClub?.level) ??
    firstPositiveNumber(user?.fansClubInfo?.fansLevel);
  if (fansLevel) {
    const clubName = firstString(
      fansClub?.clubName,
      user?.fansClubInfo?.fansClubName,
    );
    addBadge(clubName ? `${clubName} Lv. ${fansLevel}` : `Fan Club Lv. ${fansLevel}`);
  }

  if (Array.isArray(user?.badgeList)) {
    for (const badge of user.badgeList) {
      if (badge?.display === false) continue;
      addBadge(extractBadgeStructText(badge));
    }
  }

  return {
    author,
    authorChannelId,
    ...(badges.length > 0 ? { badges } : {}),
    ...(authorIsModerator ? { authorIsModerator: true } : {}),
    ...(authorIsOwner ? { authorIsOwner: true } : {}),
    ...(authorIsMember ? { authorIsMember: true } : {}),
  };
}

export function parseTikTokChatMessage(data: any): TikTokMessage | null {
  const content =
    typeof data?.content === "string" ? data.content.trim() : "";
  if (!content) return null;
  const common = data?.common;
  return {
    id: getMessageId(common, "chat"),
    ...parseTikTokAuthor(data?.user, data?.userIdentity),
    parts: [{ type: "text", text: content }],
    timestamp: parseTikTokTimestamp(common),
  };
}

function readGiftMeta(data: any): {
  giftName: string;
  diamondCount: number;
  giftCount: number;
} {
  const gift = data?.gift;
  const ext = data?.extendedGiftInfo;
  const giftName =
    firstString(gift?.name, ext?.name, ext?.gift_name, ext?.giftName) || "Gift";
  const diamondCount =
    firstNumber(
      gift?.diamondCount,
      ext?.diamond_count,
      ext?.diamonds,
      ext?.diamondCount,
    ) ?? 0;
  const giftCount =
    firstPositiveNumber(
      data?.repeatCount,
      data?.comboCount,
      data?.groupCount,
    ) ?? 1;
  return { giftName, diamondCount, giftCount };
}

export function parseTikTokGiftMessage(data: any): TikTokMessage | null {
  const user = data?.user;
  if (!user) return null;
  const common = data?.common;
  const { giftName, diamondCount, giftCount } = readGiftMeta(data);
  const msgId = getMessageId(common, "gift");
  const groupId = firstString(data?.groupId);
  const senderId = firstString(user?.id, user?.displayId, user?.uniqueId);
  const giftId = firstString(data?.gift?.id, data?.giftId);
  return {
    id: groupId
      ? `gift:${[groupId, senderId, giftId].filter(Boolean).join(":")}`
      : `gift:${msgId}`,
    ...parseTikTokAuthor(user, data?.userIdentity),
    parts: [{ type: "text", text: `${giftName} × ${giftCount}` }],
    timestamp: parseTikTokTimestamp(common),
    messageType: "gift",
    giftName,
    giftCount,
    diamondCount,
    diamondTotal: diamondCount * giftCount,
  };
}

export function parseTikTokSuperFanMessage(
  data: any,
  kind: "superfan" | "superfanJoin",
): TikTokMessage | null {
  const user = data?.user;
  if (!user) return null;
  const common = data?.common;
  const text =
    extractProtoText(data?.content) ||
    extractProtoText(data?.commonBarrageContent) ||
    extractProtoText(common?.displayText) ||
    (kind === "superfanJoin" ? "joined Super Fan" : "Super Fan");
  return {
    id: `superfan:${getMessageId(common, "superfan")}`,
    ...parseTikTokAuthor(user),
    parts: [{ type: "text", text }],
    timestamp: parseTikTokTimestamp(common),
    messageType: "superfan",
  };
}

export function parseTikTokSubNotifyMessage(data: any): TikTokMessage | null {
  const user = data?.user;
  if (!user) return null;
  if (typeof data?.messageType === "number" && data.messageType !== 0) {
    return null;
  }
  const common = data?.common;
  const months = firstPositiveNumber(data?.subMonth) ?? 0;
  const fallback = months
    ? `subscribed for ${months} month${months === 1 ? "" : "s"}`
    : "subscribed";
  const text = extractProtoText(common?.displayText) || fallback;
  return {
    id: `subscription:${getMessageId(common, "subscription")}`,
    ...parseTikTokAuthor(user),
    parts: [{ type: "text", text }],
    timestamp: parseTikTokTimestamp(common),
    messageType: "subscription",
  };
}

export function parseTikTokEvent(
  event: string,
  data: any,
): TikTokMessage | null {
  switch (event) {
    case WebcastEvent.CHAT:
      return parseTikTokChatMessage(data);
    case WebcastEvent.GIFT:
      return parseTikTokGiftMessage(data);
    case WebcastEvent.SUPER_FAN:
      return parseTikTokSuperFanMessage(data, "superfan");
    case WebcastEvent.SUPER_FAN_JOIN:
      return parseTikTokSuperFanMessage(data, "superfanJoin");
    case WebcastEvent.SUB_NOTIFY:
      return parseTikTokSubNotifyMessage(data);
    default:
      return null;
  }
}
