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
} from "../../lib/tiktokLive";
import type { TikTokMessage } from "../../lib/tiktokTypes";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

const MAX_ACTIVE_SESSIONS = parseInt(
  process.env.TIKTOK_MAX_SESSIONS || "200",
  10,
);
const MAX_IDLE_MS = 10 * 60_000;
const MAX_SESSION_MESSAGES = 300;
const SESSION_GRACE_PERIOD_MS = 30_000;

interface SSEClient {
  id: string;
  controller: ReadableStreamDefaultController;
  connectedAt: number;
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

const activeSessions = new Map<string, TikTokSession>();

function sseEvent(data: string, event?: string, id?: string): string {
  let out = "";
  if (event) out += `event: ${event}\n`;
  if (id) out += `id: ${id}\n`;
  out += `data: ${data}\n\n`;
  return out;
}

function broadcast(
  session: TikTokSession,
  event: string,
  data: unknown,
  msgId?: string,
) {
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

function closeClients(
  session: TikTokSession,
  event?: string,
  data?: unknown,
) {
  const payload = data === undefined ? undefined : JSON.stringify(data);
  for (const client of session.clients.values()) {
    try {
      if (event && payload !== undefined) {
        client.controller.enqueue(sseEvent(payload, event));
      }
    } catch {}
    try {
      client.controller.close();
    } catch {}
  }
  session.clients.clear();
}

function stopSession(session: TikTokSession) {
  if (session.stopping) return;
  session.stopping = true;
  if (session.destroyTimer) {
    clearTimeout(session.destroyTimer);
    session.destroyTimer = null;
  }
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
  closeClients(session, "error", { error });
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

setInterval(reapIdleSessions, 60_000);

function shutdownActiveSessions() {
  for (const session of activeSessions.values()) {
    closeClients(session);
    stopSession(session);
  }
  activeSessions.clear();
}
process.on("SIGTERM", shutdownActiveSessions);
process.on("SIGINT", shutdownActiveSessions);

function evictOldestSessionIfNeeded(): void {
  if (activeSessions.size < MAX_ACTIVE_SESSIONS) return;
  let oldestKey = "";
  let oldestTime = Infinity;
  for (const [key, session] of activeSessions) {
    if (session.lastUpdate < oldestTime) {
      oldestTime = session.lastUpdate;
      oldestKey = key;
    }
  }
  if (!oldestKey) return;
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

  evictOldestSessionIfNeeded();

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
    console.error(
      `[TikTok Chat] Error for ${username}:`,
      payload?.info || "",
      err instanceof Error ? err.message : String(err),
    );
  });

  try {
    await connection.connect();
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

export function isTransientTikTokError(err: unknown): boolean {
  const name = tiktokErrorName(err);
  const rawMsg = err instanceof Error ? err.message : String(err);
  return (
    name === "SignatureRateLimitError" ||
    name === "SignatureMissingTokensError" ||
    name === "SignAPIError" ||
    name === "TikTokLiveError" ||
    /rate limit|too many requests|\b429\b/i.test(rawMsg)
  );
}

function setupErrorResponse(err: unknown): Response {
  const json = (body: unknown, status: number, extra?: Record<string, string>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...extra },
    });

  const name = tiktokErrorName(err);
  const rawMsg = err instanceof Error ? err.message : String(err);

  if (name === "InvalidUniqueIdError" || rawMsg === "INVALID_USERNAME") {
    return json({ error: "Invalid TikTok username" }, 400);
  }
  if (
    name === "UserOfflineError" ||
    /isn't online|not online|offline/i.test(rawMsg)
  ) {
    return json({ error: "TikTok user is not live" }, 404);
  }
  if (
    name === "SignatureRateLimitError" ||
    /rate limit|too many requests|\b429\b/i.test(rawMsg)
  ) {
    return json(
      { error: "TikTok chat is rate-limited, try again shortly" },
      429,
      { "Retry-After": "60" },
    );
  }
  if (
    name === "PremiumFeatureError" ||
    name === "SignatureMissingTokensError" ||
    name === "SignAPIError" ||
    /requires an API key|paid plan/i.test(rawMsg)
  ) {
    return json(
      { error: "TikTok chat is temporarily unavailable" },
      503,
      { "Retry-After": "30" },
    );
  }
  console.error("[TikTok Chat] Failed to set up chat for", rawMsg);
  return json(
    {
      error: "Failed to connect to TikTok chat",
      ...(import.meta.env.MODE === "development" ? { details: rawMsg } : {}),
    },
    502,
  );
}

export const GET: APIRoute = async ({ request, url }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("TikTok");

  if (!checkRateLimit(`${clientAddress(request)}:tiktok-stream-chat`, 60, 60_000)) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60" },
    });
  }

  const rawUsername = url.searchParams.get("username");
  if (!rawUsername) {
    return new Response(
      JSON.stringify({ error: "username query parameter is required" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }
  const username = normalizeTikTokUsername(rawUsername);
  if (!username) {
    return new Response(JSON.stringify({ error: "Invalid TikTok username" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  reapIdleSessions();

  let session: TikTokSession;
  try {
    session = await ensureSession(username);
  } catch (err) {
    return setupErrorResponse(err);
  }

  const clientId = `${session.key}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  let heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const client: SSEClient = {
        id: clientId,
        controller,
        connectedAt: Date.now(),
      };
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
            canSend: session.canSend,
          }),
          "connected",
        ),
      );

      heartbeatInterval = setInterval(() => {
        try {
          controller.enqueue(
            sseEvent(JSON.stringify({ ping: true }), "heartbeat"),
          );
        } catch {
          if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
          }
        }
      }, 15000);

      console.log(
        `[TikTok Chat] SSE client connected: ${clientId} (${session.clients.size} total for ${session.username})`,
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
        `[TikTok Chat] SSE client disconnected: ${clientId} (${session.clients.size} remaining for ${session.username})`,
      );
      if (session.clients.size === 0) {
        session.destroyTimer = setTimeout(() => {
          if (activeSessions.get(session.key) !== session) return;
          if (session.clients.size > 0) return;
          console.log(
            `[TikTok Chat] Grace period expired for ${session.username}: stopping chat session`,
          );
          stopSession(session);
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
