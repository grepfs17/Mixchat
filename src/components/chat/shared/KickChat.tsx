import React, { useEffect, useMemo, useRef, useState } from "react";
import { AiOutlineLoading3Quarters } from "react-icons/ai";
import type { ChatFont } from "../../../lib/types";
import { FONT_FAMILY_MAP, getMaxDisplayedMessages } from "../../../lib/types";
import type { KickChannelInfo, KickModerationEvent } from "../../../lib/kick";
import {
  getUnmatchedKickOptimistic,
  type KickMessage,
} from "../../../lib/kickTypes";
import { useScrollToBottomOnKeyboard } from "../../../hooks/chat/useScrollToBottomOnKeyboard";
import { useLazyChatHistory } from "../../../hooks/chat/useLazyChatHistory";
import { useFirstMessageIds } from "../../../hooks/chat/useFirstMessageIds";
import { useKickChatConnection } from "../../../hooks/chat/useKickChatConnection";
import { KickMessageContent } from "./KickMessageContent";

interface KickChatProps {
  slug: string;
  channel?: string;
  channelInfo: KickChannelInfo | null;
  channelLoading?: boolean;
  channelError?: string | null;
  onRetryChannel?: () => void;
  messages: KickMessage[];
  optimisticMessages?: KickMessage[];
  fontSize?: number;
  chatFont?: ChatFont;
  splitChatEnabled?: boolean;
  onHistory?: (messages: KickMessage[]) => void;
  onMessage?: (message: KickMessage) => void;
  onMessageDeleted?: (messageId: string, moderatorName?: string) => void;
  onUserBanned?: (event: KickModerationEvent) => void;
  onConnectionChange?: (state: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  }) => void;
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  onOpenTimeout?: (userId: string, username: string) => void;
  enableLazyHistory?: boolean;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
}

function KickChatLoadingState({ label }: { label: string }) {
  return (
    <div className="kick-chat-status">
      <AiOutlineLoading3Quarters
        className="animate-spin"
        style={{ marginRight: 6 }}
      />
      {label}
    </div>
  );
}

function KickChatErrorState({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div className="kick-chat-status kick-chat-error">
      <div>⚠️ {error}</div>
      <button type="button" className="kick-chat-reload-btn" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function KickChatList({
  containerRef,
  splitChatEnabled,
  fontSize,
  chatFont,
  isConnected,
  messages,
  onUsernameClick,
  onOpenTimeout,
  onScrollToMessage,
  markFirstMessages,
  firstMessageIds,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  splitChatEnabled?: boolean;
  fontSize?: number;
  chatFont?: ChatFont;
  isConnected: boolean;
  messages: KickMessage[];
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  onOpenTimeout?: (userId: string, username: string) => void;
  onScrollToMessage: (id: string) => void;
  markFirstMessages: boolean;
  firstMessageIds: ReadonlySet<string>;
}) {
  return (
    <div
      ref={containerRef}
      className={`kick-chat-container${splitChatEnabled ? " split-chat" : ""}`}
      style={
        {
          "--chat-font-size": `${fontSize ?? 14}px`,
          "--chat-font-family": FONT_FAMILY_MAP[chatFont ?? "inter"],
        } as React.CSSProperties
      }
    >
      {!isConnected && (
        <div className="kick-chat-placeholder">
          Reconnecting to Kick chat...
        </div>
      )}
      {isConnected && messages.length === 0 && (
        <div className="kick-chat-placeholder">Waiting for messages...</div>
      )}
      {messages.map((msg, index) => (
        <KickMessageContent
          key={msg.id}
          msg={msg}
          index={index}
          variant="standalone"
          onUsernameClick={onUsernameClick}
          onOpenTimeout={onOpenTimeout}
          onScrollToMessage={onScrollToMessage}
          showFirstMessage={
            markFirstMessages && firstMessageIds.has(`kick:${msg.id}`)
          }
        />
      ))}
    </div>
  );
}

function mapStoredKickMessage(message: {
  id: string;
  author?: string;
  content?: string;
  timestamp?: Date;
}): KickMessage {
  const stored = message as unknown as Record<string, unknown>;
  return {
    ...(stored as unknown as KickMessage),
    id: String(stored.id),
    platform: "kick",
    author: String(stored.author ?? ""),
    content: String(stored.content ?? ""),
    timestamp:
      stored.timestamp instanceof Date
        ? stored.timestamp
        : new Date(String(stored.timestamp ?? Date.now())),
    userId:
      typeof stored.userId === "string"
        ? stored.userId
        : typeof stored.authorId === "string"
          ? stored.authorId
          : undefined,
    authorId:
      typeof stored.authorId === "string"
        ? stored.authorId
        : typeof stored.userId === "string"
          ? stored.userId
          : undefined,
    messageType: (stored.messageType as KickMessage["messageType"]) ?? "chat",
  } as KickMessage;
}

function mergeRenderedMessages(
  olderMessages: KickMessage[],
  liveMessages: KickMessage[],
): KickMessage[] {
  if (olderMessages.length === 0) return liveMessages;
  const liveIds = new Set(liveMessages.map((m) => m.id));
  const older = olderMessages.filter((m) => !liveIds.has(m.id));
  if (older.length === 0) return liveMessages;
  return [...older, ...liveMessages].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}

function buildLiveMessages(
  messages: KickMessage[],
  optimisticMessages: KickMessage[] | undefined,
): KickMessage[] {
  const unmatched = getUnmatchedKickOptimistic(
    messages,
    optimisticMessages ?? [],
  );
  const merged = unmatched.length > 0 ? [...messages, ...unmatched] : messages;
  return [...merged].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}

export default function KickChat({
  slug,
  channel,
  channelInfo,
  channelLoading = false,
  channelError = null,
  onRetryChannel,
  messages,
  optimisticMessages,
  fontSize,
  chatFont,
  splitChatEnabled,
  onHistory,
  onMessage,
  onMessageDeleted,
  onUserBanned,
  onConnectionChange,
  onUsernameClick,
  onOpenTimeout,
  enableLazyHistory = true,
  markFirstMessages = false,
  streamStartedAt = null,
}: KickChatProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const { isConnected, isLoading, error, reload } = useKickChatConnection({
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
  });

  const liveMessages = useMemo(
    () => buildLiveMessages(messages, optimisticMessages),
    [messages, optimisticMessages],
  );

  const { history: olderMessages } = useLazyChatHistory<KickMessage>({
    channel,
    enabled: enableLazyHistory && !!slug,
    live: liveMessages,
    platforms: ["kick"],
    containerRef: messagesContainerRef,
    keyOf: (msg) => `kick:${msg.id}`,
    timestampOf: (msg) =>
      msg.timestamp instanceof Date
        ? msg.timestamp.getTime()
        : new Date(msg.timestamp).getTime(),
    isOptimistic: (msg) => msg.optimistic === true,
    mapStored: mapStoredKickMessage,
    maxHistory: getMaxDisplayedMessages(),
    liveCap: getMaxDisplayedMessages(),
  });

  const renderedMessages = useMemo(
    () => mergeRenderedMessages(olderMessages, liveMessages),
    [olderMessages, liveMessages],
  );

  const streamStartMs = streamStartedAt ? streamStartedAt.getTime() : undefined;
  const firstScanScope = `${channel ?? ""}:${streamStartMs ?? "session"}`;
  const firstScanItems = useMemo(
    () =>
      renderedMessages.map((msg) => ({
        key: `kick:${msg.id}`,
        authorKey: `kick:${msg.author.toLowerCase()}`,
        timeMs: new Date(msg.timestamp).getTime(),
      })),
    [renderedMessages],
  );
  const firstMessageIds = useFirstMessageIds(
    firstScanItems,
    firstScanScope,
    streamStartMs,
  );

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      setIsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 85);
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, [isLoading, error, isConnected, channelInfo]);

  useEffect(() => {
    if (!isAtBottom) return;
    const el = messagesContainerRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [renderedMessages, isAtBottom]);

  useScrollToBottomOnKeyboard(messagesContainerRef);

  const handleReload = () => {
    if (!channelInfo) {
      onRetryChannel?.();
      return;
    }
    reload();
  };

  const handleScrollToMessage = (targetId: string) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(targetId)}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("message-highlight");
    setTimeout(() => el.classList.remove("message-highlight"), 2000);
  };

  if (!channelInfo) {
    if (channelError && !channelLoading) {
      return (
        <KickChatErrorState
          error={channelError}
          onRetry={() => onRetryChannel?.()}
        />
      );
    }
    return <KickChatLoadingState label="Connecting to Kick chat..." />;
  }

  if (isLoading && renderedMessages.length === 0) {
    return <KickChatLoadingState label="Connecting to Kick chat..." />;
  }
  if (error && renderedMessages.length === 0) {
    return <KickChatErrorState error={error} onRetry={handleReload} />;
  }

  return (
    <div ref={containerRef} className="kick-chat-outer">
      {error && (
        <div className="kick-chat-error-banner">
          <span>⚠️ {error}</span>
          <button
            type="button"
            className="kick-chat-reload-btn"
            onClick={handleReload}
          >
            Reload
          </button>
        </div>
      )}
      <KickChatList
        containerRef={messagesContainerRef}
        splitChatEnabled={splitChatEnabled}
        fontSize={fontSize}
        chatFont={chatFont}
        isConnected={isConnected}
        messages={renderedMessages}
        onUsernameClick={onUsernameClick}
        onOpenTimeout={onOpenTimeout}
        onScrollToMessage={handleScrollToMessage}
        markFirstMessages={markFirstMessages}
        firstMessageIds={firstMessageIds}
      />
    </div>
  );
}
