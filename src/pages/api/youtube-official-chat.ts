import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { googleFetch } from "../../lib/google";
import { refreshYoutubeToken } from "../../lib/youtube";
import { resolveActiveLiveChatId } from "../../lib/youtubeLiveChat";
import {
  isGrpcChatAvailable,
  openLiveChatStream,
  type LiveChatStreamHandle,
} from "../../lib/youtubeLiveChatStream";
import type { ChatMessage } from "../../lib/youtubeChatTypes";
import {
  isOfficialChatEnded,
  parseOfficialBan,
  parseOfficialChatMessage,
  parseOfficialDeletion,
  parseOfficialTombstone,
} from "../../lib/youtubeOfficialChat";
import {
  getYouTubeAuthIdentity,
  type YouTubeAuthIdentity,
} from "../../server/youtubeAuth";
import { onProcessShutdown } from "../../server/processShutdown";

/**
 * Official YouTube live chat feed for signed-in viewers.
 *
 * Reads `liveChatMessages.list` at the server-provided polling interval and
 * fans the messages out over SSE. Guests do not use this endpoint: the UI
 * renders YouTube's own chat embed instead, so there is no anonymous
 * Innertube feed here.
 */

function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const MAX_ACTIVE_SESSIONS = envInt("YT_MAX_SESSIONS", 200);
const MAX_IDLE_MS = 10 * 60_000;
const MAX_SESSION_MESSAGES = 300;
const SESSION_GRACE_PERIOD_MS = 30_000;
// The API often returns pollingIntervalMillis around 2s, which costs 5 units
// per poll. Slow it down to protect the shared daily quota. StreamList also
// closes after about 10s and costs 5 units per connection, so the REST
// fallback is the steady state for most sessions.
const MIN_POLL_MS = envInt("YT_REST_POLL_MIN_MS", 30_000);
const MAX_POLL_MS = 30_000;
const FALLBACK_POLL_MS = 5_000;
const GRPC_MAX_FAILURES = 3;
const GRPC_RECONNECT_MS = 1_000;
const GRPC_FAST_END_MS = envInt("YT_GRPC_FAST_END_MS", 30_000);
// A gRPC connection costs 5 units. Cap the number of connections per session
// so a broken or flapping stream cannot burn the daily quota.
const GRPC_MAX_CONNECTIONS = envInt("YT_GRPC_MAX_CONNECTIONS", 60);
const MAX_DELETED_IDS = 2_000;

// gRPC status codes used by StreamList. Kept numeric so this module does not
// need to import the gRPC runtime itself.
const GRPC_CANCELLED = 1;
const GRPC_INVALID_ARGUMENT = 3;
const GRPC_NOT_FOUND = 5;
const GRPC_PERMISSION_DENIED = 7;
const GRPC_FAILED_PRECONDITION = 9;
const GRPC_UNAUTHENTICATED = 16;

interface SSEClient {
  id: string;
  controller: ReadableStreamDefaultController;
}

interface OfficialSession {
  videoId: string;
  liveChatId: string;
  accessToken: string;
  refreshToken?: string;
  pageToken: string | null;
  messages: ChatMessage[];
  seenIds: Set<string>;
  deletedIds: Map<string, string>;
  clients: Map<string, SSEClient>;
  lastUpdate: number;
  timer: ReturnType<typeof setTimeout> | null;
  destroyTimer: ReturnType<typeof setTimeout> | null;
  pollingIntervalMs: number;
  busy: boolean;
  closed: boolean;
  mode: "grpc" | "rest";
  stream: LiveChatStreamHandle | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  grpcFailures: number;
  grpcFastEnds: number;
  grpcStartedAt: number | null;
  grpcEmptyLogged: boolean;
  grpcConnections: number;
  restSlowLogged: boolean;
}

const activeSessions = new Map<string, OfficialSession>();

function sseEvent(data: string, event?: string, id?: string): string {
  let out = "";
  if (id) out += `id: ${id}\n`;
  if (event) out += `event: ${event}\n`;
  out += `data: ${data}\n\n`;
  return out;
}

function broadcast(
  session: OfficialSession,
  event: string,
  data: unknown,
  id?: string,
): void {
  const payload = sseEvent(JSON.stringify(data), event, id);
  for (const client of session.clients.values()) {
    try {
      client.controller.enqueue(payload);
    } catch {
      session.clients.delete(client.id);
    }
  }
}

function clearSessionTimers(session: OfficialSession): void {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = null;
  }
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
  if (session.destroyTimer) {
    clearTimeout(session.destroyTimer);
    session.destroyTimer = null;
  }
  if (session.stream) {
    try {
      session.stream.cancel();
    } catch {}
    session.stream = null;
  }
}

function endSession(
  session: OfficialSession,
  reason: "ended" | "error",
  error?: string,
): void {
  if (session.closed) return;
  session.closed = true;
  clearSessionTimers(session);
  for (const client of session.clients.values()) {
    try {
      if (reason === "error" && error) {
        client.controller.enqueue(
          sseEvent(JSON.stringify({ error }), "error"),
        );
      } else {
        client.controller.enqueue(
          sseEvent(JSON.stringify({ reason }), "end"),
        );
      }
    } catch {}
    try {
      client.controller.close();
    } catch {}
  }
  session.clients.clear();
  activeSessions.delete(session.videoId);
}

function reapIdleSessions(): void {
  const now = Date.now();
  for (const session of activeSessions.values()) {
    // A connected client keeps the session alive even when the chat is quiet.
    // The destroy timer handles sessions whose last client left.
    if (session.clients.size > 0) continue;
    if (now - session.lastUpdate > MAX_IDLE_MS) {
      endSession(session, "ended");
    }
  }
}

function getGoogleClientCredentials(): {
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

async function refreshSessionToken(session: OfficialSession): Promise<boolean> {
  if (!session.refreshToken) return false;
  const { clientId, clientSecret } = getGoogleClientCredentials();
  if (!clientId) return false;
  try {
    const data = await refreshYoutubeToken(
      session.refreshToken,
      clientId,
      clientSecret,
    );
    if (!data?.access_token) return false;
    session.accessToken = data.access_token;
    if (data.refresh_token) session.refreshToken = data.refresh_token;
    return true;
  } catch {
    return false;
  }
}

function schedulePoll(session: OfficialSession): void {
  if (session.closed) return;
  if (session.timer) clearTimeout(session.timer);
  const delay = Math.min(
    MAX_POLL_MS,
    Math.max(MIN_POLL_MS, session.pollingIntervalMs || FALLBACK_POLL_MS),
  );
  session.timer = setTimeout(() => {
    session.timer = null;
    void pollSession(session);
  }, delay);
}

function startFeed(session: OfficialSession): void {
  if (session.closed) return;
  if (session.mode === "grpc") {
    startGrpcStream(session);
  } else {
    void pollSession(session);
  }
}

function scheduleGrpcReconnect(
  session: OfficialSession,
  delay: number,
): void {
  if (session.closed) return;
  if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
  session.reconnectTimer = setTimeout(() => {
    session.reconnectTimer = null;
    startGrpcStream(session);
  }, Math.max(GRPC_RECONNECT_MS, delay));
}

function startGrpcStream(session: OfficialSession): void {
  if (session.closed) return;
  if (session.mode !== "grpc") return;

  if (session.grpcConnections >= GRPC_MAX_CONNECTIONS) {
    console.warn(
      `[YouTube Chat] gRPC connection budget exhausted for ${session.videoId}; falling back to REST.`,
    );
    fallbackToRest(session);
    return;
  }
  session.grpcConnections += 1;

  if (session.stream) {
    try {
      session.stream.cancel();
    } catch {}
    session.stream = null;
  }

  session.grpcStartedAt = Date.now();
  console.log(
    `[YouTube Chat] gRPC StreamList request for ${session.videoId} (liveChatId=${session.liveChatId}, pageToken=${session.pageToken ? "present" : "none"})`,
  );
  try {
    session.stream = openLiveChatStream({
      liveChatId: session.liveChatId,
      accessToken: session.accessToken,
      pageToken: session.pageToken ?? undefined,
      onResponse: (response) => {
        if (session.closed) return;

        if (response.offlineAt) {
          endSession(session, "ended");
          return;
        }

        if (response.nextPageToken) {
          session.pageToken = response.nextPageToken;
        }

        const items = response.items ?? [];
        if (items.length > 0) {
          session.grpcFailures = 0;
        }
        if (
          response.nextPageToken &&
          items.length === 0 &&
          !session.grpcEmptyLogged
        ) {
          session.grpcEmptyLogged = true;
          console.warn(
            "[YouTube Chat] gRPC StreamList returned nextPageToken with zero items. If this repeats, verify the stream_list.proto field numbers.",
          );
        }

        for (const item of items) {
          processItem(session, item);
          if (session.closed) return;
        }

        session.lastUpdate = Date.now();
      },
      onError: (err) => {
        if (session.closed) return;
        const code = Number((err as { code?: number })?.code) || 0;
        if (code === GRPC_CANCELLED) return;
        void handleGrpcError(session, err, code);
      },
      onEnd: () => {
        handleGrpcEnd(session);
      },
    });
  } catch (err) {
    session.grpcStartedAt = null;
    void handleGrpcError(
      session,
      err instanceof Error ? err : new Error(String(err)),
      0,
    );
  }
}

function fallbackToRest(session: OfficialSession): void {
  if (session.closed) return;
  session.mode = "rest";
  session.grpcFailures = 0;
  session.grpcFastEnds = 0;
  session.grpcEmptyLogged = false;
  session.grpcStartedAt = null;
  if (session.stream) {
    try {
      session.stream.cancel();
    } catch {}
    session.stream = null;
  }
  session.pollingIntervalMs = MIN_POLL_MS;
  void pollSession(session);
}

function handleGrpcEnd(session: OfficialSession): void {
  if (session.closed) return;

  const lived = session.grpcStartedAt
    ? Date.now() - session.grpcStartedAt
    : 0;
  session.grpcStartedAt = null;

  if (lived < GRPC_FAST_END_MS) {
    session.grpcFastEnds += 1;
    console.warn(
      `[YouTube Chat] gRPC StreamList ended after ${lived}ms (${session.grpcFastEnds}/${GRPC_MAX_FAILURES})`,
    );
    if (session.grpcFastEnds >= GRPC_MAX_FAILURES) {
      console.warn(
        `[YouTube Chat] gRPC StreamList keeps closing quickly for ${session.videoId}; falling back to REST at ${MIN_POLL_MS}ms.`,
      );
      fallbackToRest(session);
      return;
    }
    const backoff = Math.min(
      MAX_POLL_MS,
      GRPC_RECONNECT_MS * 2 ** (session.grpcFastEnds - 1),
    );
    scheduleGrpcReconnect(session, backoff);
    return;
  }

  session.grpcFastEnds = 0;
  scheduleGrpcReconnect(session, GRPC_RECONNECT_MS);
}

async function handleGrpcError(
  session: OfficialSession,
  err: Error,
  code: number,
): Promise<void> {
  if (session.closed) return;
  console.warn(
    `[YouTube Chat] gRPC StreamList error (${code || "unknown"}):`,
    err.message,
  );
  const details = (err as { details?: unknown }).details;
  if (details) {
    console.warn("[YouTube Chat] gRPC error details:", details);
  }
  const metadata = (
    err as { metadata?: { getMap?: () => Record<string, unknown> } }
  ).metadata;
  if (metadata?.getMap) {
    try {
      console.warn("[YouTube Chat] gRPC error metadata:", metadata.getMap());
    } catch {}
  }

  if (code === GRPC_UNAUTHENTICATED) {
    if (await refreshSessionToken(session)) {
      scheduleGrpcReconnect(session, GRPC_RECONNECT_MS);
      return;
    }
    endSession(
      session,
      "error",
      "YouTube sign-in expired. Sign in with Google again.",
    );
    return;
  }

  if (code === GRPC_INVALID_ARGUMENT) {
    console.warn(
      `[YouTube Chat] gRPC StreamList rejected the request for ${session.videoId}; falling back to REST.`,
    );
    fallbackToRest(session);
    return;
  }

  if (
    code === GRPC_NOT_FOUND ||
    code === GRPC_PERMISSION_DENIED ||
    code === GRPC_FAILED_PRECONDITION
  ) {
    endSession(
      session,
      "error",
      "YouTube chat is not available for this stream.",
    );
    return;
  }

  session.grpcFailures += 1;
  if (session.grpcFailures >= GRPC_MAX_FAILURES) {
    fallbackToRest(session);
    return;
  }

  const backoff = Math.min(
    MAX_POLL_MS,
    GRPC_RECONNECT_MS * 2 ** (session.grpcFailures - 1),
  );
  scheduleGrpcReconnect(session, backoff);
}

function rememberDeleted(
  session: OfficialSession,
  messageId: string,
  deletedByText: string,
): void {
  session.deletedIds.set(messageId, deletedByText);
  // Bound the sticky tombstone map on long streams. Recent ids are the ones
  // that can still be replayed from the current page token.
  while (session.deletedIds.size > MAX_DELETED_IDS) {
    const oldest = session.deletedIds.keys().next().value;
    if (!oldest) break;
    session.deletedIds.delete(oldest);
  }
}

function markDeleted(
  session: OfficialSession,
  messageId: string,
  deletedByText: string,
): void {
  rememberDeleted(session, messageId, deletedByText);
  const index = session.messages.findIndex((m) => m.id === messageId);
  if (index !== -1) {
    session.messages[index] = {
      ...session.messages[index],
      isDeleted: true,
      deletedByText,
    };
  }
  broadcast(session, "delete", { messageId, deletedByText });
}

function handleBan(session: OfficialSession, ban: ReturnType<typeof parseOfficialBan>): void {
  if (!ban) return;
  if (ban.channelId) {
    for (const message of session.messages) {
      if (message.authorChannelId !== ban.channelId) continue;
      rememberDeleted(session, message.id, "Message removed");
      message.isDeleted = true;
      message.deletedByText = "Message removed";
      broadcast(session, "delete", {
        messageId: message.id,
        deletedByText: "Message removed",
      });
    }
  }

  const isTemporary =
    String(ban.banType ?? "").toLowerCase() === "temporary";
  const note: ChatMessage = {
    id: `system-ban-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author: "System",
    parts: [
      {
        type: "text",
        text: isTemporary
          ? `${ban.author} was timed out`
          : `${ban.author} was removed from the chat`,
      },
    ],
    timestamp: new Date(),
    messageType: "system",
  };
  session.messages.push(note);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    session.messages.shift();
  }
  broadcast(session, "message", note, note.id);
}

function processItem(session: OfficialSession, item: any): void {
  const deletion = parseOfficialDeletion(item);
  if (deletion) {
    markDeleted(session, deletion.messageId, deletion.deletedByText);
    return;
  }

  const tombstone = parseOfficialTombstone(item);
  if (tombstone) {
    markDeleted(session, tombstone, "Message deleted");
    return;
  }

  const ban = parseOfficialBan(item);
  if (ban) {
    handleBan(session, ban);
    return;
  }

  if (isOfficialChatEnded(item)) {
    endSession(session, "ended");
    return;
  }

  const message = parseOfficialChatMessage(item);
  if (!message || !message.id) return;

  if (session.deletedIds.has(message.id)) {
    broadcast(session, "delete", {
      messageId: message.id,
      deletedByText: session.deletedIds.get(message.id),
    });
    return;
  }

  if (session.seenIds.has(message.id)) return;
  session.seenIds.add(message.id);
  session.messages.push(message);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    const removed = session.messages.shift();
    if (removed) session.seenIds.delete(removed.id);
  }
  broadcast(session, "message", message, message.id);
}

async function pollSession(session: OfficialSession): Promise<void> {
  if (session.closed || session.busy) return;
  session.busy = true;
  try {
    const params = new URLSearchParams({
      liveChatId: session.liveChatId,
      part: "id,snippet,authorDetails",
      maxResults: "2000",
    });
    if (session.pageToken) params.set("pageToken", session.pageToken);

    const data = await googleFetch(
      `https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`,
      { headers: { Authorization: `Bearer ${session.accessToken}` } },
      { action: "liveChatMessages.list", videoId: session.videoId },
    );

    if (session.closed) return;

    if (data?.offlineAt) {
      endSession(session, "ended");
      return;
    }

    session.pageToken = data?.nextPageToken || session.pageToken;
    const apiInterval =
      Number(data?.pollingIntervalMillis) || FALLBACK_POLL_MS;
    if (apiInterval < MIN_POLL_MS && !session.restSlowLogged) {
      session.restSlowLogged = true;
      console.warn(
        `[YouTube Chat] REST chat polling for ${session.videoId} is ${apiInterval}ms; using ${MIN_POLL_MS}ms to protect quota.`,
      );
    }
    session.pollingIntervalMs = Math.max(MIN_POLL_MS, apiInterval);

    for (const item of data?.items ?? []) {
      processItem(session, item);
      if (session.closed) return;
    }

    session.lastUpdate = Date.now();
    schedulePoll(session);
  } catch (err: any) {
    if (session.closed) return;
    const status = Number(err?.status) || 0;

    if (status === 401) {
      if (await refreshSessionToken(session)) {
        schedulePoll(session);
        return;
      }
      endSession(
        session,
        "error",
        "YouTube sign-in expired. Sign in with Google again.",
      );
      return;
    }

    if (status === 403 || status === 404) {
      endSession(
        session,
        "error",
        "YouTube chat is not available for this stream.",
      );
      return;
    }

    // Transient error. Back off and keep the SSE connection open.
    session.pollingIntervalMs = Math.min(
      MAX_POLL_MS,
      (session.pollingIntervalMs || FALLBACK_POLL_MS) * 2,
    );
    schedulePoll(session);
  } finally {
    session.busy = false;
  }
}

async function resolveAccessToken(
  auth: YouTubeAuthIdentity,
): Promise<string | null> {
  if (auth.accessToken) return auth.accessToken;
  if (!auth.refreshToken) return null;

  const { clientId, clientSecret } = getGoogleClientCredentials();
  if (!clientId) return null;

  try {
    const data = await refreshYoutubeToken(
      auth.refreshToken,
      clientId,
      clientSecret,
    );
    return data?.access_token ?? null;
  } catch {
    return null;
  }
}

async function ensureSession(
  videoId: string,
  auth: YouTubeAuthIdentity,
): Promise<OfficialSession> {
  const existing = activeSessions.get(videoId);
  if (existing && !existing.closed) {
    existing.lastUpdate = Date.now();
    return existing;
  }

  const accessToken = await resolveAccessToken(auth);
  if (!accessToken) {
    throw Object.assign(
      new Error("Sign in with Google to use native YouTube chat."),
      { status: 401 },
    );
  }

  if (activeSessions.size >= MAX_ACTIVE_SESSIONS) {
    let oldest: OfficialSession | null = null;
    for (const session of activeSessions.values()) {
      if (!oldest || session.lastUpdate < oldest.lastUpdate) oldest = session;
    }
    if (oldest) endSession(oldest, "ended");
  }

  const liveChatId = await resolveActiveLiveChatId(videoId, accessToken);
  if (!liveChatId) {
    throw Object.assign(
      new Error("No active live chat was found for this video."),
      { status: 404 },
    );
  }

  const mode = isGrpcChatAvailable() ? "grpc" : "rest";
  console.log(`[YouTube Chat] Using ${mode} feed for ${videoId}`);

  const session: OfficialSession = {
    videoId,
    liveChatId,
    accessToken,
    refreshToken: auth.refreshToken,
    pageToken: null,
    messages: [],
    seenIds: new Set(),
    deletedIds: new Map(),
    clients: new Map(),
    lastUpdate: Date.now(),
    timer: null,
    destroyTimer: null,
    pollingIntervalMs: FALLBACK_POLL_MS,
    busy: false,
    closed: false,
    mode: isGrpcChatAvailable() ? "grpc" : "rest",
    stream: null,
    reconnectTimer: null,
    grpcFailures: 0,
    grpcFastEnds: 0,
    grpcStartedAt: null,
    grpcEmptyLogged: false,
    grpcConnections: 0,
    restSlowLogged: false,
  };

  activeSessions.set(videoId, session);
  return session;
}

function shutdownActiveSessions(): void {
  for (const session of activeSessions.values()) {
    endSession(session, "ended");
  }
  activeSessions.clear();
}
onProcessShutdown(shutdownActiveSessions);

export const GET: APIRoute = async ({ request, url, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse();

  const clientAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (!checkRateLimit(`${clientAddress}:youtube-official-chat`, 60, 60_000)) {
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

  const auth = getYouTubeAuthIdentity(cookies);
  if (!auth.authenticated) {
    return new Response(
      JSON.stringify({
        error:
          "Sign in with Google to use native YouTube chat. The YouTube chat embed is available without an account.",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  reapIdleSessions();

  let session: OfficialSession;
  try {
    session = await ensureSession(videoId, auth);
  } catch (err: any) {
    const status = Number(err?.status) || 500;
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : "YouTube chat failed",
      }),
      { status, headers: { "Content-Type": "application/json" } },
    );
  }

  const clientId = `${videoId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      if (session.closed) {
        try {
          controller.enqueue(
            sseEvent(
              JSON.stringify({ error: "YouTube chat session ended." }),
              "error",
            ),
          );
          controller.close();
        } catch {}
        return;
      }

      const client: SSEClient = { id: clientId, controller };
      const isFirstClient = session.clients.size === 0;
      session.clients.set(clientId, client);
      session.lastUpdate = Date.now();

      if (session.destroyTimer) {
        clearTimeout(session.destroyTimer);
        session.destroyTimer = null;
      }

      controller.enqueue(
        sseEvent(
          JSON.stringify({
            messages: session.messages,
            count: session.messages.length,
          }),
          "connected",
        ),
      );

      // Read only while somebody is watching. The destroy timer stops the
      // feed after the grace period when the last client leaves. Do not start
      // a second feed if one is already running.
      const feedActive =
        Boolean(session.stream) ||
        Boolean(session.timer) ||
        Boolean(session.reconnectTimer) ||
        session.busy;
      if (isFirstClient && !feedActive) {
        startFeed(session);
      }

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(
            sseEvent(JSON.stringify({ ping: true }), "heartbeat"),
          );
        } catch {
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
        }
      }, 15_000);
    },
    cancel() {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      session.clients.delete(clientId);
      session.lastUpdate = Date.now();

      if (session.clients.size === 0) {
        session.destroyTimer = setTimeout(() => {
          if (session.clients.size === 0) {
            endSession(session, "ended");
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
