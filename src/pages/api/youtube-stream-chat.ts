import type { APIRoute } from "astro";
import { Parser, YT, YTNodes } from "youtubei.js";
import {
  createAuthenticatedInnertube,
  getInnertube,
  type YouTubeAuthTokens,
} from "../../lib/youtube";
import { checkRateLimit } from "../../lib/rateLimit";
import { isPlayabilityError } from "./youtube-stream-chat.playability";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { formatTimeoutDuration } from "../../lib/youTubeTimeoutPresets";
import {
  getYouTubeAuthIdentity,
  getYouTubeSessionKey,
  type YouTubeAuthIdentity,
} from "../../server/youtubeAuth";

interface MessagePart {
  type: "text" | "emoji";
  text?: string;
  url?: string;
  alt?: string;
  emojiText?: string;
  isCustomEmoji?: boolean;
}

interface ChatMessage {
  id: string;
  author: string;
  authorChannelId?: string;
  authorAvatar?: string;
  badges?: Record<string, string>;
  parts: MessagePart[];
  timestamp: Date;
  messageType?: string;
  giftCount?: number;
  recipientName?: string;
  isDeleted?: boolean;
  deletedByText?: string;
  authorIsModerator?: boolean;
  authorIsOwner?: boolean;
  authorIsMember?: boolean;
  /** Username of the target when this message is a synthetic system note
   *  about a moderator-driven removal (e.g. "X was removed from the chat"). */
  targetUsername?: string;
  /** Approve/deny buttons shown for a moderator-only AutoMod hold. */
  automodButtons?: { text: string; is_disabled: boolean }[];
  superchat?: {
    amount: string;
    color: string;
    sticker?: {
      url?: string;
      alt?: string;
    };
  };
}

/** Maximum number of concurrent YouTube live chat sessions held in memory. */
const MAX_ACTIVE_SESSIONS = parseInt(process.env.YT_MAX_SESSIONS || "200", 10);

/** Maximum idle time (ms) before a session is reaped. */
const MAX_IDLE_MS = 10 * 60_000;

/**
 * Maximum number of messages retained per session for replay to newly
 * connected clients. Mirrors the client's default chat cap.
 */
const MAX_SESSION_MESSAGES = 300;

/**
 * How long an emitted raid/redirect banner stays deduped across chat
 * session rebuilds. YouTube replays the banner in the initial chat data,
 * so without this a session that is reaped after the idle grace period
 * would surface the same raid again.
 */
const BANNER_DEDUPE_TTL_MS = 6 * 60 * 60_000;

/** sessionKey -> banner identity -> last emitted timestamp. */
const emittedBanners = new Map<string, Map<string, number>>();

/** Cooldown after a 403 block. */
const CHAT_FAILURE_COOLDOWN_MS = parseInt(
  process.env.YT_CHAT_COOLDOWN_MS || "60000",
  10,
);
const blockedChatFailures = new Map<string, number>();

/**
 * Transient YouTube blocks (proxy 503s / bot checks) are recoverable after
 * a short backoff. Unlike hard 403s, the underlying session is still good,
 * so we reconnect the LiveChat in place instead of tearing it down.
 */
const TRANSIENT_BLOCK_BASE_MS = 30_000;
const TRANSIENT_BLOCK_MAX_MS = 5 * 60_000;
const TRANSIENT_BLOCK_MAX_ATTEMPTS = 8;

/** sessionKey -> { until, attempt } backoff state for transient blocks. */
const transientChatFailures = new Map<
  string,
  { until: number; attempt: number }
>();

/**
 * True when a LiveChat error is a *recoverable* YouTube block, typically a
 * proxy 503 ("YouTube temporarily blocked"), a bot-check response that
 * youtubei.js fails to parse as a chat continuation, or a transient rate
 * limit. Unlike 403s (which force a session cleanup), these clear up after
 * a short backoff, so the chat can reconnect in place.
 */
export function isTransientChatBlock(msg: string): boolean {
  return (
    /incremental continuation/.test(msg) ||
    /temporarily blocked/i.test(msg) ||
    /YouTube blocked/i.test(msg) ||
    /\b503\b/.test(msg) ||
    /\b429\b/.test(msg) ||
    /Request failed with status code (?:503|429)/.test(msg)
  );
}

/** HTTP status from a youtubei.js request failure message, if present. */
export function extractHttpStatus(msg: string): number | undefined {
  const match = /status code (\d{3})/.exec(msg);
  return match ? Number(match[1]) : undefined;
}

/**
 * Client-facing text for a dropped chat. Carries only the HTTP status, never
 * the request URL, which points at the internal proxy.
 */
export function chatLostMessage(msg: string): string {
  const status = extractHttpStatus(msg);
  return status
    ? `Chat connection lost (YouTube HTTP ${status})`
    : "Chat connection lost";
}

/**
 * A non-transient chat error on an authenticated session should rebuild the
 * chat on the guest client rather than end it. Guest sessions are unaffected.
 */
export function shouldDegradeToAnonymous(
  authenticated: boolean,
  msg: string,
): boolean {
  if (!authenticated) return false;
  if (isTransientChatBlock(msg)) return false;
  if (isPlayabilityError(msg)) return false;
  return true;
}

/** Response body attached by youtubei.js to a failed request, trimmed for logs. */
export function errorBodySnippet(err: unknown): string | undefined {
  const info = (err as { info?: unknown } | null)?.info;
  if (typeof info !== "string" || !info) return undefined;
  return info.replace(/\s+/g, " ").slice(0, 300);
}

/**
 * Retry auth failures (incl. 401/403 or a blocked auth session) with the
 * anonymous client so a rejected token never takes read-only chat down.
 * Playability/transient blocks are not auth-specific, so they are excluded.
 */
export function shouldFallbackToAnonymous(msg: string): boolean {
  if (msg.startsWith("PLAYABILITY: ")) return false;
  if (isPlayabilityError(msg)) return false;
  if (isTransientChatBlock(msg)) return false;
  return true;
}

/** Maps a session setup failure to the appropriate HTTP response. */
function chatSetupErrorResponse(err: unknown, videoId: string): Response {
  const rawMsg = err instanceof Error ? err.message : String(err);
  if (rawMsg === "BLOCKED") {
    return new Response(
      JSON.stringify({
        error: "Live chat temporarily unavailable due to repeated failures",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }
  if (rawMsg.startsWith("PLAYABILITY: ")) {
    const innerMsg = rawMsg.slice("PLAYABILITY: ".length);
    return new Response(
      JSON.stringify({
        error: `Live chat is not available for this video (${innerMsg})`,
        videoId,
      }),
      { status: 404, headers: { "Content-Type": "application/json" } },
    );
  }
  if (rawMsg.includes("status code 403") || rawMsg.includes("403")) {
    return new Response(
      JSON.stringify({
        error:
          "Live chat temporarily unavailable due to YouTube blocking (403)",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }
  if (isPlayabilityError(rawMsg)) {
    // Fallback for the rare case where isPlayabilityError matches but we
    // didn't pre-cache the entry (e.g. someone added a new pattern).
    playabilityErrors.set(videoId, {
      message: rawMsg,
      until: Date.now() + PLAYABILITY_ERROR_COOLDOWN_MS,
    });
    return new Response(
      JSON.stringify({
        error: `Live chat is not available for this video (${rawMsg})`,
        videoId,
      }),
      { status: 404, headers: { "Content-Type": "application/json" } },
    );
  }
  if (isTransientChatBlock(rawMsg)) {
    // Transient YouTube block (proxy 503 / bot check) during session
    // setup: retryable. The client will back off and reconnect.
    return new Response(
      JSON.stringify({
        error:
          "Live chat temporarily unavailable (YouTube is blocking requests)",
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": "30",
        },
      },
    );
  }
  console.error("[YouTube Chat] Error setting up chat for", videoId, rawMsg);
  return new Response(
    JSON.stringify({
      error: "Failed to connect to YouTube chat",
      ...(import.meta.env.MODE === "development" ? { details: rawMsg } : {}),
    }),
    { status: 500, headers: { "Content-Type": "application/json" } },
  );
}

/** Cancel a pending transient-block reconnect for a session. */
function clearChatRestart(session: ChatSession, sessionKey: string): void {
  if (session.restartTimer) {
    clearTimeout(session.restartTimer);
    session.restartTimer = null;
  }
  if (session.teardownTimer) {
    clearTimeout(session.teardownTimer);
    session.teardownTimer = null;
  }
  transientChatFailures.delete(sessionKey);
}

/**
 * Cooldown for terminal playability errors (video unavailable, private,
 * removed, etc.). These don't change with retries, so we cache the failure
 * for a few minutes to stop hammering YouTube.
 */
const PLAYABILITY_ERROR_COOLDOWN_MS = parseInt(
  process.env.YT_PLAYABILITY_COOLDOWN_MS || "100000",
  10,
);
const playabilityErrors = new Map<string, { message: string; until: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, expiresAt] of blockedChatFailures) {
    if (now > expiresAt) blockedChatFailures.delete(key);
  }
  for (const [key, entry] of playabilityErrors) {
    if (now > entry.until) playabilityErrors.delete(key);
  }
}, 120_000);

setInterval(() => {
  reapIdleSessions();
  pruneEmittedBanners();
}, 60_000);

interface SSEClient {
  id: string;
  controller: ReadableStreamDefaultController;
  lastMessageId: string | null;
  connectedAt: number;
}

const SESSION_GRACE_PERIOD_MS = 30_000;

interface ChatSession {
  /** Key in `activeLiveChats` (videoId + auth identity). */
  key: string;
  /** Opaque identity derived from the viewer's auth cookies ("anon" for guests). */
  authKey: string;
  /** Whether this session uses the viewer's own OAuth credentials. */
  authenticated: boolean;
  /**
   * Signed-in YouTube display name. The desktop bridge matches its own viewer
   * against this so AutoMod holds never leak to another account.
   */
  viewerName?: string;
  /** InnerTube client owned by this session (shared singleton for guests). */
  yt: any;
  chat: any;
  messages: ChatMessage[];
  seenIds: Set<string>;
  /** Server-only raw AutoMod items, never sent to clients. */
  automodItems: Map<string, any>;
  /** channelId -> expiry for a bridge hide whose note comes from the bridge. */
  bridgeHidden: Map<string, number>;
  /** channelId -> expiry for a bridge timeout whose note comes from the bridge. */
  bridgeTimeout: Map<string, number>;
  /**
   * channelId -> most recent display name, so removal actions (which only
   * carry the channel id) can be rendered with a human-readable author.
   */
  authorByChannel: Map<string, string>;
  /**
   * Dedupe set for removal notes, keyed by `(actionKind, channelId)` with no
   * TTL. InnerTube can replay the same removal on reconnect.
   */
  recentRemovals: Set<string>;
  /**
   * Dedupe set for host-handoff banners, keyed by `(host, action_id)` with
   * no TTL. InnerTube can replay the same banner across polls.
   */
  recentHostHandoffs: Set<string>;
  /** Sticky map of message ids marked deleted, survives buffer shifts. */
  deletedIds: Map<string, string>;
  clients: Map<string, SSEClient>;
  lastUpdate: number;
  destroyTimer: ReturnType<typeof setTimeout> | null;
  /** Pending timer for an in-place reconnect after a transient block. */
  restartTimer: ReturnType<typeof setTimeout> | null;
  /** Pending 30s teardown after a non-transient chat error. */
  teardownTimer: ReturnType<typeof setTimeout> | null;
  /** True while an authenticated chat is being rebuilt as a guest. */
  degrading: boolean;
  ready: Promise<void>;
}

const activeLiveChats = new Map<string, ChatSession>();

/** Avoid repeating a viewer-mismatch warning on every bridge poll. */
const bridgeViewerWarnings = new Set<string>();

/**
 * Cross-session dedupe for moderator-removal notes. The per-session set dies
 * with the chat session, so a reconnect would otherwise replay the same
 * removal and add another system note to the client. Keyed by the stable
 * session key so other viewers still receive their own note.
 */
const REMOVAL_NOTE_TTL_MS = 10 * 60_000;
const recentRemovalNotes = new Map<string, number>();

export function shouldEmitRemovalNote(
  sessionKey: string,
  actionKind: string,
  channelId: string,
  now = Date.now(),
): boolean {
  const key = `${sessionKey}:${actionKind}:${channelId}`;
  const expires = recentRemovalNotes.get(key);
  if (expires !== undefined && expires > now) return false;
  recentRemovalNotes.set(key, now + REMOVAL_NOTE_TTL_MS);
  if (recentRemovalNotes.size > 1000) {
    for (const [entry, until] of recentRemovalNotes) {
      if (until <= now) recentRemovalNotes.delete(entry);
    }
  }
  return true;
}

function shutdownActiveSessions() {
  for (const [key, session] of activeLiveChats) {
    clearChatRestart(session, key);
    for (const client of session.clients.values()) {
      try {
        client.controller.close();
      } catch {}
    }
    try {
      session.chat?.stop();
    } catch {}
  }
  console.log(
    `[YouTube Chat] Graceful shutdown: stopped ${activeLiveChats.size} sessions`,
  );
  activeLiveChats.clear();
}
process.on("SIGTERM", shutdownActiveSessions);
process.on("SIGINT", shutdownActiveSessions);

// SSE helpers
function sseEvent(data: string, event?: string, id?: string): string {
  let out = "";
  if (event) out += `event: ${event}\n`;
  if (id) out += `id: ${id}\n`;
  out += `data: ${data}\n\n`;
  return out;
}

function broadcast(
  session: ChatSession,
  event: string,
  data: unknown,
  msgId?: string,
) {
  if (event === "delete") {
    const deletedId = (data as any)?.messageId;
    if (typeof deletedId === "string") {
      session.automodItems.delete(deletedId);
    }
  }
  const payload = JSON.stringify(data);
  const deadClients: string[] = [];
  for (const [clientId, client] of session.clients) {
    try {
      client.controller.enqueue(sseEvent(payload, event, msgId));
    } catch {
      deadClients.push(clientId);
    }
  }
  for (const id of deadClients) {
    session.clients.delete(id);
  }
}

function normalizeBridgeViewer(name: unknown): string {
  return String(name ?? "").trim().replace(/^@/, "").toLowerCase();
}

/**
 * Whether an active chat session belongs to the viewer the bridge is signed
 * in as. AutoMod holds are moderator-only, so a session must be authenticated
 * and match the bridge viewer exactly (after normalization).
 */
export function bridgeSessionMatches(
  session: {
    key: string;
    authenticated: boolean;
    viewerName?: string;
  },
  videoId: string,
  viewerName: string,
): boolean {
  const viewer = normalizeBridgeViewer(viewerName);
  return (
    viewer.length > 0 &&
    session.key.startsWith(`${videoId}:`) &&
    session.authenticated &&
    normalizeBridgeViewer(session.viewerName) === viewer
  );
}

function addBridgeAutoMod(session: ChatSession, item: any): boolean {
  const id = item?.id;
  if (typeof id !== "string" || session.seenIds.has(id)) return false;
  // The TV client used by the server often misses AutoMod holds. The desktop
  // bridge forwards them from the signed-in YouTube page.
  const msg = parseAutoModMessage(item, session.automodItems);
  if (!msg || session.deletedIds.has(id)) return false;
  session.seenIds.add(id);
  session.messages.push(msg);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    const removed = session.messages.shift()!;
    session.seenIds.delete(removed.id);
    session.automodItems.delete(removed.id);
  }
  broadcast(session, "message", msg, msg.id);
  return true;
}

function replaceBridgeAutoMod(
  session: ChatSession,
  targetId: string | undefined,
  item: any,
): boolean {
  const msg = parseAutoModMessage(item, session.automodItems);
  if (!msg || session.deletedIds.has(msg.id)) return false;
  if (targetId && targetId !== msg.id) {
    const oldIdx = session.messages.findIndex((m) => m.id === targetId);
    if (oldIdx !== -1) {
      session.messages.splice(oldIdx, 1);
      session.seenIds.delete(targetId);
      session.automodItems.delete(targetId);
    }
  }
  const idx = session.messages.findIndex((m) => m.id === msg.id);
  if (idx !== -1) {
    session.messages[idx] = msg;
  } else {
    session.seenIds.add(msg.id);
    session.messages.push(msg);
    if (session.messages.length > MAX_SESSION_MESSAGES) {
      const removed = session.messages.shift()!;
      session.seenIds.delete(removed.id);
      session.automodItems.delete(removed.id);
    }
  }
  broadcast(session, "update", { message: msg, previousId: targetId }, msg.id);
  return true;
}

function removeBridgeAutoMod(
  session: ChatSession,
  messageId: string,
  reason = "Message removed",
): boolean {
  const idx = session.messages.findIndex(
    (m) => m.id === messageId && m.messageType === "automod",
  );
  if (idx === -1) return false;
  session.messages.splice(idx, 1);
  session.seenIds.delete(messageId);
  session.automodItems.delete(messageId);
  session.deletedIds.set(messageId, reason);
  broadcast(session, "delete", { messageId });
  return true;
}

export function applyBridgeActions(session: ChatSession, actions: any[]): number {
  let changed = 0;
  for (const action of actions) {
    try {
      if (action?.is?.(YTNodes.AddChatItemAction)) {
        const item = action.as(YTNodes.AddChatItemAction)?.item;
        if (
          item?.is?.(YTNodes.LiveChatAutoModMessage) &&
          addBridgeAutoMod(session, item)
        ) {
          changed++;
        }
        continue;
      }
      if (action?.is?.(YTNodes.ReplaceChatItemAction)) {
        const targetId = action.target_item_id;
        const replacement = action.replacement_item;
        if (replacement?.is?.(YTNodes.LiveChatAutoModMessage)) {
          if (replaceBridgeAutoMod(session, targetId, replacement)) changed++;
        } else if (targetId && removeBridgeAutoMod(session, targetId)) {
          changed++;
        }
        continue;
      }
      if (
        action?.is?.(YTNodes.RemoveChatItemAction) ||
        action?.is?.(YTNodes.MarkChatItemAsDeletedAction)
      ) {
        const targetId = action.target_item_id;
        if (targetId && removeBridgeAutoMod(session, targetId)) changed++;
        continue;
      }
      if (action?.is?.(YTNodes.MarkChatItemsByAuthorAsDeletedAction)) {
        const channelId = action.external_channel_id;
        if (!channelId) continue;
        for (const message of [...session.messages]) {
          if (
            message.messageType === "automod" &&
            message.authorChannelId === channelId &&
            removeBridgeAutoMod(session, message.id)
          ) {
            changed++;
          }
        }
      }
    } catch {
      // A malformed bridge payload must not take down the chat stream.
    }
  }
  return changed;
}

/**
 * Applies AutoMod rows the desktop bridge forwarded from the signed-in
 * YouTube page. Only the matching viewer's authenticated session receives
 * them.
 */
export function ingestBridgeChat(
  videoId: string,
  raw: unknown,
  fallbackViewerName?: unknown,
): number {
  if (IS_TWITCH_ONLY) return 0;
  let contents: any;
  try {
    contents = Parser.parseResponse(raw as any)?.continuation_contents;
  } catch {
    return 0;
  }
  const bridgeViewer = normalizeBridgeViewer(
    contents?.viewer_name || fallbackViewerName,
  );
  const actions = contents?.actions;
  if (!bridgeViewer || !Array.isArray(actions) || actions.length === 0) {
    return 0;
  }
  let changed = 0;
  let matched = false;
  for (const session of activeLiveChats.values()) {
    if (!bridgeSessionMatches(session, videoId, bridgeViewer)) continue;
    matched = true;
    changed += applyBridgeActions(session, actions);
  }
  if (!matched) {
    const hasAutoMod = actions.some((action) => {
      if (!action?.is?.(YTNodes.AddChatItemAction)) return false;
      return action
        .as(YTNodes.AddChatItemAction)
        ?.item?.is?.(YTNodes.LiveChatAutoModMessage);
    });
    const warningKey = `${videoId}:${bridgeViewer}`;
    if (hasAutoMod && !bridgeViewerWarnings.has(warningKey)) {
      bridgeViewerWarnings.add(warningKey);
      console.warn(
        `[YouTube Bridge] AutoMod hold seen for ${bridgeViewer}, but no authenticated ${videoId} chat session matches. Sign in to Mixchat with the same YouTube account.`,
      );
    }
  }
  return changed;
}
// Parsers
function ARGBtoHex(argb: number): string {
  const unsigned = argb >>> 0;
  const hex = (unsigned & 0xffffff).toString(16).padStart(6, "0");
  return `#${hex}`;
}

/**
 * Session-scoped dedupe gate: true the first time a key is seen, false
 * afterwards, so re-polls and reconnects emit each system note only once.
 */
export function shouldEmitSystemNote(
  dedupeSet: Set<string>,
  key: string,
): boolean {
  if (dedupeSet.has(key)) return false;
  dedupeSet.add(key);
  return true;
}

/**
 * Synthesize a system note for a moderator-driven removal. InnerTube's
 * action only carries the channel id, so the display name is recovered
 * from the recent-message buffer.
 */
export function createSystemRemovalMessage(
  authorName: string | undefined,
  channelId: string | undefined,
  channelIdToAuthor: Map<string, string>,
  actionKind: "removed" | "deleted" | "hidden",
): ChatMessage {
  const resolvedName =
    authorName ||
    (channelId ? channelIdToAuthor.get(channelId) : undefined) ||
    "A user";
  const label =
    actionKind === "hidden"
      ? `${resolvedName} was hidden from the channel`
      : actionKind === "deleted"
        ? `${resolvedName}'s messages were removed by a moderator`
        : `${resolvedName} was removed from the chat`;
  return {
    id: `system-${actionKind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author: "System",
    authorChannelId: undefined,
    authorAvatar: undefined,
    badges: {},
    parts: [{ type: "text", text: label }],
    timestamp: new Date(),
    messageType:
      actionKind === "hidden"
        ? "hidden"
        : actionKind === "deleted"
          ? "mod-hidden"
          : "removed",
    targetUsername: resolvedName,
    authorIsModerator: false,
    authorIsOwner: false,
    authorIsMember: false,
  };
}

/**
 * System note for a bridge-initiated timeout, including the duration.
 */
export function createSystemTimeoutMessage(
  authorName: string | undefined,
  channelId: string | undefined,
  channelIdToAuthor: Map<string, string>,
  seconds: number,
): ChatMessage {
  const resolvedName =
    authorName ||
    (channelId ? channelIdToAuthor.get(channelId) : undefined) ||
    "A user";
  return {
    id: `system-timeout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author: "System",
    authorChannelId: undefined,
    authorAvatar: undefined,
    badges: {},
    parts: [
      {
        type: "text",
        text: `${resolvedName} was timed out for ${formatTimeoutDuration(seconds)}`,
      },
    ],
    timestamp: new Date(),
    messageType: "mod-timeout",
    targetUsername: resolvedName,
    authorIsModerator: false,
    authorIsOwner: false,
    authorIsMember: false,
  };
}

/**
 * YouTube sometimes returns protocol-relative or `http://` image URLs.
 * Force https because the app's CSP only allows https image sources.
 */
function toHttpsUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("http://")) return `https://${url.slice(7)}`;
  return url;
}

function parseRuns(runs: any[]): MessagePart[] {
  const parts: MessagePart[] = [];
  for (const run of runs) {
    if (run.emoji) {
      const emoji = run.emoji;
      const name = emoji.shortcuts?.[0] || emoji.emoji_id || "emoji";
      const url = toHttpsUrl(
        Array.isArray(emoji.image) ? emoji.image[0]?.url : undefined,
      );
      const isCustom = !!(emoji.is_custom ?? emoji.isCustomEmoji);
      if (!isCustom) {
        if (emoji.emoji_id) parts.push({ type: "text", text: emoji.emoji_id });
        continue;
      }
      if (!url) continue;
      parts.push({
        type: "emoji",
        url,
        alt: name,
        emojiText: name,
        isCustomEmoji: true,
      });
    } else {
      parts.push({ type: "text", text: run.text || "" });
    }
  }
  return parts;
}

function parseMessageRuns(msg: any): MessagePart[] {
  const message = msg.message || msg.header_subtext;
  if (!message?.runs) return [];
  return parseRuns(message.runs);
}

function parseTimestamp(msg: any): Date {
  const raw = parseInt(msg.timestamp || msg.timestamp_usec || "0");
  const asMs = new Date(raw);
  const asUs = new Date(raw / 1000);
  const now = new Date();
  return Math.abs(now.getTime() - asMs.getTime()) <
    Math.abs(now.getTime() - asUs.getTime())
    ? asMs
    : asUs;
}

function getBadgeLabel(badge: any): string {
  if (!badge) return "";
  if (typeof badge.label === "string") return badge.label;
  if (typeof badge.tooltip === "string") return badge.tooltip;
  if (typeof badge.icon_type === "string") return badge.icon_type;
  return "";
}

function getBadgeIconUrl(badge: any): string | undefined {
  if (!badge) return undefined;
  if (Array.isArray(badge.custom_thumbnail) && badge.custom_thumbnail[0]) {
    const first = badge.custom_thumbnail[0];
    if (Array.isArray(first?.thumbnails) && first.thumbnails[0]?.url) {
      return toHttpsUrl(first.thumbnails[0].url);
    }
    if (first?.url) return toHttpsUrl(first.url);
  }
  if (Array.isArray(badge.thumbnails) && badge.thumbnails[0]?.url) {
    return toHttpsUrl(badge.thumbnails[0].url);
  }
  return undefined;
}

export function parseBadges(msg: any): Record<string, string> {
  const badges: Record<string, string> = {};
  if (msg.author?.badges) {
    for (const badge of msg.author.badges) {
      const url = getBadgeIconUrl(badge);
      if (url) {
        const label = getBadgeLabel(badge) || "badge";
        badges[label] = url;
      }
    }
  }
  return badges;
}

export function isAuthorModerator(msg: any): boolean {
  // Prefer the authoritative is_moderator / icon_type signal. Label text can
  // false-positive on community badges.
  if (!msg.author) return false;
  if (msg.author.is_moderator) return true;
  if (!msg.author.badges) return false;
  return msg.author.badges.some((b: any) => b?.icon_type === "MODERATOR");
}

export function isAuthorOwner(msg: any): boolean {
  // A verified author is NOT the broadcaster: the owner badge is the
  // icon_type "OWNER" (youtubei.js exposes no is_owner flag).
  if (!msg.author?.badges) return false;
  return msg.author.badges.some((b: any) => {
    if (b?.icon_type === "OWNER") return true;
    return getBadgeLabel(b).toLowerCase() === "owner";
  });
}

function isAuthorMember(msg: any): boolean {
  // Member badge icon_type is "MEMBER" (new) or "SPONSOR" (legacy).
  // Membership is only visible via these chat-row badges.
  if (!msg.author?.badges) return false;
  return msg.author.badges.some((b: any) => {
    if (!b) return false;
    if (b.icon_type === "MEMBER" || b.icon_type === "SPONSOR") return true;
    const label = getBadgeLabel(b).toLowerCase();
    return label === "member" || label === "sponsor";
  });
}

/**
 * Extract plain text from a youtubei.js `Text` node, falling back to
 * concatenating `.runs` for styled segments.
 */
function extractDeletedByText(textNode: any): string | undefined {
  if (!textNode) return undefined;
  try {
    if (typeof textNode.toString === "function") {
      const s = textNode.toString();
      if (s && typeof s === "string") return s;
    }
  } catch {}
  if (Array.isArray(textNode.runs)) {
    const out = textNode.runs
      .map((r: any) => (typeof r?.text === "string" ? r.text : ""))
      .join("");
    if (out) return out;
  }
  if (typeof textNode.text === "string") return textNode.text;
  return undefined;
}

/**
 * Detect a deleted message sent as a fresh LiveChatTextMessage whose text
 * is the "deleted by" placeholder. Returns that text or undefined.
 */
function detectDeletedReplacementText(item: any): string | undefined {
  if (!item) return undefined;
  // LiveChatTextMessage carries its content on `message` (a Text node).
  const text = extractDeletedByText(item.message);
  if (!text) return undefined;
  const lower = text.toLowerCase();
  if (
    lower.startsWith("message deleted by") ||
    lower.startsWith("message removed by") ||
    lower === "this message was deleted by the author." ||
    lower.includes("deleted by")
  ) {
    return text;
  }
  return undefined;
}

function parseTextMessageBase(item: any): ChatMessage {
  return {
    id: item.id,
    author: item.author?.name?.toString() || "Unknown",
    authorChannelId: item.author?.id,
    authorAvatar: toHttpsUrl(
      Array.isArray(item.author?.thumbnails)
        ? item.author.thumbnails[0]?.url
        : undefined,
    ),
    badges: parseBadges(item),
    parts: parseMessageRuns(item),
    timestamp: parseTimestamp(item),
    authorIsModerator: isAuthorModerator(item) || undefined,
    authorIsOwner: isAuthorOwner(item) || undefined,
    authorIsMember: isAuthorMember(item) || undefined,
  };
}

/**
 * Membership label: milestones carry the duration in `header_primary_text`
 * (e.g. "Member (6 months)"). Otherwise, fall back to `header_subtext`.
 */
export function getMembershipLabel(msg: any): string {
  const primary = msg.header_primary_text?.toString?.().trim?.();
  if (primary) return primary;
  const subtext = msg.header_subtext?.toString?.().trim?.();
  return subtext || "Member";
}

function parseChatItem(
  item: any,
  automodItems?: Map<string, any>,
): ChatMessage | null {
  if (item.is(YTNodes.LiveChatTextMessage)) {
    return parseTextMessageBase(item);
  }
  if (item.is(YTNodes.LiveChatPaidMessage)) {
    return {
      ...parseTextMessageBase(item),
      superchat: {
        amount: item.purchase_amount?.toString() || "Unknown",
        color: ARGBtoHex(
          item.body_background_color ||
            item.header_background_color ||
            item.card_background_color ||
            0,
        ),
      },
    };
  }
  if (item.is(YTNodes.LiveChatPaidSticker)) {
    const stickerUrl = toHttpsUrl(
      item.sticker?.thumbnails?.[0]?.url || item.sticker?.image?.[0]?.url,
    );
    return {
      id: item.id,
      author: item.author?.name?.toString() || "Unknown",
      authorChannelId: item.author?.id,
      authorAvatar: toHttpsUrl(
        Array.isArray(item.author?.thumbnails)
          ? item.author.thumbnails[0]?.url
          : undefined,
      ),
      badges: parseBadges(item),
      parts: [],
      timestamp: parseTimestamp(item),
      authorIsModerator: isAuthorModerator(item) || undefined,
      authorIsOwner: isAuthorOwner(item) || undefined,
      authorIsMember: isAuthorMember(item) || undefined,
      superchat: {
        amount: item.purchase_amount?.toString() || "Unknown",
        color: ARGBtoHex(
          item.background_color || item.money_chip_background_color || 0,
        ),
        ...(stickerUrl && {
          sticker: {
            url: stickerUrl,
            alt: (item.author?.name?.toString() || "System") + " sticker",
          },
        }),
      },
    };
  }
  if (item.is(YTNodes.LiveChatMembershipItem)) {
    return {
      ...parseTextMessageBase(item),
      messageType: "membership",
      superchat: {
        amount: getMembershipLabel(item),
        color: "#0f9d58",
      },
    };
  }
  if (item.is(YTNodes.LiveChatSponsorshipsGiftPurchaseAnnouncement)) {
    return parseGiftPurchaseAnnouncement(item);
  }
  if (item.is(YTNodes.LiveChatSponsorshipsGiftRedemptionAnnouncement)) {
    return parseGiftRedemptionAnnouncement(item);
  }
  if (item.is(YTNodes.LiveChatAutoModMessage)) {
    return parseAutoModMessage(item, automodItems);
  }
  return null;
}

export function parseAutoModMessage(
  item: any,
  automodItems?: Map<string, any>,
): ChatMessage | null {
  // The held item can be any chat item type. Try recursive parsing first.
  const heldItem = item.auto_moderated_item;
  let held: ChatMessage | null = null;
  if (heldItem) {
    if (typeof heldItem.is === "function") {
      held = parseChatItem(heldItem);
    }
    if (!held && heldItem.author) {
      held = parseTextMessageBase(heldItem);
    }
  }

  const headerText =
    item.header_text?.toString() || "Held for review";

  // Keep button endpoints for the approve/deny API.
  const buttons: { text: string; is_disabled: boolean }[] =
    Array.isArray(item.moderation_buttons)
      ? item.moderation_buttons.map((b: any) => ({
          text: typeof b.text === "string" ? b.text : "",
          is_disabled: Boolean(b.is_disabled),
        }))
      : [];

  // Keep raw items server-side. Their endpoints must not reach clients.
  automodItems?.set(item.id, item);

  return {
    id: item.id,
    author: held?.author || "System",
    authorChannelId: held?.authorChannelId,
    authorAvatar: held?.authorAvatar,
    badges: {},
    parts: held?.parts || [{ type: "text", text: headerText }],
    timestamp: item.timestamp
      ? new Date(item.timestamp)
      : held?.timestamp || new Date(),
    messageType: "automod",
    automodButtons: buttons,
  };
}

/**
 * The watch page's default chat continuation is "Top chat", which filters out
 * potential-spam messages, including AutoMod holds. Switch to "Live chat"
 * (all messages) before the next poll. No-op when the selector is absent or
 * "Live chat" is already active.
 */
export function applyLiveChatFilter(
  chat: any,
  initialData?: any,
): boolean {
  const items = (initialData ?? chat?.initial_info)?.header?.view_selector
    ?.sub_menu_items;
  if (!Array.isArray(items) || items.length < 2) return false;
  const liveItem = items[1];
  if (!liveItem || liveItem.selected || !liveItem.continuation) return false;
  chat.applyFilter?.("LIVE_CHAT");
  return true;
}

function hashBannerIdentity(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Stable identity for a banner event. YouTube usually supplies an
 * `action_id`, but redirect banners can omit it. Falling back to
 * `Date.now()` made every re-poll look like a brand-new raid, so use the
 * banner's own content instead. Volatile fields are avoided so the same
 * banner keeps the same identity across replays.
 */
export function bannerIdentity(banner: any, headerText?: string): string {
  if (typeof banner?.action_id === "string" && banner.action_id) {
    return `action:${banner.action_id}`;
  }

  const contents = banner?.contents;
  const button = contents?.inline_action_button;
  const signature = [
    banner?.banner_type ?? "",
    banner?.target_id ?? "",
    headerText ?? "",
    contents?.banner_message?.toString?.() ?? "",
    button?.url ?? "",
    button?.text?.toString?.() ?? "",
    button?.accessibility_text?.toString?.() ?? "",
    Array.isArray(contents?.author_photo)
      ? contents.author_photo[0]?.url ?? ""
      : "",
  ].join("\u0001");
  return `content:${hashBannerIdentity(signature)}`;
}

/**
 * Claim a banner event for a chat session. Returns true only the first
 * time this identity is emitted, so the initial-chat replay after a
 * session rebuild cannot re-add an old raid. Entries expire after the
 * TTL so a genuinely new raid to the same target can still be announced.
 */
export function claimBannerEvent(sessionKey: string, identity: string): boolean {
  const now = Date.now();
  let sessionBanners = emittedBanners.get(sessionKey);
  if (!sessionBanners) {
    sessionBanners = new Map();
    emittedBanners.set(sessionKey, sessionBanners);
  }

  const previous = sessionBanners.get(identity);
  if (previous !== undefined && now - previous < BANNER_DEDUPE_TTL_MS) {
    return false;
  }
  sessionBanners.set(identity, now);
  return true;
}

/** Drop banner dedupe entries once their TTL has passed. */
function pruneEmittedBanners(now = Date.now()): void {
  for (const [key, banners] of emittedBanners) {
    for (const [identity, at] of banners) {
      if (now - at >= BANNER_DEDUPE_TTL_MS) banners.delete(identity);
    }
    if (banners.size === 0) emittedBanners.delete(key);
  }
}

export function parseBannerRedirect(banner: any, headerText?: string): ChatMessage | null {
  const contents = banner.contents;
  if (!contents?.is?.(YTNodes.LiveChatBannerRedirect)) return null;

  const parts: MessagePart[] = [];
  if (headerText) {
    parts.push({ type: "text", text: headerText });
  }
  if (contents.banner_message?.runs) {
    parts.push(...parseRuns(contents.banner_message.runs));
  } else if (contents.banner_message?.toString()) {
    parts.push({ type: "text", text: contents.banner_message.toString() });
  }

  const authorAvatar = toHttpsUrl(
    Array.isArray(contents.author_photo)
      ? contents.author_photo[0]?.url
      : undefined,
  );

  return {
    id: banner.action_id || `redirect-${bannerIdentity(banner, headerText)}`,
    author: "System",
    authorAvatar,
    parts,
    timestamp: new Date(),
    messageType: "redirect",
    superchat: {
      amount: contents.inline_action_button?.text || "Redirect",
      color: "#ff9800",
    },
  };
}

/**
 * Synthesize a "Joining raid from [X]" note from a host-handoff banner,
 * or null for a plain redirect NOTIFY (e.g. community rules). There is no
 * dedicated YTNode for cross-stream hand-offs, so detection uses the
 * action button, author photo, and host/redirect keywords.
 */
export function parseHostHandoffBanner(
  banner: any,
  headerText?: string,
): ChatMessage | null {
  const contents = banner?.contents;
  if (!contents?.is?.(YTNodes.LiveChatBannerRedirect)) return null;

  const hasAuthorPhoto = Array.isArray(contents.author_photo) &&
    contents.author_photo.length > 0;
  const hasActionButton = Boolean(contents.inline_action_button);
  const bannerType =
    typeof banner.banner_type === "string" ? banner.banner_type.toLowerCase() : "";
  // Keep original casing for host-name extraction. Lowercase only for the scan.
  const rawCombined = [
    headerText ?? "",
    contents.banner_message?.toString?.() ?? "",
    banner.header?.text?.toString?.() ?? "",
  ].join(" ");
  const combinedText = rawCombined.toLowerCase();

  const keywordMatch = /host|raid|joined from|now hosting|hand ?off|redirect/.test(
    combinedText,
  );
  const bannerTypeMatch = bannerType.includes("redirect");

  const looksLikeHandoff =
    (hasAuthorPhoto && hasActionButton) || bannerTypeMatch || keywordMatch;
  if (!looksLikeHandoff) return null;

  // Host name: URL handle, then button text/tooltip, then the banner copy.
  const actionText = contents.inline_action_button?.text?.toString?.() || "";
  const actionTooltip =
    contents.inline_action_button?.accessibility_text?.toString?.() || "";
  const buttonUrl =
    typeof contents.inline_action_button?.url === "string"
      ? contents.inline_action_button.url
      : "";
  let hostName = "";
  if (buttonUrl) {
    const m = buttonUrl.match(/@([\w.-]+)/);
    if (m) hostName = m[1];
  }
  if (!hostName) {
    const m = actionText.match(/(?:join|view|watch|go to)\s+([^!,.?]+)/i);
    if (m) hostName = m[1].trim();
  }
  if (!hostName && actionTooltip) {
    hostName = actionTooltip.trim();
  }
  if (!hostName) {
    // Match both "hosting X" and "hosted by X".
    const m1 = rawCombined.match(/hosting\s+([\w.-]+)/i);
    const m2 = m1
      ? null
      : rawCombined.match(/hosted\s+(?:by\s+)?([\w.-]+)/i);
    const m = m1 ?? m2;
    if (m) hostName = m[1].trim();
  }
  if (!hostName) {
    hostName = "another channel";
  }

  const label =
    hostName === "another channel"
      ? "A new raid joined the chat"
      : `Joining raid from ${hostName}`;

  const authorAvatar = toHttpsUrl(
    Array.isArray(contents.author_photo)
      ? contents.author_photo[0]?.url
      : undefined,
  );

  return {
    id: `system-raidHost-${bannerIdentity(banner, headerText)}`,
    author: "System",
    authorChannelId: undefined,
    authorAvatar,
    badges: {},
    parts: [{ type: "text", text: label }],
    timestamp: new Date(),
    messageType: "raidHost",
    targetUsername: hostName,
    authorIsModerator: false,
    authorIsOwner: false,
    authorIsMember: false,
  };
}

// Session management

/** Look up an AutoMod hold by session key + message id. */
export function getAutomodItem(
  sessionKey: string,
  messageId: string,
): any | undefined {
  return activeLiveChats.get(sessionKey)?.automodItems.get(messageId);
}

/** Returns the raw AutoMod item and its authenticated InnerTube client. */
export function getAutomodTarget(
  sessionKey: string,
  messageId: string,
): { item: any; yt: any } | undefined {
  const session = activeLiveChats.get(sessionKey);
  if (!session) return undefined;
  const item = session.automodItems.get(messageId);
  if (!item) return undefined;
  return { item, yt: session.yt };
}

/** Marks a bridge timeout so the sidecar's generic removal note is skipped. */
export function markBridgeTimeout(
  sessionKey: string,
  channelId: string,
  ttlMs = 60_000,
): void {
  activeLiveChats
    .get(sessionKey)
    ?.bridgeTimeout.set(channelId, Date.now() + ttlMs);
}

export function clearBridgeTimeout(sessionKey: string, channelId: string): void {
  activeLiveChats.get(sessionKey)?.bridgeTimeout.delete(channelId);
}

/** Emits the "timed out for X" note when the bridge timeout succeeds. */
export function emitBridgeTimeoutNote(
  sessionKey: string,
  channelId: string,
  authorName: string | undefined,
  seconds: number,
): void {
  const session = activeLiveChats.get(sessionKey);
  if (!session) return;
  const systemMsg = createSystemTimeoutMessage(
    authorName,
    channelId,
    session.authorByChannel,
    seconds,
  );
  if (session.seenIds.has(systemMsg.id)) return;
  session.seenIds.add(systemMsg.id);
  session.messages.push(systemMsg);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    const removed = session.messages.shift()!;
    session.seenIds.delete(removed.id);
  }
  broadcast(session, "message", systemMsg, systemMsg.id);
}

/** Marks a bridge hide so the sidecar's generic removal note is skipped. */
export function markBridgeHide(
  sessionKey: string,
  channelId: string,
  ttlMs = 60_000,
): void {
  activeLiveChats
    .get(sessionKey)
    ?.bridgeHidden.set(channelId, Date.now() + ttlMs);
}

export function clearBridgeHide(sessionKey: string, channelId: string): void {
  activeLiveChats.get(sessionKey)?.bridgeHidden.delete(channelId);
}

/**
 * Emits the accurate "hidden from the channel" note when the bridge hide
 * succeeds. The sidecar's generic removal note is skipped via markBridgeHide.
 */
export function emitBridgeHiddenNote(
  sessionKey: string,
  channelId: string,
  authorName?: string,
): void {
  const session = activeLiveChats.get(sessionKey);
  if (!session) return;
  const systemMsg = createSystemRemovalMessage(
    authorName,
    channelId,
    session.authorByChannel,
    "hidden",
  );
  if (session.seenIds.has(systemMsg.id)) return;
  session.seenIds.add(systemMsg.id);
  session.messages.push(systemMsg);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    const removed = session.messages.shift()!;
    session.seenIds.delete(removed.id);
  }
  broadcast(session, "message", systemMsg, systemMsg.id);
}

function reapIdleSessions() {
  const nowMs = Date.now();
  for (const [key, session] of activeLiveChats) {
    if (nowMs - session.lastUpdate > MAX_IDLE_MS) {
      clearChatRestart(session, key);
      for (const client of session.clients.values()) {
        try {
          client.controller.close();
        } catch {}
      }
      try {
        session.chat?.stop();
      } catch {}
      activeLiveChats.delete(key);
      console.log("[YouTube Chat] Reaped idle session for", key);
    }
  }
}

async function ensureChatSession(
  videoId: string,
  sessionKey: string,
  auth: YouTubeAuthIdentity,
): Promise<ChatSession> {
  let session = activeLiveChats.get(sessionKey);
  if (session) {
    session.lastUpdate = Date.now();
    return session;
  }

  const blockedUntil = blockedChatFailures.get(sessionKey);
  if (blockedUntil && blockedUntil > Date.now()) {
    throw new Error("BLOCKED");
  }
  if (blockedUntil) blockedChatFailures.delete(sessionKey);

  // Skip retries for cached terminal errors (unavailable, private, ...).
  const playability = playabilityErrors.get(videoId);
  if (playability && playability.until > Date.now()) {
    throw new Error(`PLAYABILITY: ${playability.message}`);
  }
  if (playability) playabilityErrors.delete(videoId);

  if (activeLiveChats.size >= MAX_ACTIVE_SESSIONS) {
    let oldestKey = "";
    let oldestTime = Infinity;
    for (const [key, s] of activeLiveChats) {
      if (s.lastUpdate < oldestTime) {
        oldestTime = s.lastUpdate;
        oldestKey = key;
      }
    }
    if (oldestKey) {
      const old = activeLiveChats.get(oldestKey)!;
      for (const c of old.clients.values()) {
        try {
          c.controller.close();
        } catch {}
      }
      try {
        old.chat?.stop();
      } catch {}
      activeLiveChats.delete(oldestKey);
    }
  }

  const messages: ChatMessage[] = [];
  const seenIds = new Set<string>();
  const authorByChannel = new Map<string, string>();
  /**
   * Session-scoped dedupe sets, freed when the session is reaped.
   */
  const recentRemovals = new Set<string>();
  const recentHostHandoffs = new Set<string>();
  /**
   * Sticky set of message ids that have been marked deleted (by a moderator
   * or by the author). Survives the FIFO shift of the bounded `messages`
   * buffer, so a deleted message is never re-broadcast if InnerTube
   * re-publishes it after the buffer has cycled past it.
   */
  const deletedIds = new Map<string, string>();

  // Chat actions for authenticated viewers use the TV client: YouTube rejects
  // OAuth on the WEB client now. Metadata and the initial continuation stay on
  // the anonymous WEB client, whose continuation the TV client can poll.
  let innertubeClient: any;
  if (auth.authenticated) {
    const tokens: YouTubeAuthTokens = {
      accessToken: auth.accessToken || "",
      refreshToken: auth.refreshToken,
      expiresAt: Date.now() + 3600_000,
    };
    const { yt } = await createAuthenticatedInnertube(tokens, {
      throttleNamespace: auth.authKey,
      clientType: "TVHTML5",
    });
    innertubeClient = yt;
  } else {
    innertubeClient = await getInnertube();
  }

  // Register before start() so replay events can record AutoMod holds.
  session = {
    key: sessionKey,
    authKey: auth.authKey,
    authenticated: auth.authenticated,
    yt: innertubeClient,
    chat: null,
    messages,
    seenIds,
    authorByChannel,
    recentRemovals,
    recentHostHandoffs,
    deletedIds,
    automodItems: new Map<string, any>(),
    bridgeHidden: new Map<string, number>(),
    bridgeTimeout: new Map<string, number>(),
    clients: new Map<string, SSEClient>(),
    lastUpdate: Date.now(),
    destroyTimer: null,
    restartTimer: null,
    teardownTimer: null,
    degrading: false,
    ready: Promise.resolve(),
  };
  const sessionRef = session;
  activeLiveChats.set(sessionKey, sessionRef);

  const parse = (item: any): ChatMessage | null => {
    const msg = parseChatItem(
      item,
      sessionRef.authenticated ? sessionRef.automodItems : undefined,
    );
    // AutoMod holds are moderator-only. Never surface them on anonymous sessions.
    if (msg?.messageType === "automod" && !sessionRef.authenticated) {
      console.debug(
        "[YouTube Chat] Dropping AutoMod hold on an unauthenticated session",
      );
      sessionRef.automodItems.delete(msg.id);
      return null;
    }
    return msg;
  };

  // Track channelId -> display name so removal notes can name the author.
  const indexAuthor = (msg: ChatMessage) => {
    if (msg.authorChannelId && msg.author) {
      authorByChannel.set(msg.authorChannelId, msg.author);
    }
  };

  /**
   * Handles a replacement that is itself an AutoMod hold (e.g. after another
   * moderator resolves/claims it). Returns true when handled.
   */
  const applyAutoModReplacement = (
    targetId: string | undefined,
    replacement: any,
  ): boolean => {
    if (!targetId || !replacement) return false;

    const next = parse(replacement);
    if (!next || next.messageType !== "automod") return false;

    if (next.id !== targetId) {
      sessionRef.automodItems.delete(targetId);
      deletedIds.delete(targetId);
      const oldIdx = messages.findIndex((m) => m.id === targetId);
      if (oldIdx !== -1) {
        messages.splice(oldIdx, 1);
        seenIds.delete(targetId);
      }
    }

    deletedIds.delete(next.id);
    const idx = messages.findIndex((m) => m.id === next.id);
    if (idx !== -1) {
      messages[idx] = next;
    } else {
      seenIds.add(next.id);
      messages.push(next);
      if (messages.length > MAX_SESSION_MESSAGES) {
        const removed = messages.shift()!;
        seenIds.delete(removed.id);
        sessionRef.automodItems.delete(removed.id);
        deletedIds.delete(removed.id);
      }
    }

    // Replace by id (and old id) instead of appending a duplicate.
    broadcast(
      sessionRef,
      "update",
      { message: next, previousId: targetId },
      next.id,
    );
    indexAuthor(next);
    return true;
  };

  /**
   * Emit a "X was removed from the chat" note for any moderator removal,
   * deduped by `(actionKind, channelId)` so replays don't spam chat.
   */
  const emitRemovalSystemMessage = (
    channelId: string | undefined,
    authorName: string | undefined,
    actionKind: "removed" | "deleted",
  ) => {
    if (!channelId) return;
    const bridgeHideUntil = sessionRef.bridgeHidden.get(channelId);
    if (bridgeHideUntil !== undefined && Date.now() < bridgeHideUntil) {
      // The bridge already emitted the accurate "hidden from the channel" note.
      return;
    }
    const bridgeTimeoutUntil = sessionRef.bridgeTimeout.get(channelId);
    if (bridgeTimeoutUntil !== undefined && Date.now() < bridgeTimeoutUntil) {
      // The bridge already emitted the timeout note.
      return;
    }
    const dedupeKey = `${actionKind}:${channelId}`;
    if (!shouldEmitRemovalNote(sessionKey, actionKind, channelId)) return;
    if (!shouldEmitSystemNote(recentRemovals, dedupeKey)) return;

    const systemMsg = createSystemRemovalMessage(
      authorName,
      channelId,
      authorByChannel,
      actionKind,
    );
    if (!seenIds.has(systemMsg.id)) {
      seenIds.add(systemMsg.id);
      messages.push(systemMsg);
      if (messages.length > MAX_SESSION_MESSAGES) {
        const removed = messages.shift()!;
        seenIds.delete(removed.id);
      }
    }
    broadcast(session!, "message", systemMsg, systemMsg.id);
  };

  /**
   * Emit a "Joining raid from [X]" note for host-handoff banners, deduped
   * by `(targetUsername, action_id)` so replays don't spam chat.
   */
  const emitHostHandoffSystemMessage = (
    banner: any,
    systemMsg: ChatMessage,
    headerText?: string,
  ): boolean => {
    const identity = bannerIdentity(banner, headerText);
    const dedupeKey = `${systemMsg.targetUsername || "host"}:${identity}`;
    if (!claimBannerEvent(sessionKey, `host:${identity}`)) return false;
    if (!shouldEmitSystemNote(recentHostHandoffs, dedupeKey)) return false;

    if (!seenIds.has(systemMsg.id)) {
      seenIds.add(systemMsg.id);
      messages.push(systemMsg);
      if (messages.length > MAX_SESSION_MESSAGES) {
        const removed = messages.shift()!;
        seenIds.delete(removed.id);
      }
    }
    broadcast(session!, "message", systemMsg, systemMsg.id);
    return true;
  };

  // ── startChat(): build, wire, and start the LiveChat for this video. ──
  // The chat.on(...) handlers below belong to this closure. Starting a chat
  // is just calling it again. That lets a transient block reconnect in
  // place. The message buffer, dedupe sets, and SSE clients all survive by
  // reusing the same session state.
  const startChat = async (): Promise<{ chat: any; ready: Promise<void> }> => {
    console.log(
      `[YouTube Chat] Starting chat for ${videoId}, authenticated=${sessionRef.authenticated}, client=${sessionRef.authenticated ? "TVHTML5" : "WEB"}`,
    );
    // The initial continuation is minted by the anonymous WEB client. Only the
    // TV client accepts OAuth for live chat, so authenticated sessions poll the
    // WEB continuation with the TV client's actions.
    const infoYt = sessionRef.authenticated ? await getInnertube() : sessionRef.yt;
    let info;
    try {
      info = await infoYt.getInfo(videoId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isPlayabilityError(msg)) {
        playabilityErrors.set(videoId, {
          message: msg,
          until: Date.now() + PLAYABILITY_ERROR_COOLDOWN_MS,
        });
      }
      throw err;
    }
    if (!info.livechat) {
      throw new Error("Live Chat is not available");
    }
    // The TV client returns no header, so the usual "viewer:" log never runs.
    // Probe once so a rejected OAuth token is visible.
    if (
      sessionRef.authenticated &&
      typeof sessionRef.yt.actions?.execute === "function"
    ) {
      try {
        const probe = await sessionRef.yt.actions.execute(
          "live_chat/get_live_chat",
          { continuation: info.livechat.continuation, parse: true },
        );
        const viewerName = probe.continuation_contents?.viewer_name;
        if (viewerName) sessionRef.viewerName = String(viewerName);
        console.log(
          "[YouTube Chat] TV auth probe, viewer:",
          JSON.stringify(probe.continuation_contents?.viewer_name),
        );
      } catch (err) {
        console.warn(
          "[YouTube Chat] TV auth probe failed:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }
    // The TV client's feed selector is missing from its response. Mint the
    // "Live chat" (all messages) continuation on the WEB client first, so
    // AutoMod holds are not hidden by the default Top chat filter.
    let startContinuation = info.livechat.continuation;
    if (
      sessionRef.authenticated &&
      typeof infoYt.actions?.execute === "function"
    ) {
      try {
        const header = await infoYt.actions.execute(
          "live_chat/get_live_chat",
          { continuation: info.livechat.continuation, parse: true },
        );
        const items =
          header.continuation_contents?.header?.view_selector?.sub_menu_items;
        if (Array.isArray(items)) {
          const liveItem =
            items.find(
              (item: any) =>
                !item.selected && /live chat/i.test(String(item.title ?? "")),
            ) ?? items[1];
          if (liveItem?.continuation) {
            startContinuation = liveItem.continuation;
            console.log(
              "[YouTube Chat] Using the all-messages feed for AutoMod holds",
            );
          }
        }
      } catch (err) {
        console.warn(
          "[YouTube Chat] Could not resolve the all-messages feed:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }
    const chat = sessionRef.authenticated
      ? new (YT as any).LiveChat({
          basic_info: info.basic_info,
          livechat: { ...info.livechat, continuation: startContinuation },
          actions: sessionRef.yt.actions,
        })
      : info.getLiveChat();

    let resolveReady: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    let readyResolved = false;
    const markReady = () => {
      if (readyResolved) return;
      readyResolved = true;
      resolveReady();
    };
    sessionRef.chat = chat;
    sessionRef.ready = ready;

  chat.on("start", (initialData: any) => {
    if (initialData?.viewer_name) {
      sessionRef.viewerName = String(initialData.viewer_name);
    }
    console.log(
      `[YouTube Chat] Live chat started for video ${videoId}, viewer: ${initialData?.viewer_name || "Guest"}`,
    );
    // AutoMod holds are moderator-only, and the default Top chat filter hides
    // potential-spam messages. Switch authenticated sessions to the
    // all-messages feed before the next poll so holds are not filtered out.
    if (sessionRef.authenticated) applyLiveChatFilter(chat, initialData);
    // AutoMod holds are only delivered when the live chat itself is authenticated.
    // A viewer-token session that starts as Guest cannot see them.
    if (sessionRef.authenticated && !initialData?.viewer_name) {
      console.warn(
        "[YouTube Chat] Viewer token did not authenticate the live chat. AutoMod holds require a valid moderator sign-in.",
      );
    }
    if (initialData?.actions) {
      for (const action of initialData.actions) {
        if (!action?.is) continue;
        if (action.is(YTNodes.AddChatItemAction)) {
          const item = action.as(YTNodes.AddChatItemAction)?.item;
          if (!item) continue;
          const msg = parse(item);
          if (!msg) continue;
          if (deletedIds.has(msg.id)) {
            broadcast(session!, "delete", {
              messageId: msg.id,
              deletedByText: deletedIds.get(msg.id),
            });
            continue;
          }
          const deletedByText = detectDeletedReplacementText(item);
          if (deletedByText) {
            deletedIds.set(msg.id, deletedByText);
            broadcast(session!, "delete", {
              messageId: msg.id,
              deletedByText,
            });
            continue;
          }
          if (!seenIds.has(msg.id)) {
            seenIds.add(msg.id);
            messages.push(msg);
            indexAuthor(msg);
            if (messages.length > MAX_SESSION_MESSAGES) {
              const removed = messages.shift()!;
              seenIds.delete(removed.id);
            }
          }
          continue;
        }
        if (action.is(YTNodes.MarkChatItemAsDeletedAction)) {
          const targetId = action.target_item_id;
          if (!targetId) continue;
          const text = extractDeletedByText(action.deleted_state_message);
          const deletedByText = text ?? "Message deleted by a moderator";
          deletedIds.set(targetId, deletedByText);
          const idx = messages.findIndex((m) => m.id === targetId);
          if (idx !== -1) {
            messages[idx] = { ...messages[idx], isDeleted: true, deletedByText };
          }
          broadcast(session!, "delete", {
            messageId: targetId,
            deletedByText: text,
          });
          continue;
        }
        if (action.is(YTNodes.MarkChatItemsByAuthorAsDeletedAction)) {
          const channelId = action.external_channel_id;
          if (!channelId) continue;
          const text = extractDeletedByText(action.deleted_state_message);
          const deletedByText = text ?? "Message deleted by a moderator";
          for (const m of messages) {
            if (m.authorChannelId !== channelId) continue;
            deletedIds.set(m.id, deletedByText);
            messages[messages.indexOf(m)] = { ...m, isDeleted: true, deletedByText };
            broadcast(session!, "delete", { messageId: m.id, deletedByText });
          }
          // Skip system note during start replay: prevents re-emit on session recreation.
          continue;
        }
        if (action.is(YTNodes.RemoveChatItemByAuthorAction)) {
          const channelId = action.external_channel_id;
          if (!channelId) continue;
          for (const m of messages) {
            if (m.authorChannelId !== channelId) continue;
            deletedIds.set(m.id, "Message removed");
            messages[messages.indexOf(m)] = { ...m, isDeleted: true, deletedByText: "Message removed" };
            broadcast(session!, "delete", { messageId: m.id, deletedByText: "Message removed" });
          }
          // Skip system note during start replay: prevents re-emit on session recreation.
          continue;
        }
        if (action.is(YTNodes.RemoveChatItemAction)) {
          const targetId = action.target_item_id;
          if (!targetId) continue;
          const text = "Message removed";
          const existingText = deletedIds.get(targetId);
          const resolvedText = existingText ?? text;
          deletedIds.set(targetId, resolvedText);
          const idx = messages.findIndex((m) => m.id === targetId);
          if (idx !== -1) {
            messages[idx] = { ...messages[idx], isDeleted: true, deletedByText: resolvedText };
          }
          broadcast(session!, "delete", { messageId: targetId, deletedByText: resolvedText });
          continue;
        }
        if (action.is(YTNodes.ReplaceChatItemAction)) {
          const targetId = action.target_item_id;
          const replacement = action.replacement_item;
          if (!targetId || !replacement) continue;
          if (applyAutoModReplacement(targetId, replacement)) continue;
          const text = detectDeletedReplacementText(replacement);
          if (text) {
            deletedIds.set(targetId, text);
            const idx = messages.findIndex((m) => m.id === targetId);
            if (idx !== -1) {
              messages[idx] = { ...messages[idx], isDeleted: true, deletedByText: text };
            }
            broadcast(session!, "delete", {
              messageId: targetId,
              deletedByText: text,
            });
          }
          continue;
        }
        if (action.is(YTNodes.AddBannerToLiveChatCommand)) {
          const banner = action.banner;
          if (!banner) continue;
          const headerText = banner.header?.text?.toString();
          const identity = bannerIdentity(banner, headerText);
          const msg = parseBannerRedirect(banner, headerText);
          if (!msg) continue;
          if (!claimBannerEvent(sessionKey, `redirect:${identity}`)) continue;
          if (!seenIds.has(msg.id)) {
            seenIds.add(msg.id);
            messages.push(msg);
            indexAuthor(msg);
            if (messages.length > MAX_SESSION_MESSAGES) {
              const removed = messages.shift()!;
              seenIds.delete(removed.id);
            }
          }
          // Skip host-handoff note during start replay: prevents re-emit on session recreation.
          continue;
        }
      }
    }
    // On a session reconnect, the start replay carries messages posted
    // while the connection was down. Resync existing clients so the gap
    // isn't lost (the client merges + de-dupes by message id).
    if (session && session.clients.size > 0) {
      broadcast(session, "connected", {
        messages: session.messages,
        count: session.messages.length,
      });
    }
    markReady();
  });

  chat.on("chat-update", (action: any) => {
    // The TV client's first response has no header, so `start` never fires.
    // Resolve readiness on the first update so SSE clients are not stuck
    // waiting for the start timeout.
    markReady();
    if (!action?.is) return;
    try {
      if (action.is(YTNodes.AddChatItemAction)) {
        const item = action.as(YTNodes.AddChatItemAction)?.item;
        if (!item) return;
        const msg = parse(item);
        if (!msg) return;
        if (deletedIds.has(msg.id)) {
          // Re-published after a delete. Don't re-broadcast. If any client
          // missed the original delete, send one now so they stay in sync.
          broadcast(session!, "delete", {
            messageId: msg.id,
            deletedByText: deletedIds.get(msg.id),
          });
          return;
        }
        // InnerTube sometimes delivers a deleted message as a fresh
        // LiveChatTextMessage whose `message` text is the "deleted by"
        // placeholder and whose `author` is the moderator. Detect that
        // shape and treat it as a delete event so the client tombstone
        // sticks.
        const deletedByText = detectDeletedReplacementText(item);
        if (deletedByText) {
          deletedIds.set(msg.id, deletedByText);
          const idx = messages.findIndex((m) => m.id === msg.id);
          if (idx !== -1) {
            messages[idx] = { ...messages[idx], isDeleted: true, deletedByText };
          }
          broadcast(session!, "delete", { messageId: msg.id, deletedByText });
          return;
        }
        if (!seenIds.has(msg.id)) {
          seenIds.add(msg.id);
          messages.push(msg);
          indexAuthor(msg);
          if (messages.length > MAX_SESSION_MESSAGES) {
            const removed = messages.shift()!;
            seenIds.delete(removed.id);
            // The shifted message is still in deletedIds if it was
            // marked deleted. Leave the sticky entry in place.
          }
          broadcast(session!, "message", msg, msg.id);
        }
        return;
      }
      if (action.is(YTNodes.RemoveChatItemAction)) {
        // No deleted_state_message here, so the deletion source is unknown.
        // Prefer a label that the moderation endpoint already recorded.
        const targetId = action.target_item_id;
        if (!targetId) return;
        const text = "Message removed";
        const existingText = deletedIds.get(targetId);
        const resolvedText = existingText ?? text;
        deletedIds.set(targetId, resolvedText);
        const idx = messages.findIndex((m) => m.id === targetId);
        if (idx !== -1) {
          messages[idx] = { ...messages[idx], isDeleted: true, deletedByText: resolvedText };
        }
        broadcast(session!, "delete", { messageId: targetId, deletedByText: resolvedText });
        return;
      }
      if (action.is(YTNodes.MarkChatItemAsDeletedAction)) {
        const targetId = action.target_item_id;
        if (!targetId) return;
        const text = extractDeletedByText(action.deleted_state_message);
        deletedIds.set(targetId, text ?? "Message deleted by a moderator");
        const idx = messages.findIndex((m) => m.id === targetId);
        if (idx !== -1) {
          messages[idx] = {
            ...messages[idx],
            isDeleted: true,
            deletedByText: text,
          };
        }
        broadcast(session!, "delete", {
          messageId: targetId,
          deletedByText: text,
        });
        return;
      }
      if (action.is(YTNodes.MarkChatItemsByAuthorAsDeletedAction)) {
        const channelId = action.external_channel_id;
        if (!channelId) return;
        const text = extractDeletedByText(action.deleted_state_message);
        const deletedByText = text ?? "Message deleted by a moderator";
        for (const m of messages) {
          if (m.authorChannelId !== channelId) continue;
          deletedIds.set(m.id, deletedByText);
          const idx = messages.indexOf(m);
          if (idx !== -1) {
            messages[idx] = { ...m, isDeleted: true, deletedByText };
          }
          broadcast(session!, "delete", { messageId: m.id, deletedByText });
        }
        emitRemovalSystemMessage(channelId, undefined, "deleted");
        return;
      }
      if (action.is(YTNodes.RemoveChatItemByAuthorAction)) {
        // Ban/timeout: wipe all of the author's messages and announce it so
        // viewers who can't see deletions directly still know it happened.
        const channelId = action.external_channel_id;
        if (!channelId) return;
        for (const m of messages) {
          if (m.authorChannelId !== channelId) continue;
          deletedIds.set(m.id, "Message removed");
          const idx = messages.indexOf(m);
          if (idx !== -1) {
            messages[idx] = { ...m, isDeleted: true, deletedByText: "Message removed" };
          }
          broadcast(session!, "delete", { messageId: m.id, deletedByText: "Message removed" });
        }
        emitRemovalSystemMessage(channelId, undefined, "removed");
        return;
      }
      if (action.is(YTNodes.ReplaceChatItemAction)) {
        const targetId = action.target_item_id;
        const replacement = action.replacement_item;
        if (!targetId || !replacement) return;
        if (applyAutoModReplacement(targetId, replacement)) return;
        const text = detectDeletedReplacementText(replacement);
        if (text) {
          deletedIds.set(targetId, text);
          const idx = messages.findIndex((m) => m.id === targetId);
          if (idx !== -1) {
            messages[idx] = { ...messages[idx], isDeleted: true, deletedByText: text };
          }
          broadcast(session!, "delete", { messageId: targetId, deletedByText: text });
        }
        return;
      }
      if (action.is(YTNodes.AddBannerToLiveChatCommand)) {
        const banner = action.banner;
        if (!banner) return;
        const headerText = banner.header?.text?.toString();
        const identity = bannerIdentity(banner, headerText);
        const msg = parseBannerRedirect(banner, headerText);
        if (!msg) return;
        if (claimBannerEvent(sessionKey, `redirect:${identity}`)) {
          if (!seenIds.has(msg.id)) {
            seenIds.add(msg.id);
            messages.push(msg);
            if (messages.length > MAX_SESSION_MESSAGES) {
              const removed = messages.shift()!;
              seenIds.delete(removed.id);
            }
            broadcast(session!, "message", msg, msg.id);
          }
        }
        // Emit a dedicated "RAID HOST" note after the redirect banner line.
        const hostHandoff = parseHostHandoffBanner(banner, headerText);
        if (hostHandoff) {
          emitHostHandoffSystemMessage(banner, hostHandoff, headerText);
        }
        return;
      }
      // Log unhandled action types to help discover new YouTube chat actions
      console.debug(
        "[YouTube Chat] Unhandled chat-update action type:",
        action.type || action.constructor?.name || "unknown",
      );
    } catch (e) {
      console.warn(
        "[YouTube Chat] Failed to parse chat-update action:",
        e instanceof Error ? e.message : String(e),
      );
    }
  });

  chat.on("end", () => {
    try {
      chat.stop();
    } catch {}
    const s = activeLiveChats.get(sessionKey);
    // Ignore events from a LiveChat that was already replaced on reconnect.
    if (!s || s.chat !== chat) return;
    // Ending the chat during a guest rebuild is not a stream end.
    if (s.degrading) return;
    // A transient block surfaces as an error followed by a synthetic "end"
    // the error handler is reconnecting this session in place, so the
    // teardown below must not run.
    if (transientChatFailures.has(sessionKey)) return;
    console.log(`[YouTube Chat] Live stream ended for video ${videoId}`);
    clearChatRestart(s, sessionKey);
    if (s) {
      for (const c of s.clients.values()) {
        try {
          c.controller.enqueue(
            sseEvent(JSON.stringify({ reason: "ended" }), "end"),
          );
        } catch {}
        try {
          c.controller.close();
        } catch {}
      }
      activeLiveChats.delete(sessionKey);
    }
  });

  chat.on("error", (err: any) => {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("YouTube LiveChat error:", errMsg);
    const body = errorBodySnippet(err);
    if (body) console.error("[YouTube Chat] Response body:", body);

    const s = activeLiveChats.get(sessionKey);
    // Ignore events from a LiveChat that was already replaced on reconnect.
    if (!s || s.chat !== chat) return;
    // Errors from the chat being torn down for a guest rebuild are expected.
    if (s.degrading) return;

    if (errMsg.includes("403")) {
      blockedChatFailures.set(sessionKey, Date.now() + CHAT_FAILURE_COOLDOWN_MS);
      console.error(
        "[YouTube Chat] Blocked for",
        videoId,
        "- cleaning up session (Innertube left intact for other videos)",
      );
      clearChatRestart(s, sessionKey);
      for (const c of s.clients.values()) {
        try {
          c.controller.enqueue(
            sseEvent(
              JSON.stringify({ error: "YouTube blocked this request" }),
              "error",
            ),
          );
        } catch {}
        try {
          c.controller.close();
        } catch {}
      }
      try {
        chat.stop();
      } catch {}
      activeLiveChats.delete(sessionKey);
      return;
    }

    // Transient block (proxy 503 / bot check): reconnect in place with
    // backoff instead of tearing the session down. The SSE stream stays
    // open. Tell connected clients so they can surface a status.
    if (isTransientChatBlock(errMsg)) {
      for (const c of s.clients.values()) {
        try {
          c.controller.enqueue(
            sseEvent(JSON.stringify({ status: "reconnecting" }), "notice"),
          );
        } catch {}
      }
      armTransientReconnect();
      return;
    }

    // Non-transient error. An authenticated chat is rebuilt as a guest so a
    // rejected viewer token doesn't end the stream. Otherwise wait 30s, then
    // clean up. A later transient error cancels that wait (see
    // armTransientReconnect).
    const scheduleTeardown = () => {
      clearChatRestart(s, sessionKey);
      s.teardownTimer = setTimeout(() => {
        s.teardownTimer = null;
        const current = activeLiveChats.get(sessionKey);
        if (current && current.chat === chat) {
          for (const c of current.clients.values()) {
            try {
              c.controller.enqueue(
                sseEvent(
                  JSON.stringify({ error: chatLostMessage(errMsg) }),
                  "error",
                ),
              );
            } catch {}
            try {
              c.controller.close();
            } catch {}
          }
          try {
            chat.stop();
          } catch {}
          activeLiveChats.delete(sessionKey);
        }
      }, 30000);
    };

    if (shouldDegradeToAnonymous(s.authenticated, errMsg)) {
      void degradeToAnonymous(s, sessionKey, videoId, errMsg).then((ok) => {
        if (!ok) scheduleTeardown();
      });
      return;
    }
    scheduleTeardown();
  });

    console.log(`[YouTube Chat] Starting live chat for video ${videoId}`);
    chat.start();

    return { chat, ready };
  };
  // ── end startChat() ─────────────────────────────────────────────────

  /**
   * Reconnect planner for transient blocks (proxy 503 / bot checks). The
   * block usually clears quickly, so back off and rebuild only the
   * LiveChat, keeping SSE clients and buffered history intact.
   */
  const armTransientReconnect = () => {
    const s = session;
    if (!s) return;
    if (activeLiveChats.get(sessionKey) !== s) return;
    // The stream is recoverable, so a teardown queued by an earlier error
    // must not fire during the backoff.
    if (s.teardownTimer) {
      clearTimeout(s.teardownTimer);
      s.teardownTimer = null;
    }
    // A reconnect is already scheduled for this episode. Hold until it
    // runs (or fails there and escalates).
    if (s.restartTimer) return;

    const attempt = (transientChatFailures.get(sessionKey)?.attempt ?? 0) + 1;
    if (attempt > TRANSIENT_BLOCK_MAX_ATTEMPTS) {
      console.error(
        `[YouTube Chat] Giving up on reconnecting ${videoId} after ${TRANSIENT_BLOCK_MAX_ATTEMPTS} attempts`,
      );
      clearChatRestart(s, sessionKey);
      for (const c of s.clients.values()) {
        try {
          c.controller.enqueue(
            sseEvent(
              JSON.stringify({
                error: "YouTube chat temporarily unavailable",
              }),
              "error",
            ),
          );
        } catch {}
        try {
          c.controller.close();
        } catch {}
      }
      try {
        s.chat?.stop();
      } catch {}
      activeLiveChats.delete(sessionKey);
      return;
    }

    const backoff = Math.min(
      TRANSIENT_BLOCK_BASE_MS * 2 ** (attempt - 1),
      TRANSIENT_BLOCK_MAX_MS,
    );
    transientChatFailures.set(sessionKey, {
      until: Date.now() + backoff,
      attempt,
    });
    console.warn(
      `[YouTube Chat] Transient block for ${videoId}: reconnecting in ${Math.round(backoff / 1000)}s (attempt ${attempt}/${TRANSIENT_BLOCK_MAX_ATTEMPTS})`,
    );

    s.restartTimer = setTimeout(() => {
      s.restartTimer = null;
      void (async () => {
        if (activeLiveChats.get(sessionKey) !== s) return;
        // No viewers left to serve. Let the session idle out and be reaped.
        if (s.clients.size === 0) {
          transientChatFailures.delete(sessionKey);
          return;
        }
        try {
          const oldChat = s.chat;
          const { chat: nextChat, ready: nextReady } = await startChat();
          try {
            oldChat?.stop();
          } catch {}
          s.chat = nextChat;
          s.ready = nextReady;
          s.lastUpdate = Date.now();
          transientChatFailures.delete(sessionKey);
          console.log(
            `[YouTube Chat] Reconnected live chat for video ${videoId}`,
          );
          // Let connected clients know the chat is back (they then get the
          // "connected" resync once the new connection's start replay lands).
          broadcast(s, "notice", { status: "reconnected" });
        } catch (err2) {
          const msg2 = err2 instanceof Error ? err2.message : String(err2);
          if (isPlayabilityError(msg2)) {
            // The stream ended while we were retrying, so this is a real teardown.
            console.warn(
              `[YouTube Chat] Stream ${videoId} ended during reconnect: ${msg2}`,
            );
            clearChatRestart(s, sessionKey);
            for (const c of s.clients.values()) {
              try {
                c.controller.enqueue(
                  sseEvent(JSON.stringify({ reason: "ended" }), "end"),
                );
              } catch {}
              try {
                c.controller.close();
              } catch {}
            }
            try {
              s.chat?.stop();
            } catch {}
            if (activeLiveChats.get(sessionKey) === s) {
              activeLiveChats.delete(sessionKey);
            }
            return;
          }
          // Still blocked. Escalate to the next backoff step.
          armTransientReconnect();
        }
      })();
    }, backoff);
  };

  /**
   * Rebuilds an authenticated chat on the guest client after a non-transient
   * error, keeping the SSE clients and message buffer. Returns false if the
   * guest client or the new chat can't start, so the caller tears down.
   */
  const degradeToAnonymous = async (
    s: ChatSession,
    key: string,
    vid: string,
    reason: string,
  ): Promise<boolean> => {
    if (!s.authenticated || s.degrading) return false;
    if (activeLiveChats.get(key) !== s) return false;
    s.degrading = true;
    try {
      const guestYt = await getInnertube();
      clearChatRestart(s, key);
      try {
        s.chat?.stop();
      } catch {}
      // Holds from the viewer's session can't be approved through the guest
      // client, so drop them rather than offer buttons that will fail.
      s.automodItems.clear();
      s.yt = guestYt;
      s.authenticated = false;
      await startChat();
      s.lastUpdate = Date.now();
      console.warn(
        `[YouTube Chat] Authenticated chat for ${vid} failed (${chatLostMessage(reason)}); continuing as a guest`,
      );
      broadcast(s, "notice", { status: "reconnected" });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(
        `[YouTube Chat] Guest fallback failed for ${vid}:`,
        msg,
      );
      return false;
    } finally {
      s.degrading = false;
    }
  };

  try {
    await startChat();
  } catch (err) {
    try {
      sessionRef.chat?.stop();
    } catch {}
    activeLiveChats.delete(sessionKey);
    throw err;
  }

  return sessionRef;
}

// SSE endpoint
export const GET: APIRoute = async ({ request, url, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse();

  const clientAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (!checkRateLimit(`${clientAddress}:youtube-stream-chat`, 60, 60_000)) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60" },
    });
  }

  const videoId = url.searchParams.get("videoId");
  if (!videoId) {
    return new Response(
      JSON.stringify({ error: "videoId query parameter is required" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }
  if (!/^[\w-]{11}$/.test(videoId)) {
    return new Response(JSON.stringify({ error: "Invalid videoId" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  reapIdleSessions();

  // The auth cookie selects this viewer's session (and its AutoMod holds).
  const auth = getYouTubeAuthIdentity(cookies);
  const sessionKey = getYouTubeSessionKey(videoId, auth.authKey);

  let session: ChatSession;
  try {
    session = await ensureChatSession(videoId, sessionKey, auth);
  } catch (err: any) {
    const rawMsg = err instanceof Error ? err.message : String(err);

    // A rejected token shouldn't take read-only chat down. Retry as anonymous.
    if (auth.authenticated && shouldFallbackToAnonymous(rawMsg)) {
      console.warn(
        `[YouTube Chat] Authenticated setup failed for ${videoId}; falling back to the anonymous session:`,
        rawMsg,
      );
      try {
        // Join the shared guest session under its own key so a cooldown on
        // the authenticated session can't keep this viewer blocked.
        session = await ensureChatSession(
          videoId,
          getYouTubeSessionKey(videoId, "anon"),
          { authKey: "anon", authenticated: false },
        );
      } catch (fallbackErr) {
        return chatSetupErrorResponse(fallbackErr, videoId);
      }
    } else {
      return chatSetupErrorResponse(err, videoId);
    }
  }

  const clientId = `${videoId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

  let heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const client: SSEClient = {
        id: clientId,
        controller,
        lastMessageId: null,
        connectedAt: Date.now(),
      };
      session.clients.set(clientId, client);
      session.lastUpdate = Date.now();

      // Cancel pending destroy if a new client arrived during grace period
      if (session.destroyTimer) {
        clearTimeout(session.destroyTimer);
        session.destroyTimer = null;
      }

      try {
        await Promise.race([
          session.ready,
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error("start timeout")), 10000),
          ),
        ]);
      } catch {
        // If start event never fires or times out, proceed with whatever messages we have
      }

      if (session.messages.length > 0) {
        controller.enqueue(
          sseEvent(
            JSON.stringify({
              messages: session.messages,
              count: session.messages.length,
            }),
            "connected",
          ),
        );
      } else {
        controller.enqueue(
          sseEvent(JSON.stringify({ messages: [], count: 0 }), "connected"),
        );
      }

      // Heartbeat every 15s to keep proxies/CDN from closing idle HTTP/2 streams
      heartbeatInterval = setInterval(() => {
        try {
          controller.enqueue(
            sseEvent(JSON.stringify({ ping: true }), "heartbeat"),
          );
        } catch {
          // Stream already closed
          if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
          }
        }
      }, 15000);

      console.log(
        `[YouTube Chat] SSE client connected: ${clientId} (${session.clients.size} total for ${videoId})`,
      );
    },
    cancel() {
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      session.clients.delete(clientId);
      session.lastUpdate = Date.now();
      console.log(
        `[YouTube Chat] SSE client disconnected: ${clientId} (${session.clients.size} remaining for ${videoId})`,
      );

      if (session.clients.size === 0) {
        console.log(
          `[YouTube Chat] No clients left for ${videoId}: grace period ${SESSION_GRACE_PERIOD_MS / 1000}s`,
        );
        session.destroyTimer = setTimeout(() => {
          const s = activeLiveChats.get(session.key);
          if (s && s.clients.size === 0) {
            console.log(
              `[YouTube Chat] Grace period expired for ${videoId}: stopping chat session`,
            );
            try {
              s.chat?.stop();
            } catch {}
            activeLiveChats.delete(session.key);
          }
        }, SESSION_GRACE_PERIOD_MS);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
};

function parseGiftPurchaseAnnouncement(msg: any): ChatMessage {
  const giftCount = msg.gift_memberships?.count || msg.gift_count || 1;
  const amount =
    msg.purchase_amount?.toString() ||
    `${giftCount} gift${giftCount > 1 ? "s" : ""}`;
  const authorName =
    msg.header?.author_name?.toString() ||
    msg.author?.name?.toString() ||
    "Unknown";
  const authorChannelId = msg.author_external_channel_id || msg.author?.id;
  const authorAvatar = toHttpsUrl(
    Array.isArray(msg.header?.author_photo)
      ? msg.header.author_photo[0]?.url
      : undefined,
  );

  return {
    id: msg.id,
    author: authorName,
    authorChannelId,
    authorAvatar,
    badges: parseBadges(msg),
    parts: [],
    timestamp: parseTimestamp(msg),
    messageType: "gift-purchase",
    authorIsModerator: isAuthorModerator(msg) || undefined,
    authorIsOwner: isAuthorOwner(msg) || undefined,
    authorIsMember: isAuthorMember(msg) || undefined,
    superchat: {
      amount,
      color: "#9c27b0",
    },
    giftCount,
  };
}

function parseGiftRedemptionAnnouncement(msg: any): ChatMessage {
  const base = parseTextMessageBase(msg);
  const recipientName =
    msg.recipient?.name?.toString() || msg.header_subtext?.toString() || "";

  return {
    ...base,
    messageType: "gift-redemption",
    recipientName,
    superchat: {
      amount: "Gift received",
      color: "#9c27b0",
    },
  };
}

function parseLiveChatMessage(msg: any): ChatMessage {
  const parts: MessagePart[] = [];
  const message = msg.message || msg.header_subtext;

  if (message && message.runs) {
    for (const run of message.runs) {
      if (run.emoji) {
        const emoji = run.emoji;
        const name = emoji.shortcuts?.[0] || emoji.emoji_id || "emoji";
        const url = toHttpsUrl(
          Array.isArray(emoji.image) ? emoji.image[0]?.url : undefined,
        );
        const isCustom = !!emoji.is_custom;

        if (!isCustom) {
          if (emoji.emoji_id)
            parts.push({ type: "text", text: emoji.emoji_id });
          continue;
        }

        if (!url) continue;

        parts.push({
          type: "emoji",
          url,
          alt: name,
          emojiText: name,
          isCustomEmoji: true,
        });
      } else {
        parts.push({ type: "text", text: run.text || "" });
      }
    }
  }

  const badges: Record<string, string> = {};
  if (msg.author?.badges) {
    for (const badge of msg.author.badges) {
      if (badge.thumbnails && badge.thumbnails[0]) {
        const badgeUrl = toHttpsUrl(badge.thumbnails[0].url);
        if (badgeUrl) badges[badge.label || "badge"] = badgeUrl;
      }
    }
  }

  const rawTimestamp = parseInt(msg.timestamp || msg.timestamp_usec || "0");
  const asMillisecondsDirectly = new Date(rawTimestamp);
  const asUsToMs = new Date(rawTimestamp / 1000);
  const now = new Date();
  const msTimeDiff = Math.abs(now.getTime() - asMillisecondsDirectly.getTime());
  const usTimeDiff = Math.abs(now.getTime() - asUsToMs.getTime());
  const timestamp = msTimeDiff < usTimeDiff ? asMillisecondsDirectly : asUsToMs;

  return {
    id: msg.id,
    author: msg.author?.name?.toString() || "Unknown",
    authorChannelId: msg.author?.id,
    authorAvatar: toHttpsUrl(
      Array.isArray(msg.author?.thumbnails)
        ? msg.author.thumbnails[0]?.url
        : undefined,
    ),
    badges,
    parts,
    timestamp,
    authorIsModerator: isAuthorModerator(msg) || undefined,
    authorIsOwner: isAuthorOwner(msg) || undefined,
    authorIsMember: isAuthorMember(msg) || undefined,
  };
}
