import React, { useEffect, useMemo, useRef, useState } from "react";
import { AiOutlineLoading3Quarters } from "react-icons/ai";
import type { ChatFont } from "../../../lib/types";
import { FONT_FAMILY_MAP, getMaxDisplayedMessages } from "../../../lib/types";
import { useScrollToBottomOnKeyboard } from "../../../hooks/chat/useScrollToBottomOnKeyboard";
import { useLazyChatHistory } from "../../../hooks/chat/useLazyChatHistory";
import { useFirstMessageIds } from "../../../hooks/chat/useFirstMessageIds";
import { saveMessage } from "../../../lib/chatHistoryStorage";
import { TikTokMessageContent } from "./TikTokMessageContent";
import type { TikTokMessage } from "../unified/types";

interface TikTokChatProps {
  username: string;
  channel?: string;
  onMessages?: (messages: TikTokMessage[]) => void;
  optimisticMessages?: TikTokMessage[];
  fontSize?: number;
  chatFont?: ChatFont;
  splitChatEnabled?: boolean;
  onConnectionChange?: (state: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  }) => void;
  onCanSendChange?: (canSend: boolean) => void;
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  enableLazyHistory?: boolean;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
}

interface SSEConnectedEvent {
  messages: TikTokMessage[];
  count: number;
  canSend?: boolean;
}

interface SSEUpdateEvent {
  message: TikTokMessage;
}

interface SSEErrorEvent {
  error: string;
}

interface SSEEndEvent {
  reason: string;
}

function getTextContent(m: TikTokMessage) {
  return m.parts.map((p) => p.text || "").join("");
}

const EMPTY_KEY_SET: ReadonlySet<string> = new Set();

function parseSseMessage(msg: any): TikTokMessage {
  return {
    id: String(msg.id),
    author: String(msg.author ?? "Unknown"),
    authorChannelId: msg.authorChannelId,
    badges: Array.isArray(msg.badges) ? msg.badges : undefined,
    parts: (msg.parts || []).map((p: any) => ({
      type: "text" as const,
      text: String(p?.text ?? ""),
    })),
    timestamp: new Date(msg.timestamp),
    messageType: msg.messageType,
    giftName: msg.giftName,
    giftCount: msg.giftCount,
    diamondCount: msg.diamondCount,
    diamondTotal: msg.diamondTotal,
    authorIsModerator: msg.authorIsModerator,
    authorIsOwner: msg.authorIsOwner,
    authorIsMember: msg.authorIsMember,
    optimistic: msg.optimistic === true,
  };
}

function TikTokChatLoadingState() {
  return (
    <div className="tt-chat-status">
      <AiOutlineLoading3Quarters className="animate-spin" /> Connecting to
      TikTok chat...
    </div>
  );
}

function TikTokChatErrorState({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div className="tt-chat-status tt-chat-error">
      <div>⚠️ {error}</div>
      <button
        type="button"
        className="tt-chat-reload-btn"
        onClick={onRetry}
        style={{ marginTop: "8px" }}
      >
        Retry
      </button>
    </div>
  );
}

function TikTokChatBanners({
  error,
  onReload,
}: {
  error: string | null;
  onReload: () => void;
}) {
  if (!error) return null;
  return (
    <div className="tt-chat-error-banner">
      <span>⚠️ {error}</span>
      <button
        type="button"
        className="tt-chat-reload-btn"
        onClick={onReload}
      >
        Reload
      </button>
    </div>
  );
}

function TikTokChatMessageList({
  containerRef,
  splitChatEnabled,
  fontSize,
  chatFont,
  isConnected,
  messages,
  onUsernameClick,
  firstMessageKeys,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  splitChatEnabled?: boolean;
  fontSize?: number;
  chatFont?: ChatFont;
  isConnected: boolean;
  messages: TikTokMessage[];
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  firstMessageKeys: ReadonlySet<string>;
}) {
  return (
    <div
      ref={containerRef}
      className={`tt-chat-container${splitChatEnabled ? " split-chat" : ""}`}
      style={
        {
          "--chat-font-size": `${fontSize}px`,
          "--chat-font-family": FONT_FAMILY_MAP[chatFont ?? "inter"],
        } as React.CSSProperties
      }
    >
      {!isConnected && (
        <div className="tt-chat-placeholder">Reconnecting to TikTok chat...</div>
      )}
      {isConnected && messages.length === 0 && (
        <div className="tt-chat-placeholder">Waiting for messages...</div>
      )}
      {messages.map((msg, index) => (
        <TikTokMessageContent
          key={msg.id}
          msg={msg}
          index={index}
          variant="standalone"
          onUsernameClick={onUsernameClick}
          showFirstMessage={firstMessageKeys.has(`tiktok:${msg.id}`)}
        />
      ))}
    </div>
  );
}

export default function TikTokChat({
  username,
  channel,
  onMessages,
  optimisticMessages,
  fontSize,
  chatFont,
  splitChatEnabled,
  onConnectionChange,
  onCanSendChange,
  onUsernameClick,
  enableLazyHistory = true,
  markFirstMessages = false,
  streamStartedAt = null,
}: TikTokChatProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<TikTokMessage[]>([]);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const eventSourceRef = useRef<EventSource | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const mergedMessages = useMemo(() => {
    if (!optimisticMessages?.length) return messages;
    const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase();
    const realKeys = new Set(
      messages.map(
        (m) => `${norm(getTextContent(m))}|${m.messageType || ""}`,
      ),
    );
    const unmatched = optimisticMessages.filter(
      (opt) =>
        !realKeys.has(
          `${norm(getTextContent(opt))}|${opt.messageType || ""}`,
        ),
    );
    return unmatched.length ? [...messages, ...unmatched] : messages;
  }, [messages, optimisticMessages]);

  const { history: olderMessages } = useLazyChatHistory<TikTokMessage>({
    channel,
    enabled: enableLazyHistory && !!username,
    live: mergedMessages,
    platforms: ["tiktok"],
    containerRef: messagesContainerRef,
    keyOf: (msg) => `tiktok:${msg.id}`,
    timestampOf: (msg) => msg.timestamp.getTime(),
    isOptimistic: (msg) => msg.optimistic === true,
    mapStored: (message) => {
      const stored = message as unknown as Record<string, unknown>;
      const parts = stored.parts as
        | Array<{ type?: string; text?: string }>
        | undefined;
      return {
        id: String(stored.id),
        author: String(stored.author ?? ""),
        authorChannelId: stored.authorChannelId as string | undefined,
        badges: Array.isArray(stored.badges)
          ? (stored.badges as string[])
          : undefined,
        parts:
          Array.isArray(parts) && parts.length > 0
            ? parts.map((p) => ({
                type: "text" as const,
                text: String(p?.text ?? ""),
              }))
            : [{ type: "text", text: String(stored.content ?? "") }],
        timestamp:
          message.timestamp instanceof Date
            ? message.timestamp
            : new Date(message.timestamp),
        messageType: stored.messageType as string | undefined,
        giftName: stored.giftName as string | undefined,
        giftCount: stored.giftCount as number | undefined,
        diamondCount: stored.diamondCount as number | undefined,
        diamondTotal: stored.diamondTotal as number | undefined,
        authorIsModerator: stored.authorIsModerator as boolean | undefined,
        authorIsOwner: stored.authorIsOwner as boolean | undefined,
        authorIsMember: stored.authorIsMember as boolean | undefined,
      };
    },
    maxHistory: getMaxDisplayedMessages(),
    liveCap: getMaxDisplayedMessages(),
  });

  const renderedMessages = useMemo(() => {
    if (olderMessages.length === 0) return mergedMessages;
    const liveIds = new Set(mergedMessages.map((m) => m.id));
    const older = olderMessages.filter((m) => !liveIds.has(m.id));
    return older.length === 0 ? mergedMessages : [...older, ...mergedMessages];
  }, [olderMessages, mergedMessages]);

  const streamStartMs = streamStartedAt
    ? streamStartedAt.getTime()
    : undefined;
  const firstScanScope = `${channel ?? ""}:${streamStartMs ?? "session"}`;
  const firstScanItems = useMemo(
    () =>
      renderedMessages.map((msg) => ({
        key: `tiktok:${msg.id}`,
        authorKey: `tiktok:${msg.author.toLowerCase()}`,
        timeMs: msg.timestamp.getTime(),
      })),
    [renderedMessages],
  );
  const firstMessageIds = useFirstMessageIds(
    firstScanItems,
    firstScanScope,
    streamStartMs,
  );

  const prevSessionRef = useRef<{
    username: string | null;
    channel: string | undefined;
  } | null>(null);

  useEffect(() => {
    if (!username) return () => {};

    let isMounted = true;
    const probeAbort = new AbortController();
    const sessionChanged =
      prevSessionRef.current?.username !== username ||
      prevSessionRef.current?.channel !== channel;
    prevSessionRef.current = { username, channel };
    retryCountRef.current = 0;
    errorRef.current = null;
    setIsLoading(true);
    setIsConnected(false);
    setError(null);
    onCanSendChange?.(false);
    if (sessionChanged) setMessages([]);

    const connect = async () => {
      if (!isMounted) return;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      const sseUrl = `/api/tiktok-stream-chat?username=${encodeURIComponent(username)}`;

      try {
        const probeRes = await fetch(sseUrl, {
          method: "GET",
          signal: probeAbort.signal,
        });
        if (!probeRes.ok) {
          let errorMsg = `Connection failed (${probeRes.status})`;
          try {
            const errData = await probeRes.json();
            if (errData.error) errorMsg = errData.error;
          } catch {}
          if (!isMounted) return;
          setIsConnected(false);
          setIsLoading(false);
          setError(errorMsg);
          errorRef.current = errorMsg;
          const isPermanentClientError =
            probeRes.status >= 400 &&
            probeRes.status < 500 &&
            probeRes.status !== 429;
          if (isPermanentClientError) return;
          const delay = Math.min(5000 + retryCountRef.current * 5000, 60000);
          retryCountRef.current++;
          reconnectTimerRef.current = setTimeout(() => {
            if (isMounted) {
              setError(null);
              errorRef.current = null;
              setIsLoading(true);
              connect();
            }
          }, delay);
          return;
        }
        probeRes.body?.cancel();
      } catch (err) {
        if (probeAbort.signal.aborted) return;
      }

      if (!isMounted) return;

      const es = new EventSource(sseUrl);
      eventSourceRef.current = es;

      es.addEventListener("connected", (e: Event) => {
        if (!isMounted) return;
        const data = JSON.parse((e as MessageEvent).data) as SSEConnectedEvent;
        onCanSendChange?.(Boolean(data.canSend));
        const fetchedMessages = (data.messages || []).map(parseSseMessage);

        if (channel !== undefined) {
          for (const m of fetchedMessages) {
            saveMessage(
              {
                id: m.id,
                platform: "tiktok",
                author: m.author,
                content: getTextContent(m),
                parts: m.parts,
                timestamp: m.timestamp,
                authorChannelId: m.authorChannelId,
                badges: m.badges as any,
                messageType: m.messageType as any,
              } as any,
              channel,
            );
          }
        }

        setMessages((prev) => {
          const uniqueMap = new Map<string, TikTokMessage>();
          for (const m of prev) uniqueMap.set(m.id, m);
          for (const m of fetchedMessages) uniqueMap.set(m.id, m);
          const merged = Array.from(uniqueMap.values()).sort(
            (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
          );
          const max = getMaxDisplayedMessages();
          return merged.length > max ? merged.slice(-max) : merged;
        });
        setIsConnected(true);
        setIsLoading(false);
        setError(null);
        errorRef.current = null;
        retryCountRef.current = 0;
      });

      es.addEventListener("message", (e: Event) => {
        if (!isMounted) return;
        const msg = parseSseMessage(JSON.parse((e as MessageEvent).data));

        if (channel !== undefined) {
          saveMessage(
            {
              id: msg.id,
              platform: "tiktok",
              author: msg.author,
              content: getTextContent(msg),
              parts: msg.parts,
              timestamp: msg.timestamp,
              authorChannelId: msg.authorChannelId,
              badges: msg.badges as any,
              messageType: msg.messageType as any,
            } as any,
            channel,
          );
        }

        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          const next = [...prev, msg];
          const max = getMaxDisplayedMessages();
          return next.length > max ? next.slice(-max) : next;
        });
      });

      es.addEventListener("update", (e: Event) => {
        if (!isMounted) return;
        const payload = JSON.parse((e as MessageEvent).data) as
          | SSEUpdateEvent
          | TikTokMessage;
        const msg = parseSseMessage(
          "message" in payload ? payload.message : payload,
        );
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === msg.id);
          if (idx === -1) {
            const next = [...prev, msg];
            const max = getMaxDisplayedMessages();
            return next.length > max ? next.slice(-max) : next;
          }
          const next = [...prev];
          next[idx] = msg;
          return next;
        });
      });

      es.addEventListener("stream-error", (e: Event) => {
        if (!isMounted) return;
        let errorMsg: string;
        try {
          const data = JSON.parse((e as MessageEvent).data) as SSEErrorEvent;
          errorMsg = data.error;
        } catch {
          errorMsg = "Connection lost";
        }
        setIsConnected(false);
        setIsLoading(false);
        setError(errorMsg);
        errorRef.current = errorMsg;
        es.close();
        eventSourceRef.current = null;

        const delay = Math.min(3000 + retryCountRef.current * 2000, 30000);
        retryCountRef.current++;
        reconnectTimerRef.current = setTimeout(() => {
          if (isMounted) {
            setError(null);
            errorRef.current = null;
            connect();
          }
        }, delay);
      });

      es.addEventListener("end", (e: Event) => {
        if (!isMounted) return;
        const data = JSON.parse((e as MessageEvent).data) as SSEEndEvent;
        console.log("[TikTokChat] Stream ended:", data.reason);
        setIsConnected(false);
        setIsLoading(false);
        setError("Live stream has ended");
        es.close();
        eventSourceRef.current = null;
      });

      es.onerror = () => {
        if (!isMounted) return;
        retryCountRef.current++;
        setIsConnected(false);
        if (!errorRef.current) {
          setError("Connection lost");
          errorRef.current = "Connection lost";
        }
        setIsLoading(false);

        if (retryCountRef.current > 5) {
          es.close();
          eventSourceRef.current = null;
          const delay = Math.min(3000 + retryCountRef.current * 2000, 30000);
          reconnectTimerRef.current = setTimeout(() => {
            if (isMounted) {
              setError(null);
              errorRef.current = null;
              setIsLoading(true);
              connect();
            }
          }, delay);
        }
      };
    };

    connect();

    return () => {
      isMounted = false;
      probeAbort.abort();
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, channel, reloadKey]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      setIsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 85);
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, [isLoading, error, isConnected]);

  useEffect(() => {
    if (!isAtBottom) return;
    const el = messagesContainerRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [renderedMessages, isAtBottom]);

  useScrollToBottomOnKeyboard(messagesContainerRef);

  useEffect(() => {
    if (onMessages) onMessages(messages);
  }, [messages, onMessages]);

  useEffect(() => {
    if (onConnectionChange) {
      onConnectionChange({
        connected: isConnected,
        loading: isLoading,
        error,
        reconnecting: false,
      });
    }
  }, [isConnected, isLoading, error, onConnectionChange]);

  const handleReload = () => setReloadKey((k) => k + 1);

  if (isLoading && messages.length === 0) return <TikTokChatLoadingState />;
  if (error && messages.length === 0) {
    return <TikTokChatErrorState error={error} onRetry={handleReload} />;
  }

  return (
    <div ref={containerRef} className="tt-chat-outer">
      <TikTokChatBanners error={error} onReload={handleReload} />
      <TikTokChatMessageList
        containerRef={messagesContainerRef}
        splitChatEnabled={splitChatEnabled}
        fontSize={fontSize}
        chatFont={chatFont}
        isConnected={isConnected}
        messages={renderedMessages}
        onUsernameClick={onUsernameClick}
        firstMessageKeys={markFirstMessages ? firstMessageIds : EMPTY_KEY_SET}
      />
    </div>
  );
}
