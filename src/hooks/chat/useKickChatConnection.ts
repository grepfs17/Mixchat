import { useCallback, useEffect, useRef, useState } from "react";
import type { KickChannelInfo, KickModerationEvent } from "../../lib/kick";
import { parseKickChatEvent } from "../../lib/kick";
import type { KickMessage } from "../../lib/kickTypes";
import { getKickChatConnection, getKickHistory } from "../../lib/kickClient";

export interface KickChatConnectionStatus {
  connected: boolean;
  loading: boolean;
  error: string | null;
  reconnecting: boolean;
}

interface KickChatSessionCallbacks {
  onHistory?: (messages: KickMessage[]) => void;
  onMessage?: (message: KickMessage) => void;
  onMessageDeleted?: (messageId: string, moderatorName?: string) => void;
  onUserBanned?: (event: KickModerationEvent) => void;
}

interface KickChatConnectionState {
  isConnected: boolean;
  isLoading: boolean;
  error: string | null;
}

interface PusherFrame {
  eventName: string;
  data: unknown;
  errorMessage?: string;
}

function readPusherFrame(rawData: unknown): PusherFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(rawData));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const frame = parsed as { event?: unknown; data?: unknown };
  const eventName = typeof frame.event === "string" ? frame.event : "";
  if (!eventName) return null;
  if (eventName !== "pusher:error") {
    return { eventName, data: frame.data };
  }
  const errorData =
    frame.data && typeof frame.data === "object"
      ? (frame.data as Record<string, unknown>)
      : null;
  return {
    eventName,
    data: frame.data,
    errorMessage:
      typeof errorData?.message === "string"
        ? errorData.message
        : "Kick chat connection error",
  };
}

function connectKickChatSession(options: {
  channelInfo: KickChannelInfo;
  callbacks: KickChatSessionCallbacks;
  onStatus: (status: KickChatConnectionState) => void;
}): () => void {
  const { channelInfo, callbacks, onStatus } = options;
  let isMounted = true;
  let ws: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryCount = 0;

  getKickHistory(channelInfo.id)
    .then((history) => {
      if (isMounted && history.length > 0) callbacks.onHistory?.(history);
    })
    .catch((err) => {
      console.warn("[KickChat] Failed to load history:", err);
    });

  const scheduleRetry = (message: string) => {
    if (!isMounted) return;
    onStatus({ isConnected: false, isLoading: false, error: message });
    const delay = Math.min(3000 + retryCount * 2000, 30000);
    retryCount += 1;
    retryTimer = setTimeout(() => {
      if (!isMounted) return;
      onStatus({ isConnected: false, isLoading: true, error: null });
      connect();
    }, delay);
  };

  const subscribe = (socket: WebSocket) => {
    socket.send(
      JSON.stringify({
        event: "pusher:subscribe",
        data: {
          auth: "",
          channel: `chatrooms.${channelInfo.chatroomId}.v2`,
        },
      }),
    );
  };

  const handleFrame = (socket: WebSocket, frame: PusherFrame) => {
    const { eventName, data } = frame;
    if (eventName === "pusher:ping") {
      try {
        socket.send(JSON.stringify({ event: "pusher:pong", data: {} }));
      } catch {
        /* socket already closing */
      }
      return;
    }
    if (eventName === "pusher_internal:subscription_succeeded") {
      retryCount = 0;
      onStatus({ isConnected: true, isLoading: false, error: null });
      return;
    }
    if (eventName === "pusher:error") {
      closeAndRetry(socket, frame.errorMessage ?? "Kick chat connection error");
      return;
    }
    const event = parseKickChatEvent(eventName, data);
    if (!event) return;
    if (event.type === "message") callbacks.onMessage?.(event.message);
    else if (event.type === "delete")
      callbacks.onMessageDeleted?.(event.messageId);
    else callbacks.onUserBanned?.(event);
  };

  const closeAndRetry = (socket: WebSocket, message: string) => {
    if (!isMounted) return;
    if (ws === socket) ws = null;
    try {
      socket.close();
    } catch {
      /* ignore */
    }
    scheduleRetry(message);
  };

  const connect = () => {
    if (!isMounted) return;
    if (ws) {
      ws.close();
      ws = null;
    }

    getKickChatConnection(channelInfo.chatroomId)
      .then((connection) => {
        if (!isMounted) return;
        const socket = new WebSocket(
          `wss://ws-${connection.cluster}.pusher.com/app/${connection.appKey}?cluster=${connection.cluster}&protocol=7&client=js&version=8.4.0&flash=false`,
        );
        ws = socket;
        let closed = false;
        const fail = (message: string) => {
          if (!isMounted || closed) return;
          closed = true;
          closeAndRetry(socket, message);
        };
        socket.onopen = () => {
          if (isMounted) subscribe(socket);
        };
        socket.onmessage = (event) => {
          if (!isMounted) return;
          const frame = readPusherFrame(event.data);
          if (frame) handleFrame(socket, frame);
        };
        socket.onerror = () => fail("Connection lost");
        socket.onclose = () => fail("Connection lost");
      })
      .catch((err) => {
        scheduleRetry(
          err instanceof Error ? err.message : "Failed to connect to Kick chat",
        );
      });
  };

  connect();

  return () => {
    isMounted = false;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (ws) {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      ws = null;
    }
  };
}

export function useKickChatConnection(options: {
  slug: string;
  channel?: string;
  channelInfo: KickChannelInfo | null;
  channelLoading: boolean;
  channelError: string | null;
  onHistory?: (messages: KickMessage[]) => void;
  onMessage?: (message: KickMessage) => void;
  onMessageDeleted?: (messageId: string, moderatorName?: string) => void;
  onUserBanned?: (event: KickModerationEvent) => void;
  onConnectionChange?: (state: KickChatConnectionStatus) => void;
}): {
  isConnected: boolean;
  isLoading: boolean;
  error: string | null;
  reload: () => void;
} {
  const {
    slug,
    channel,
    channelInfo,
    channelLoading,
    channelError,
    onHistory,
    onMessage,
    onMessageDeleted,
    onUserBanned,
    onConnectionChange,
  } = options;
  const callbacksRef = useRef({
    onHistory,
    onMessage,
    onMessageDeleted,
    onUserBanned,
  });
  useEffect(() => {
    callbacksRef.current = {
      onHistory,
      onMessage,
      onMessageDeleted,
      onUserBanned,
    };
  }, [onHistory, onMessage, onMessageDeleted, onUserBanned]);

  const onConnectionChangeRef = useRef(onConnectionChange);
  useEffect(() => {
    onConnectionChangeRef.current = onConnectionChange;
  }, [onConnectionChange]);

  const [status, setStatus] = useState<KickChatConnectionState>({
    isConnected: false,
    isLoading: true,
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!channelInfo || !slug) return;
    setStatus({ isConnected: false, isLoading: true, error: null });
    return connectKickChatSession({
      channelInfo,
      callbacks: {
        onHistory: (history) => callbacksRef.current.onHistory?.(history),
        onMessage: (message) => callbacksRef.current.onMessage?.(message),
        onMessageDeleted: (messageId) =>
          callbacksRef.current.onMessageDeleted?.(messageId),
        onUserBanned: (event) => callbacksRef.current.onUserBanned?.(event),
      },
      onStatus: setStatus,
    });
    // callbacks are read through refs so only the session identity reconnects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, channel, channelInfo, reloadKey]);

  useEffect(() => {
    onConnectionChangeRef.current?.({
      connected: status.isConnected,
      loading: channelLoading || status.isLoading,
      error: channelError ?? status.error,
      reconnecting: false,
    });
  }, [status, channelLoading, channelError]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  return {
    isConnected: status.isConnected,
    isLoading: status.isLoading,
    error: status.error,
    reload,
  };
}
