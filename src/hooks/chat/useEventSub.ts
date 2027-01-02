/**
 * Single shared Twitch EventSub WebSocket connection.
 * All hooks register subscriptions via `subscribe()`. The manager handles
 * the WS lifecycle (connect, keepalive, reconnect) and routes notifications.
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { subscribeEventSub, resolveBroadcasterId } from "../../lib/twitch";
import { desktopDebugLog } from "../../lib/desktopDebugLog";

const WS_URL = "wss://eventsub.wss.twitch.tv/ws";
const KEEPALIVE_GRACE_S = 5;
const MAX_RECONNECT_DELAY_MS = 30000;
const SUBSCRIPTION_STAGGER_MS = 250;
const POST_429_COOLDOWN_MS = 5000;
const SUBSCRIPTION_RETRY_BASE_MS = 2000;
const SUBSCRIPTION_RETRY_MAX_MS = 30000;

export type SubscriptionStatus =
  "pending" | "connected" | "error" | "scope_error";

export type EventSubConnectionStatus =
  "disabled" | "connecting" | "connected" | "reconnecting" | "error";

export interface EventSubSubscriptionDiagnostics {
  key: string;
  type: string;
  version: string;
  condition: Record<string, string>;
  status: SubscriptionStatus;
  attempts: number;
  lastAttemptAt: number | null;
  lastConnectedAt: number | null;
  lastError: string | null;
  lastErrorStatus: number | null;
  nextRetryAt: number | null;
}

export interface EventSubConnectionDiagnostics {
  capturedAt: number;
  enabled: boolean;
  status: EventSubConnectionStatus;
  url: string;
  sessionId: string | null;
  connectedAt: number | null;
  lastMessageAt: number | null;
  lastKeepaliveAt: number | null;
  lastKeepaliveTimeoutSeconds: number | null;
  lastNotificationAt: number | null;
  notificationCount: number;
  lastCloseCode: number | null;
  lastCloseReason: string | null;
  lastError: string | null;
  lastErrorAt: number | null;
  reconnectAttempts: number;
  nextReconnectAt: number | null;
  accessTokenPresent: boolean;
  clientIdPresent: boolean;
  subscriptions: EventSubSubscriptionDiagnostics[];
}

interface ConnectionStateInternal {
  enabled: boolean;
  status: EventSubConnectionStatus;
  url: string;
  sessionId: string | null;
  connectedAt: number | null;
  lastMessageAt: number | null;
  lastKeepaliveAt: number | null;
  lastKeepaliveTimeoutSeconds: number | null;
  lastNotificationAt: number | null;
  notificationCount: number;
  lastCloseCode: number | null;
  lastCloseReason: string | null;
  lastError: string | null;
  lastErrorAt: number | null;
  reconnectAttempts: number;
  nextReconnectAt: number | null;
}

interface SubscriptionDiagnosticInternal {
  key: string;
  type: string;
  version: string;
  condition: Record<string, string>;
  status: SubscriptionStatus;
  attempts: number;
  lastAttemptAt: number | null;
  lastConnectedAt: number | null;
  lastError: string | null;
  lastErrorStatus: number | null;
  nextRetryAt: number | null;
  permanentFailure: boolean;
}

function createConnectionState(): ConnectionStateInternal {
  return {
    enabled: false,
    status: "disabled",
    url: WS_URL,
    sessionId: null,
    connectedAt: null,
    lastMessageAt: null,
    lastKeepaliveAt: null,
    lastKeepaliveTimeoutSeconds: null,
    lastNotificationAt: null,
    notificationCount: 0,
    lastCloseCode: null,
    lastCloseReason: null,
    lastError: null,
    lastErrorAt: null,
    reconnectAttempts: 0,
    nextReconnectAt: null,
  };
}

function subscriptionErrorText(body: unknown, status: number): string {
  const parsed = body as { message?: unknown; error?: unknown } | undefined;
  if (typeof parsed?.message === "string" && parsed.message) {
    return parsed.message;
  }
  if (typeof parsed?.error === "string" && parsed.error) {
    return parsed.error;
  }
  return `HTTP ${status}`;
}

/** Module-level cache: subscription key → session ID they were registered with.
 *  Survives component remounts, preventing re-POSTing within the same session,
 *  but re-registers when the WebSocket session changes. */
const subscribedKeys = new Map<string, string>();

interface Subscription {
  type: string;
  version: string;
  condition: Record<string, string>;
  onNotification: (event: unknown) => void;
  onScopeError?: () => void;
}

/** Order-independent condition comparison (JSON key order varies). Incoming
 *  conditions may carry extra keys, so `a` must be a subset of `b`. */
function conditionsEqual(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  const aKeys = Object.keys(a);
  for (const k of aKeys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function parseConditionFromKey(
  key: string,
  type: string,
): Record<string, string> {
  const prefix = `${type}:`;
  if (!key.startsWith(prefix)) return {};
  try {
    return JSON.parse(key.slice(prefix.length)) as Record<string, string>;
  } catch {
    return {};
  }
}

interface UseEventSubOptions {
  accessToken: string;
  clientId: string;
  enabled: boolean;
}

export type SubscribeFn = (
  type: string,
  version: string,
  condition: Record<string, string>,
  onNotification: (event: unknown) => void,
  onScopeError?: () => void,
) => () => void;

export function __resetSubscribedKeysForTests() {
  subscribedKeys.clear();
}

export function useEventSub({
  accessToken,
  clientId,
  enabled,
}: UseEventSubOptions) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [subscriptionStatuses, setSubscriptionStatuses] = useState<
    Map<string, SubscriptionStatus>
  >(new Map());
  const subscriptionsRef = useRef(new Map<string, Subscription>());
  const subDiagnosticsRef = useRef(
    new Map<string, SubscriptionDiagnosticInternal>(),
  );
  const connectionRef = useRef<ConnectionStateInternal | null>(null);
  if (connectionRef.current === null) {
    connectionRef.current = createConnectionState();
  }
  const accessTokenRef = useRef(accessToken);
  const clientIdRef = useRef(clientId);
  const rateLimitedUntilRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const triggerResubscribeRef = useRef<((keys?: string[]) => void) | null>(
    null,
  );
  /** Keys whose subscription cleanup ran but whose stale entry still
   *  exists in the module-level `subscribedKeys`. Tracked so that
   *  `subscribe()` can evict the stale entry and trigger re-registration. */
  const keysCleanedUp = useRef(new Set<string>());

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);
  useEffect(() => {
    clientIdRef.current = clientId;
  }, [clientId]);
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  const setSubStatus = useCallback(
    (
      key: string,
      status: SubscriptionStatus,
      patch: Partial<
        Pick<
          SubscriptionDiagnosticInternal,
          | "attempts"
          | "lastAttemptAt"
          | "lastConnectedAt"
          | "lastError"
          | "lastErrorStatus"
          | "nextRetryAt"
          | "permanentFailure"
        >
      > = {},
    ) => {
      const existing = subDiagnosticsRef.current.get(key);
      if (existing) {
        subDiagnosticsRef.current.set(key, { ...existing, ...patch, status });
      }
      setSubscriptionStatuses((prev) => {
        if (prev.get(key) === status) return prev;
        const next = new Map(prev);
        next.set(key, status);
        return next;
      });
    },
    [],
  );

  const subscribe = useCallback(
    (
      type: string,
      version: string,
      condition: Record<string, string>,
      onNotification: (event: unknown) => void,
      onScopeError?: () => void,
    ) => {
      const key = `${type}:${JSON.stringify(condition)}`;
      subscriptionsRef.current.set(key, {
        type,
        version,
        condition,
        onNotification,
        onScopeError,
      });

      const existing = subDiagnosticsRef.current.get(key);
      subDiagnosticsRef.current.set(key, {
        key,
        type,
        version,
        condition,
        status: existing?.status ?? "pending",
        attempts: existing?.attempts ?? 0,
        lastAttemptAt: existing?.lastAttemptAt ?? null,
        lastConnectedAt: existing?.lastConnectedAt ?? null,
        lastError: existing?.lastError ?? null,
        lastErrorStatus: existing?.lastErrorStatus ?? null,
        nextRetryAt: existing?.nextRetryAt ?? null,
        permanentFailure: existing?.permanentFailure ?? false,
      });

      if (keysCleanedUp.current.has(key)) {
        // The previous subscription was cleaned up (effect re-ran) but
        // the module-level cache still has a stale entry. Evict it so
        // the normal "pending" + resubscribe path fires.
        subscribedKeys.delete(key);
        keysCleanedUp.current.delete(key);
      }
      if (!subscribedKeys.has(key)) {
        setSubStatus(key, "pending");
      }

      const currentSid = sessionIdRef.current;
      if (currentSid && subscribedKeys.get(key) !== currentSid) {
        triggerResubscribeRef.current?.([key]);
      }

      return () => {
        subscriptionsRef.current.delete(key);
        // Keep the diagnostics entry so attempts and errors survive
        // unsubscribe/resubscribe cycles on reconnect.
        setSubscriptionStatuses((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
        keysCleanedUp.current.add(key);
      };
    },
    [setSubStatus],
  );

  useEffect(() => {
    const conn = connectionRef.current!;
    if (!enabled || !accessToken || !clientId) {
      conn.enabled = false;
      conn.status = "disabled";
      conn.sessionId = null;
      conn.connectedAt = null;
      conn.nextReconnectAt = null;
      return () => {};
    }
    conn.enabled = true;
    conn.status = "connecting";
    conn.url = WS_URL;
    conn.sessionId = null;
    conn.connectedAt = null;
    conn.lastMessageAt = null;
    conn.lastKeepaliveAt = null;
    conn.lastKeepaliveTimeoutSeconds = null;
    conn.lastNotificationAt = null;
    conn.notificationCount = 0;
    conn.lastCloseCode = null;
    conn.lastCloseReason = null;
    conn.lastError = null;
    conn.lastErrorAt = null;
    conn.reconnectAttempts = 0;
    conn.nextReconnectAt = null;
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let keepaliveTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectDelay = 1000;
    let pendingSubscribes = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingKeysQueue: string[] = [];
    let activeSocketId = 0;
    const retryQueue = new Map<string, number>(); // key -> timestamp when it can be retried
    const retryBackoff = new Map<string, number>(); // key -> current delay

    const abortCtrl = new AbortController();
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        if (abortCtrl.signal.aborted) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, ms);
        abortCtrl.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });

    const resetKeepalive = (timeoutSeconds: number, socketId: number) => {
      if (keepaliveTimer) clearTimeout(keepaliveTimer);
      const raw = Number(timeoutSeconds);
      const fallback = Number.isFinite(raw) && raw > 0 ? raw : 10;
      keepaliveTimer = setTimeout(
        () => {
          if (!active) return;
          if (activeSocketId !== socketId) return;
          console.warn("[useEventSub] Keepalive timeout, reconnecting");
          ws?.close();
        },
        (fallback + KEEPALIVE_GRACE_S) * 1000,
      );
    };

    const queueRetry = (key: string) => {
      const previous = retryBackoff.get(key);
      const nextDelay =
        previous === undefined
          ? SUBSCRIPTION_RETRY_BASE_MS
          : Math.min(previous * 2, SUBSCRIPTION_RETRY_MAX_MS);
      retryBackoff.set(key, nextDelay);
      const retryAt = Date.now() + nextDelay;
      retryQueue.set(key, retryAt);
      const detail = subDiagnosticsRef.current.get(key);
      if (detail) {
        detail.nextRetryAt = retryAt;
        detail.permanentFailure = false;
      }
    };

    const scheduleRetries = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (!active) return;
      const sid = sessionIdRef.current;
      if (!sid) return;

      const now = Date.now();
      const readyKeys: string[] = [];
      let nextTs: number | null = null;

      for (const [key, ts] of retryQueue) {
        if (subscribedKeys.get(key) === sid) {
          retryQueue.delete(key);
          continue;
        }
        if (ts <= now) {
          readyKeys.push(key);
        } else if (nextTs === null || ts < nextTs) {
          nextTs = ts;
        }
      }

      for (const key of readyKeys) {
        retryQueue.delete(key);
      }

      if (readyKeys.length > 0) {
        void subscribeAll(sid, readyKeys);
      } else if (nextTs !== null) {
        retryTimer = setTimeout(
          () => {
            retryTimer = null;
            scheduleRetries();
          },
          Math.max(0, nextTs - Date.now()),
        );
      }
    };

    const subscribeAll = async (sid: string, keys?: string[]) => {
      if (pendingSubscribes) {
        if (keys) pendingKeysQueue.push(...keys);
        return;
      }
      pendingSubscribes = true;
      try {
        let entries: [string, Subscription][];
        if (keys) {
          pendingKeysQueue.push(...keys);
          const allKeys = [...new Set(pendingKeysQueue)];
          pendingKeysQueue = [];
          entries = allKeys
            .map((k) => [k, subscriptionsRef.current.get(k)] as const)
            .filter((e): e is [string, Subscription] => e[1] != null);
        } else {
          entries = Array.from(subscriptionsRef.current.entries());
        }
        for (let i = 0; i < entries.length; i++) {
          if (!active) return;
          if (sessionIdRef.current !== sid) return;
          if (Date.now() < rateLimitedUntilRef.current) {
            const wait = rateLimitedUntilRef.current - Date.now();
            await sleep(wait);
            if (!active || sessionIdRef.current !== sid) return;
          }
          const [key, sub] = entries[i];
          if (subscribedKeys.get(key) === sid) {
            retryQueue.delete(key);
            continue;
          }
          const detail = subDiagnosticsRef.current.get(key);
          if (detail) {
            detail.attempts += 1;
            detail.lastAttemptAt = Date.now();
            detail.nextRetryAt = null;
          }
          try {
            const res = await subscribeEventSub(
              accessTokenRef.current,
              clientIdRef.current,
              {
                type: sub.type,
                version: sub.version,
                condition: sub.condition,
                transport: { method: "websocket", session_id: sid },
              },
            );
            if (
              res.status === 429 &&
              rateLimitedUntilRef.current < Date.now()
            ) {
              rateLimitedUntilRef.current = Date.now() + POST_429_COOLDOWN_MS;
            }
            if (sub.type.startsWith("channel.hype_train")) {
              const errorBody = res.body as
                { error?: unknown; message?: unknown } | undefined;
              desktopDebugLog("hype-train", "subscribe result", {
                type: sub.type,
                status: res.status,
                error:
                  typeof errorBody?.error === "string"
                    ? errorBody.error
                    : undefined,
                message:
                  typeof errorBody?.message === "string"
                    ? errorBody.message
                    : undefined,
              });
            }
            if (res.ok || res.status === 409) {
              subscribedKeys.set(key, sid);
              retryQueue.delete(key);
              retryBackoff.delete(key);
              setSubStatus(key, "connected", {
                lastConnectedAt: Date.now(),
                lastError: null,
                lastErrorStatus: null,
                nextRetryAt: null,
                permanentFailure: false,
              });
            } else if (res.status === 401 || res.status === 403) {
              // Permanent scope/auth failure, don't waste retries.
              retryQueue.delete(key);
              retryBackoff.delete(key);
              setSubStatus(key, "scope_error", {
                lastError: subscriptionErrorText(res.body, res.status),
                lastErrorStatus: res.status,
                nextRetryAt: null,
                permanentFailure: true,
              });
              sub.onScopeError?.();
            } else if (res.status === 400) {
              const message =
                typeof (res.body as { message?: unknown } | undefined)
                  ?.message === "string"
                  ? ((res.body as { message: string }).message ?? "")
                  : "";
              console.warn(
                `[useEventSub] Subscription rejected for ${sub.type}:`,
                message || res.body,
              );
              if (
                /session (does not exist|has already disconnected)|invalid session/i.test(
                  message,
                )
              ) {
                const activeDetail = subDiagnosticsRef.current.get(key);
                if (activeDetail) {
                  activeDetail.lastError = subscriptionErrorText(
                    res.body,
                    res.status,
                  );
                  activeDetail.lastErrorStatus = res.status;
                }
                // The WebSocket session is gone. Reconnect so the new
                // session's welcome triggers a fresh subscription pass.
                ws?.close(4001, "stale eventsub session");
                return;
              }
              // A 400 for a static payload will not fix itself.
              retryQueue.delete(key);
              retryBackoff.delete(key);
              setSubStatus(key, "error", {
                lastError: subscriptionErrorText(res.body, res.status),
                lastErrorStatus: res.status,
                nextRetryAt: null,
                permanentFailure: true,
              });
            } else {
              // Retriable (5xx, 429 after internal cooldown, etc.)
              const activeDetail = subDiagnosticsRef.current.get(key);
              if (activeDetail) {
                activeDetail.lastError = subscriptionErrorText(
                  res.body,
                  res.status,
                );
                activeDetail.lastErrorStatus = res.status;
              }
              queueRetry(key);
            }
          } catch (err) {
            console.error(
              `[useEventSub] Subscription error for ${sub.type}:`,
              err,
            );
            const activeDetail = subDiagnosticsRef.current.get(key);
            if (activeDetail) {
              activeDetail.lastError =
                err instanceof Error ? err.message : String(err);
              activeDetail.lastErrorStatus = null;
            }
            queueRetry(key);
          }
          if (i < entries.length - 1) {
            await sleep(SUBSCRIPTION_STAGGER_MS);
          }
        }
      } finally {
        pendingSubscribes = false;
        if (
          pendingKeysQueue.length > 0 &&
          active &&
          sessionIdRef.current === sid
        ) {
          const queued = [...pendingKeysQueue];
          pendingKeysQueue = [];
          void subscribeAll(sid, queued);
        } else {
          scheduleRetries();
        }
      }
    };

    const connect = (targetUrl: string, isTwitchReconnect = false) => {
      if (!active) return;
      const socketId = ++activeSocketId;
      conn.status = isTwitchReconnect ? "reconnecting" : "connecting";
      conn.url = targetUrl;
      conn.nextReconnectAt = null;
      const currentWs = new WebSocket(targetUrl);
      ws = currentWs;

      currentWs.onopen = () => {
        reconnectDelay = 1000;
      };

      currentWs.onmessage = async (event) => {
        if (!active) return;
        if (ws !== currentWs) return;
        conn.lastMessageAt = Date.now();
        let data: any;
        try {
          data = JSON.parse(event.data as string);
        } catch {
          return;
        }

        const msgType: string | undefined = data?.metadata?.message_type;

        if (msgType === "notification") {
          conn.lastNotificationAt = Date.now();
          conn.notificationCount += 1;
          resetKeepalive(10, socketId);
          const subType: string | undefined = data?.payload?.subscription?.type;
          if (subType) {
            const incomingCondition =
              data?.payload?.subscription?.condition ?? {};
            const key = `${subType}:${JSON.stringify(incomingCondition)}`;
            let sub = subscriptionsRef.current.get(key);
            if (!sub) {
              const prefix = `${subType}:`;
              const matches: Subscription[] = [];
              for (const [k, v] of subscriptionsRef.current) {
                if (
                  k.startsWith(prefix) &&
                  conditionsEqual(
                    parseConditionFromKey(k, subType),
                    incomingCondition,
                  )
                ) {
                  matches.push(v);
                }
              }
              if (matches.length === 1) {
                sub = matches[0];
              } else if (matches.length > 1) {
                console.warn(
                  "[useEventSub] Ambiguous notification for",
                  subType,
                  "- matching subscriptions have identical conditions, dropping event",
                );
              }
            }
            console.log("[EventSub] notification:", subType, "found:", !!sub);
            sub?.onNotification(data.payload.event);
          }
        } else if (msgType === "session_welcome") {
          const session = data.payload?.session;
          const sid: string | undefined = session?.id;
          const keepaliveTimeout: number =
            session?.keepalive_timeout_seconds ?? 10;
          if (!sid) return;
          setSessionId(sid);
          sessionIdRef.current = sid;
          conn.sessionId = sid;
          conn.connectedAt = Date.now();
          conn.status = "connected";
          conn.lastKeepaliveTimeoutSeconds = keepaliveTimeout;
          conn.nextReconnectAt = null;
          conn.reconnectAttempts = 0;

          const activeKeys = new Set(subscriptionsRef.current.keys());
          for (const key of subDiagnosticsRef.current.keys()) {
            if (!activeKeys.has(key)) subDiagnosticsRef.current.delete(key);
          }
          for (const key of subscribedKeys.keys()) {
            if (!activeKeys.has(key)) subscribedKeys.delete(key);
          }
          for (const key of retryQueue.keys()) {
            if (!activeKeys.has(key)) retryQueue.delete(key);
          }
          for (const key of retryBackoff.keys()) {
            if (!activeKeys.has(key)) retryBackoff.delete(key);
          }

          if (isTwitchReconnect) {
            // Twitch migrates existing subscriptions to the new session.
            // Keep our local tracking in sync instead of resubscribing.
            // Only keys that were actually registered with the old session
            // migrated. Pending keys stay pending so subscribeAll registers
            // them against the new session.
            for (const [key] of subscribedKeys) {
              subscribedKeys.set(key, sid);
            }
            const migratedKeys = new Set(subscribedKeys.keys());
            for (const [key, detail] of subDiagnosticsRef.current) {
              if (!migratedKeys.has(key) || detail.permanentFailure) continue;
              detail.status = "connected";
            }
            setSubscriptionStatuses((prev) => {
              const next = new Map(prev);
              for (const [key, status] of next) {
                const detail = subDiagnosticsRef.current.get(key);
                if (
                  !migratedKeys.has(key) ||
                  detail?.permanentFailure ||
                  status === "scope_error"
                ) {
                  continue;
                }
                next.set(key, "connected");
              }
              return next;
            });
          } else {
            subscribedKeys.clear();
            for (const [key, detail] of subDiagnosticsRef.current) {
              if (detail.permanentFailure) continue;
              detail.status = "pending";
              detail.nextRetryAt = retryQueue.get(key) ?? null;
            }
            setSubscriptionStatuses((prev) => {
              const next = new Map<string, SubscriptionStatus>();
              for (const [key, status] of prev) {
                if (subDiagnosticsRef.current.get(key)?.permanentFailure) {
                  next.set(key, status);
                }
              }
              return next;
            });
          }

          resetKeepalive(keepaliveTimeout, socketId);
          await subscribeAll(sid);
        } else if (msgType === "session_keepalive") {
          const keepaliveTimeout: number =
            data.payload?.session?.keepalive_timeout_seconds ?? 10;
          conn.lastKeepaliveAt = Date.now();
          conn.lastKeepaliveTimeoutSeconds = keepaliveTimeout;
          resetKeepalive(keepaliveTimeout, socketId);
        } else if (msgType === "session_reconnect") {
          const reconnectUrl: string | undefined =
            data?.payload?.session?.reconnect_url;
          conn.status = "reconnecting";
          conn.url = reconnectUrl ?? WS_URL;
          // Detach the old socket before closing. Its onclose handler ignores
          // events once `ws !== currentWs`, which prevents a duplicate
          // reconnect or reset of the new session.
          ws = null;
          currentWs.close(1000, "reconnect requested by server");
          if (active) connect(reconnectUrl ?? WS_URL, true);
        } else if (msgType === "revocation") {
          const revokedStatus = data.payload?.subscription?.status;
          conn.lastError = `Subscription revoked${revokedStatus ? `: ${revokedStatus}` : ""}`;
          conn.lastErrorAt = Date.now();
          console.warn("[useEventSub] Subscription revoked:", revokedStatus);
        }
      };

      currentWs.onerror = () => {
        conn.lastError = "WebSocket error";
        conn.lastErrorAt = Date.now();
        console.error("[useEventSub] WebSocket error");
      };

      currentWs.onclose = (evt) => {
        // Ignore events from a socket that has already been replaced by a
        // newer one. This prevents an old socket from clearing the new session
        // state after a Twitch-managed reconnect.
        if (ws !== currentWs) return;
        if (keepaliveTimer) clearTimeout(keepaliveTimer);
        if (!active) return;
        sessionIdRef.current = null;
        setSessionId(null);
        conn.sessionId = null;
        conn.connectedAt = null;
        conn.lastCloseCode = typeof evt.code === "number" ? evt.code : null;
        conn.lastCloseReason = evt.reason || null;
        conn.lastError = `WebSocket closed${evt.code ? ` (code ${evt.code})` : ""}${evt.reason ? `: ${evt.reason}` : ""}`;
        conn.lastErrorAt = Date.now();
        conn.status = "reconnecting";
        const delay = Math.min(reconnectDelay, MAX_RECONNECT_DELAY_MS);
        conn.nextReconnectAt = Date.now() + delay;
        conn.reconnectAttempts += 1;
        for (const detail of subDiagnosticsRef.current.values()) {
          if (detail.status === "connected" || detail.status === "pending") {
            detail.status = "error";
          }
        }
        setSubscriptionStatuses((prev) => {
          const next = new Map(prev);
          for (const [key, status] of next) {
            if (status === "connected" || status === "pending") {
              next.set(key, "error");
            }
          }
          return next;
        });
        reconnectTimer = setTimeout(() => {
          conn.nextReconnectAt = null;
          reconnectDelay *= 2;
          connect(targetUrl, false);
        }, delay);
      };
    };

    connect(WS_URL, false);

    let debouncedKeys: string[] = [];
    triggerResubscribeRef.current = (keys?: string[]) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      if (keys) debouncedKeys.push(...keys);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (active && sessionIdRef.current === sid) {
          const keysToSubscribe =
            debouncedKeys.length > 0 ? [...new Set(debouncedKeys)] : undefined;
          debouncedKeys = [];
          void subscribeAll(sid, keysToSubscribe);
        } else {
          debouncedKeys = [];
        }
      }, 300);
    };

    return () => {
      active = false;
      abortCtrl.abort();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (keepaliveTimer) clearTimeout(keepaliveTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      triggerResubscribeRef.current = null;
      sessionIdRef.current = null;
      conn.enabled = false;
      conn.status = "disabled";
      conn.sessionId = null;
      conn.connectedAt = null;
      conn.nextReconnectAt = null;
      ws?.close(1000, "hook unmounting");
    };
  }, [accessToken, clientId, enabled, setSubStatus]);

  const getConnectionDiagnostics =
    useCallback((): EventSubConnectionDiagnostics => {
      const conn = connectionRef.current!;
      return {
        capturedAt: Date.now(),
        enabled: conn.enabled,
        status: conn.status,
        url: conn.url,
        sessionId: sessionIdRef.current ?? conn.sessionId,
        connectedAt: conn.connectedAt,
        lastMessageAt: conn.lastMessageAt,
        lastKeepaliveAt: conn.lastKeepaliveAt,
        lastKeepaliveTimeoutSeconds: conn.lastKeepaliveTimeoutSeconds,
        lastNotificationAt: conn.lastNotificationAt,
        notificationCount: conn.notificationCount,
        lastCloseCode: conn.lastCloseCode,
        lastCloseReason: conn.lastCloseReason,
        lastError: conn.lastError,
        lastErrorAt: conn.lastErrorAt,
        reconnectAttempts: conn.reconnectAttempts,
        nextReconnectAt: conn.nextReconnectAt,
        accessTokenPresent: Boolean(accessTokenRef.current),
        clientIdPresent: Boolean(clientIdRef.current),
        subscriptions: Array.from(subDiagnosticsRef.current.entries())
          .filter(([key]) => subscriptionsRef.current.has(key))
          .map(([, detail]) => ({
            ...detail,
            condition: { ...detail.condition },
          })),
      };
    }, []);

  return {
    subscribe,
    sessionId,
    subscriptionStatuses,
    getConnectionDiagnostics,
  };
}

/**
 * Resolve a channel name to a numeric ID if needed.
 * Returns the ID unchanged if already numeric.
 */
export { resolveBroadcasterId };
