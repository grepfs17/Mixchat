import type { APIRoute } from "astro";
import {
  ControlEvent,
  WebcastEvent,
  type TikTokLiveConnection,
} from "tiktok-live-connector";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { normalizeTikTokUsername } from "../../lib/tiktokLinks";
import {
  createTikTokConnection,
  parseTikTokEvent,
  tiktokSendConfigured,
  TIKTOK_REQUEST_TIMEOUT_MS,
  withTimeout,
} from "../../lib/tiktokLive";
import type { TikTokMessage } from "../../lib/tiktokTypes";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const MAX_ACTIVE_SESSIONS = parsePositiveIntEnv("TIKTOK_MAX_SESSIONS", 200);
const MAX_SESSIONS_PER_IP = parsePositiveIntEnv(
  "TIKTOK_MAX_SESSIONS_PER_IP",
  5,
);
const MAX_SETUPS_PER_IP_PER_MINUTE = parsePositiveIntEnv(
  "TIKTOK_MAX_SETUPS_PER_IP_PER_MINUTE",
  12,
);
const MAX_GLOBAL_SETUPS_PER_MINUTE = parsePositiveIntEnv(
  "TIKTOK_MAX_SETUPS_PER_MINUTE",
  120,
);
const MAX_ATTACHES_PER_MINUTE = 300;
const MAX_NEW_REQUESTS_PER_MINUTE = 60;
const MAX_IDLE_MS = 10 * 60_000;
const MAX_SESSION_MESSAGES = 300;
const SESSION_GRACE_PERIOD_MS = 30_000;

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-store, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

interface IpReservation {
  ip: string;
  sessionKey: string;
  released: boolean;
}

interface SSEClient {
  id: string;
  controller: ReadableStreamDefaultController;
  connectedAt: number;
  reservation: IpReservation;
  released: boolean;
}

interface TikTokSession {
  key: string;
  username: string;
  connection: TikTokLiveConnection;
  messages: TikTokMessage[];
  seenIds: Set<string>;
  clients: Map<string, SSEClient>;
  lastUpdate: number;
  destroyTimer: ReturnType<typeof setTimeout> | null;
  stopping: boolean;
  canSend: boolean;
  setup: Promise<void>;
}

interface StreamErrorPayload {
  error: string;
  status: number;
  retryable: boolean;
  details?: string;
}

interface TikTokStreamChatGlobals {
  __mixchatTikTokSessions?: Map<string, TikTokSession>;
  __mixchatTikTokIpSessions?: Map<string, Map<string, number>>;
  __mixchatTikTokReaper?: ReturnType<typeof setInterval>;
  __mixchatTikTokShutdown?: () => void;
}

const globals = globalThis as typeof globalThis & TikTokStreamChatGlobals;
const activeSessions =
  globals.__mixchatTikTokSessions ?? new Map<string, TikTokSession>();
globals.__mixchatTikTokSessions = activeSessions;
const ipSessions =
  globals.__mixchatTikTokIpSessions ??
  new Map<string, Map<string, number>>();
globals.__mixchatTikTokIpSessions = ipSessions;

const textEncoder = new TextEncoder();

function sseEvent(data: string, event?: string, id?: string): string {
  let out = "";
  if (event) out += `event: ${event}\n`;
  if (id) out += `id: ${id}\n`;
  out += `data: ${data}\n\n`;
  return out;
}

function enqueueSse(
  controller: ReadableStreamDefaultController,
  data: string,
  event?: string,
  id?: string,
): void {
  controller.enqueue(textEncoder.encode(sseEvent(data, event, id)));
}

function sseStreamErrorResponse(payload: StreamErrorPayload): Response {
  const stream = new ReadableStream({
    start(controller) {
      enqueueSse(controller, JSON.stringify(payload), "stream-error");
      controller.close();
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}

function reserveIpSession(
  ip: string,
  sessionKey: string,
  maxSessions = MAX_SESSIONS_PER_IP,
): IpReservation | null {
  let sessions = ipSessions.get(ip);
  if (!sessions) {
    sessions = new Map<string, number>();
    ipSessions.set(ip, sessions);
  }
  if (!sessions.has(sessionKey) && sessions.size >= maxSessions) {
    return null;
  }
  sessions.set(sessionKey, (sessions.get(sessionKey) ?? 0) + 1);
  return { ip, sessionKey, released: false };
}

function releaseReservation(reservation: IpReservation): void {
  if (reservation.released) return;
  reservation.released = true;
  const { ip, sessionKey } = reservation;
  const sessions = ipSessions.get(ip);
  if (!sessions) return;
  const remaining = (sessions.get(sessionKey) ?? 0) - 1;
  if (remaining > 0) {
    sessions.set(sessionKey, remaining);
  } else {
    sessions.delete(sessionKey);
  }
  if (sessions.size === 0) ipSessions.delete(ip);
}

function releaseClient(session: TikTokSession, client: SSEClient): void {
  if (client.released) return;
  client.released = true;
  session.clients.delete(client.id);
  releaseReservation(client.reservation);
}

function scheduleDestroyWhenEmpty(session: TikTokSession): void {
  if (session.stopping) return;
  if (session.clients.size > 0) return;
  if (session.destroyTimer) return;
  session.destroyTimer = setTimeout(() => {
    session.destroyTimer = null;
    if (session.stopping) return;
    if (activeSessions.get(session.key) !== session) return;
    if (session.clients.size > 0) return;
    console.log(
      `[TikTok Chat] Grace period expired for ${session.username}: stopping chat session`,
    );
    stopSession(session);
  }, SESSION_GRACE_PERIOD_MS);
}

function broadcast(
  session: TikTokSession,
  event: string,
  data: unknown,
  msgId?: string,
) {
  const payload = JSON.stringify(data);
  const deadClients: SSEClient[] = [];
  for (const client of session.clients.values()) {
    try {
      enqueueSse(client.controller, payload, event, msgId);
    } catch {
      deadClients.push(client);
    }
  }
  for (const client of deadClients) {
    releaseClient(session, client);
  }
  if (deadClients.length > 0) {
    scheduleDestroyWhenEmpty(session);
  }
}

function closeClients(
  session: TikTokSession,
  event?: string,
  data?: unknown,
) {
  const payload = data === undefined ? undefined : JSON.stringify(data);
  for (const client of [...session.clients.values()]) {
    try {
      if (event && payload !== undefined) {
        enqueueSse(client.controller, payload, event);
      }
    } catch {}
    try {
      client.controller.close();
    } catch {}
    releaseClient(session, client);
  }
}

function stopSession(session: TikTokSession) {
  if (session.stopping) return;
  session.stopping = true;
  if (session.destroyTimer) {
    clearTimeout(session.destroyTimer);
    session.destroyTimer = null;
  }
  closeClients(session);
  if (activeSessions.get(session.key) === session) {
    activeSessions.delete(session.key);
  }
  void session.connection.disconnect().catch(() => {});
}

function endSession(session: TikTokSession) {
  if (session.stopping) return;
  closeClients(session, "end", { reason: "ended" });
  stopSession(session);
}

function failSession(session: TikTokSession, error: string) {
  if (session.stopping) return;
  closeClients(session, "stream-error", {
    error,
    status: 0,
    retryable: true,
  });
  stopSession(session);
}

function upsertMessage(session: TikTokSession, msg: TikTokMessage): void {
  const idx = session.messages.findIndex((m) => m.id === msg.id);
  if (idx !== -1) {
    session.messages[idx] = msg;
    broadcast(session, "update", { message: msg }, msg.id);
    return;
  }
  if (session.seenIds.has(msg.id)) return;
  session.seenIds.add(msg.id);
  session.messages.push(msg);
  if (session.messages.length > MAX_SESSION_MESSAGES) {
    const removed = session.messages.shift()!;
    session.seenIds.delete(removed.id);
  }
  broadcast(session, "message", msg, msg.id);
}

function reapIdleSessions() {
  const now = Date.now();
  for (const [key, session] of activeSessions) {
    if (session.clients.size > 0) continue;
    if (now - session.lastUpdate <= MAX_IDLE_MS) continue;
    console.log(`[TikTok Chat] Reaping idle session for ${session.username}`);
    closeClients(session);
    stopSession(session);
    activeSessions.delete(key);
  }
}

function shutdownActiveSessions() {
  for (const session of activeSessions.values()) {
    stopSession(session);
  }
  activeSessions.clear();
  ipSessions.clear();
}

if (!globals.__mixchatTikTokReaper) {
  const reaper = setInterval(reapIdleSessions, 60_000);
  reaper.unref?.();
  globals.__mixchatTikTokReaper = reaper;
}
if (!globals.__mixchatTikTokShutdown) {
  globals.__mixchatTikTokShutdown = shutdownActiveSessions;
  process.on("SIGTERM", shutdownActiveSessions);
  process.on("SIGINT", shutdownActiveSessions);
}

function evictOldestIdleSessionIfNeeded(): void {
  if (activeSessions.size < MAX_ACTIVE_SESSIONS) return;
  let oldestKey = "";
  let oldestTime = Infinity;
  for (const [key, session] of activeSessions) {
    if (session.clients.size > 0) continue;
    if (session.lastUpdate < oldestTime) {
      oldestTime = session.lastUpdate;
      oldestKey = key;
    }
  }
  if (!oldestKey) {
    throw new Error("TIKTOK_CAPACITY");
  }
  const oldest = activeSessions.get(oldestKey);
  if (!oldest) return;
  closeClients(oldest);
  stopSession(oldest);
  activeSessions.delete(oldestKey);
}

async function ensureSession(rawUsername: string): Promise<TikTokSession> {
  const username = normalizeTikTokUsername(rawUsername);
  if (!username) {
    throw new Error("INVALID_USERNAME");
  }
  const key = username.toLowerCase();
  let session = activeSessions.get(key);
  if (session) {
    session.lastUpdate = Date.now();
    await session.setup;
    return session;
  }

  evictOldestIdleSessionIfNeeded();

  const connection = createTikTokConnection(username);
  let resolveSetup: () => void = () => {};
  let rejectSetup: (err: unknown) => void = () => {};
  const setup = new Promise<void>((resolve, reject) => {
    resolveSetup = resolve;
    rejectSetup = reject;
  });
  void setup.catch(() => {});

  session = {
    key,
    username,
    connection,
    messages: [],
    seenIds: new Set<string>(),
    clients: new Map<string, SSEClient>(),
    lastUpdate: Date.now(),
    destroyTimer: null,
    stopping: false,
    canSend: tiktokSendConfigured(),
    setup,
  };
  const sessionRef = session;
  activeSessions.set(key, sessionRef);

  const handleEvent = (event: string, data: any) => {
    try {
      const msg = parseTikTokEvent(event, data);
      if (msg) upsertMessage(sessionRef, msg);
    } catch (err) {
      console.warn(
        "[TikTok Chat] Failed to parse event:",
        event,
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  connection.on(WebcastEvent.CHAT, (data: any) =>
    handleEvent(WebcastEvent.CHAT, data),
  );
  connection.on(WebcastEvent.GIFT, (data: any) =>
    handleEvent(WebcastEvent.GIFT, data),
  );
  connection.on(WebcastEvent.SUPER_FAN, (data: any) =>
    handleEvent(WebcastEvent.SUPER_FAN, data),
  );
  connection.on(WebcastEvent.SUPER_FAN_JOIN, (data: any) =>
    handleEvent(WebcastEvent.SUPER_FAN_JOIN, data),
  );
  connection.on(WebcastEvent.SUB_NOTIFY, (data: any) =>
    handleEvent(WebcastEvent.SUB_NOTIFY, data),
  );

  connection.on(WebcastEvent.STREAM_END, () => {
    console.log(`[TikTok Chat] Live stream ended for ${username}`);
    endSession(sessionRef);
  });

  connection.on(ControlEvent.DISCONNECTED, () => {
    if (sessionRef.stopping) return;
    console.warn(`[TikTok Chat] Disconnected from ${username}`);
    failSession(sessionRef, "TikTok chat connection lost");
  });

  connection.on(ControlEvent.ERROR, (payload: any) => {
    const err = payload?.exception ?? payload;
    const message = err instanceof Error ? err.message : String(err);
    if (/isn't online|not online|offline/i.test(message)) return;
    console.error(
      `[TikTok Chat] Error for ${username}:`,
      payload?.info || "",
      message,
    );
  });

  try {
    await withTimeout(
      connection.connect(),
      TIKTOK_REQUEST_TIMEOUT_MS,
      "connection",
    );
    sessionRef.lastUpdate = Date.now();
    resolveSetup();
  } catch (err) {
    stopSession(sessionRef);
    rejectSetup(err);
    throw err;
  }

  return sessionRef;
}

function tiktokErrorName(err: unknown): string {
  const e = err as { name?: string; constructor?: { name?: string } } | null;
  return e?.constructor?.name || e?.name || "";
}

function setupErrorDetails(err: unknown): StreamErrorPayload {
  const name = tiktokErrorName(err);
  const rawMsg = err instanceof Error ? err.message : String(err);
  const devDetails =
    import.meta.env.MODE === "development" ? { details: rawMsg } : {};

  if (rawMsg === "TIKTOK_CAPACITY") {
    return {
      error: "TikTok chat is at capacity, try again later",
      status: 503,
      retryable: true,
      ...devDetails,
    };
  }
  if (name === "InvalidUniqueIdError" || rawMsg === "INVALID_USERNAME") {
    return {
      error: "Invalid TikTok username",
      status: 400,
      retryable: false,
      ...devDetails,
    };
  }
  if (
    name === "UserOfflineError" ||
    /isn't online|not online|offline/i.test(rawMsg)
  ) {
    return {
      error: "TikTok user is not live",
      status: 404,
      retryable: false,
      ...devDetails,
    };
  }
  if (
    name === "SignatureRateLimitError" ||
    /rate limit|too many requests|\b429\b/i.test(rawMsg)
  ) {
    return {
      error: "TikTok chat is rate-limited, try again shortly",
      status: 429,
      retryable: true,
      ...devDetails,
    };
  }
  if (
    name === "PremiumFeatureError" ||
    name === "SignatureMissingTokensError" ||
    name === "SignAPIError" ||
    /requires an API key|paid plan/i.test(rawMsg)
  ) {
    return {
      error: "TikTok chat is temporarily unavailable",
      status: 503,
      retryable: true,
      ...devDetails,
    };
  }
  console.error("[TikTok Chat] Failed to set up chat for", rawMsg);
  return {
    error: "Failed to connect to TikTok chat",
    status: 502,
    retryable: true,
    ...devDetails,
  };
}

export const GET: APIRoute = async ({ request, url }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("TikTok");

  const ip = clientAddress(request);
  const isSharedBucket = ip === "unknown";

  const rawUsername = url.searchParams.get("username");
  if (!rawUsername) {
    return sseStreamErrorResponse({
      error: "username query parameter is required",
      status: 400,
      retryable: false,
    });
  }
  const username = normalizeTikTokUsername(rawUsername);
  if (!username) {
    return sseStreamErrorResponse({
      error: "Invalid TikTok username",
      status: 400,
      retryable: false,
    });
  }

  reapIdleSessions();

  const sessionKey = username.toLowerCase();
  const hasExistingSession =
    activeSessions.has(sessionKey) ||
    Boolean(ipSessions.get(ip)?.has(sessionKey));

  if (hasExistingSession) {
    const attachKey = isSharedBucket
      ? "global:tiktok-stream-chat-attach"
      : `${ip}:tiktok-stream-chat-attach`;
    if (!checkRateLimit(attachKey, MAX_ATTACHES_PER_MINUTE, 60_000)) {
      return sseStreamErrorResponse({
        error: "Too many requests",
        status: 429,
        retryable: true,
      });
    }
  } else {
    const requestKey = isSharedBucket
      ? "global:tiktok-stream-chat"
      : `${ip}:tiktok-stream-chat`;
    const requestLimit = isSharedBucket
      ? MAX_GLOBAL_SETUPS_PER_MINUTE * 2
      : MAX_NEW_REQUESTS_PER_MINUTE;
    if (!checkRateLimit(requestKey, requestLimit, 60_000)) {
      return sseStreamErrorResponse({
        error: "Too many requests",
        status: 429,
        retryable: true,
      });
    }

    const setupKey = isSharedBucket
      ? "global:tiktok-stream-chat-setup"
      : `${ip}:tiktok-stream-chat-setup`;
    const setupLimit = isSharedBucket
      ? MAX_GLOBAL_SETUPS_PER_MINUTE
      : MAX_SETUPS_PER_IP_PER_MINUTE;
    if (!checkRateLimit(setupKey, setupLimit, 60_000)) {
      return sseStreamErrorResponse({
        error: "Too many TikTok chat connections, try again shortly",
        status: 429,
        retryable: true,
      });
    }
  }

  const reservation = reserveIpSession(
    ip,
    sessionKey,
    isSharedBucket ? MAX_ACTIVE_SESSIONS : MAX_SESSIONS_PER_IP,
  );
  if (!reservation) {
    return sseStreamErrorResponse({
      error: "Too many concurrent TikTok chats",
      status: 429,
      retryable: true,
    });
  }

  let session: TikTokSession;
  try {
    session = await ensureSession(username);
  } catch (err) {
    releaseReservation(reservation);
    return sseStreamErrorResponse(setupErrorDetails(err));
  }

  const clientId = `${session.key}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  let client: SSEClient | null = null;

  const stream = new ReadableStream({
    start(controller) {
      if (session.stopping) {
        enqueueSse(
          controller,
          JSON.stringify({
            error: "TikTok chat session ended",
            status: 503,
            retryable: true,
          }),
          "stream-error",
        );
        controller.close();
        releaseReservation(reservation);
        return;
      }
      const newClient: SSEClient = {
        id: clientId,
        controller,
        connectedAt: Date.now(),
        reservation,
        released: false,
      };
      client = newClient;
      try {
        session.clients.set(clientId, newClient);
        session.lastUpdate = Date.now();
        if (session.destroyTimer) {
          clearTimeout(session.destroyTimer);
          session.destroyTimer = null;
        }

        enqueueSse(
          controller,
          JSON.stringify({
            messages: session.messages,
            count: session.messages.length,
            canSend: session.canSend,
          }),
          "connected",
        );

        heartbeatInterval = setInterval(() => {
          try {
            enqueueSse(controller, JSON.stringify({ ping: true }), "heartbeat");
          } catch {
            if (heartbeatInterval) {
              clearInterval(heartbeatInterval);
              heartbeatInterval = null;
            }
            try {
              controller.close();
            } catch {}
            releaseClient(session, newClient);
            session.lastUpdate = Date.now();
            scheduleDestroyWhenEmpty(session);
          }
        }, 15000);

        console.log(
          `[TikTok Chat] SSE client connected: ${clientId} (${session.clients.size} total for ${session.username})`,
        );
      } catch (err) {
        if (heartbeatInterval) {
          clearInterval(heartbeatInterval);
          heartbeatInterval = null;
        }
        releaseClient(session, newClient);
        try {
          controller.error(err);
        } catch {}
        scheduleDestroyWhenEmpty(session);
      }
    },
    cancel() {
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      if (client) {
        releaseClient(session, client);
      } else {
        releaseReservation(reservation);
      }
      session.lastUpdate = Date.now();
      console.log(
        `[TikTok Chat] SSE client disconnected: ${clientId} (${session.clients.size} remaining for ${session.username})`,
      );
      scheduleDestroyWhenEmpty(session);
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
};
