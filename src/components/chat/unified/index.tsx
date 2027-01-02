import {
  useEffect,
  useRef,
  useState,
  memo,
  useImperativeHandle,
  useCallback,
  useMemo,
} from "react";
import type { TwitchMessage, ChatFont, Platform } from "../../../lib/types";
import { FONT_FAMILY_MAP, MAX_DISPLAYED_MESSAGES } from "../../../lib/types";
import { useChatTouchGestures } from "../../../hooks/chat/useChatTouchGestures";
import { useChatAutoScroll } from "../../../hooks/chat/useChatAutoScroll";
import { useMentionColorMap } from "../../../hooks/chat/useMentionColorMap";
import { useLazyChatHistory } from "../../../hooks/chat/useLazyChatHistory";
import { useFirstMessageIds } from "../../../hooks/chat/useFirstMessageIds";
import { useModerationContext } from "../../../contexts/ModerationContext";
import { UnifiedTwitchMessageItem } from "./UnifiedTwitchMessageItem";
import { YouTubeMessageItem } from "./YouTubeMessageItem";
import { TikTokMessageItem } from "./TikTokMessageItem";
import MessageMenu from "../shared/MessageMenu";
import TwitchTimeoutDialog from "../shared/TwitchTimeoutDialog";
import YouTubeTimeoutMenu from "../shared/YouTubeTimeoutMenu";
import YouTubeTimeoutDialog from "../shared/YouTubeTimeoutDialog";
import EmoteTooltip from "../shared/EmoteTooltip";
import ChatterHistoryOverlay from "../shared/ChatterHistoryOverlay";
import ScrollToBottomButton from "../shared/ScrollToBottomButton";
import ChatEmptyState from "../shared/ChatEmptyState";
import type {
  UnifiedEntry,
  MessagePart,
  TikTokMessage,
  YTMessage,
} from "./types";
import { getKey, getTime } from "./types";

interface UnifiedChatProps {
  twitchMessages: TwitchMessage[];
  ytMessages: YTMessage[];
  ttMessages?: TikTokMessage[];
  tiktokUsername?: string | null;
  channelName: string;
  ytConnectionState?: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  };
  ytLoading?: boolean;
  ytError?: string | null;
  ttConnectionState?: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  };
  ttLoading?: boolean;
  ttError?: string | null;
  twitchConnected?: boolean;
  onReply?: (message: TwitchMessage) => void;
  onMentionUser?: (username: string) => void;
  onCopyMessage?: () => void;
  currentUserDisplayName?: string;
  fontSize?: number;
  chatFont?: ChatFont;
  splitChatEnabled?: boolean;
  ignoredUsers?: string[];
  showDeletedMessages?: boolean;
  maxDisplayedMessages?: number;
  renderThirdPartyEmotesOnYoutube?: boolean;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
  ref?: React.Ref<UnifiedChatHandle>;
}

export interface UnifiedChatHandle {
  scrollToBottom: () => void;
}

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_TT_MESSAGES: TikTokMessage[] = [];

function getEntryContent(entry: UnifiedEntry): string {
  if (entry.source === "twitch") return (entry.msg as TwitchMessage).content;
  if (entry.source === "tiktok") {
    return (entry.msg as TikTokMessage).parts.map((p) => p.text ?? "").join("");
  }
  return (entry.msg as YTMessage).parts
    .map((p: MessagePart) =>
      p.type === "text" ? (p.text ?? "") : (p.emojiText ?? p.alt ?? ""),
    )
    .join("");
}

function canReplyToEntry(entry: UnifiedEntry): boolean {
  return entry.source === "twitch";
}

interface ChatEmptyStateInfo {
  title: string;
  detail?: string;
  busy: boolean;
}

function getChatEmptyStateInfo({
  channelName,
  twitchConnected,
  ytState,
  ytLoading,
  ttState,
  ttLoading,
}: {
  channelName: string;
  twitchConnected?: boolean;
  ytState: UnifiedChatProps["ytConnectionState"];
  ytLoading?: boolean;
  ttState: UnifiedChatProps["ttConnectionState"];
  ttLoading?: boolean;
}): ChatEmptyStateInfo {
  const isTwitchConnecting = Boolean(channelName) && twitchConnected === false;
  const isYtConnecting =
    !!ytState &&
    !ytState.connected &&
    !ytState.error &&
    (ytState.loading || ytState.reconnecting);
  const isYtSearching = !!ytLoading && !ytState?.connected;
  const isTtConnecting =
    !!ttState &&
    !ttState.connected &&
    !ttState.error &&
    (ttState.loading || ttState.reconnecting);
  const isTtSearching = !!ttLoading && !ttState?.connected;
  const isChatConnected =
    twitchConnected === true || !!ytState?.connected || !!ttState?.connected;
  const hasConnectionInfo =
    twitchConnected !== undefined ||
    ytState !== undefined ||
    ttState !== undefined;
  const busy = hasConnectionInfo && !isChatConnected;

  if (isTwitchConnecting) {
    return {
      title: "Connecting to Twitch chat\u2026",
      detail: "Hang tight, messages will appear here in a moment.",
      busy: true,
    };
  }
  if (isYtConnecting || isYtSearching) {
    return {
      title: "Connecting to YouTube chat\u2026",
      detail: "Hang tight, messages will appear here in a moment.",
      busy: true,
    };
  }
  if (isTtConnecting || isTtSearching) {
    return {
      title: "Connecting to TikTok chat\u2026",
      detail: "Hang tight, messages will appear here in a moment.",
      busy: true,
    };
  }
  if (busy) {
    return {
      title: "Waiting for chat to connect\u2026",
      detail: "Messages will appear here once a platform is connected.",
      busy: true,
    };
  }
  return { title: "No messages yet. Start chatting!", busy: false };
}

function getStreamStartMs(streamStartedAt?: Date | null): number | undefined {
  return streamStartedAt ? streamStartedAt.getTime() : undefined;
}

function firstScanScopeKey(
  channelName: string,
  streamStartMs: number | undefined,
): string {
  return `${channelName}:${streamStartMs ?? "session"}`;
}

function PlatformStatus({
  label,
  connectedLabel,
  state,
  loading,
  error,
}: {
  label: string;
  connectedLabel: string;
  state?: UnifiedChatProps["ytConnectionState"];
  loading?: boolean;
  error?: string | null;
}) {
  if (!state) return null;
  const isLive = state.connected;
  const isReconnecting = !!state.reconnecting;
  const isSseLoading = state.loading && !isLive;
  const isSearching = !!loading && !isLive && !isSseLoading;
  const hasError = state.error || error;

  let statusClass = "platform-status";
  let statusText = label;
  let dotClass = "platform-status-dot";

  if (isReconnecting) {
    statusClass += " platform-status--loading";
    statusText = `${label}: Reconnecting\u2026`;
    dotClass += " platform-status-dot--loading";
  } else if (isLive) {
    statusClass += " platform-status--connected";
    statusText = connectedLabel;
  } else if (isSseLoading) {
    statusClass += " platform-status--loading";
    statusText = `${label}: Connecting\u2026`;
    dotClass += " platform-status-dot--loading";
  } else if (isSearching) {
    statusClass += " platform-status--searching";
    statusText = `${label}: Searching\u2026`;
    dotClass += " platform-status-dot--loading";
  } else if (hasError) {
    statusClass += " platform-status--error";
    statusText = `${label}: ${hasError}`;
  } else {
    statusClass += " platform-status--disconnected";
  }

  return (
    <span className={statusClass}>
      <span className={dotClass} />
      <span className="platform-status-text">{statusText}</span>
    </span>
  );
}

function UnifiedStatusBar({
  twitchConnected,
  ytState,
  ytLoading,
  ytError,
  ttState,
  ttLoading,
  ttError,
}: {
  twitchConnected?: boolean;
  ytState?: UnifiedChatProps["ytConnectionState"];
  ytLoading?: boolean;
  ytError?: string | null;
  ttState?: UnifiedChatProps["ttConnectionState"];
  ttLoading?: boolean;
  ttError?: string | null;
}) {
  const showStatusBar =
    ytState !== undefined ||
    ttState !== undefined ||
    twitchConnected !== undefined;
  if (!showStatusBar) return null;

  return (
    <div className="chat-status-bar">
      <span
        className={`platform-status${twitchConnected ? " platform-status--connected" : " platform-status--disconnected"}`}
      >
        <span className="platform-status-dot" />
        <span className="platform-status-text">Twitch</span>
      </span>
      <PlatformStatus
        label="YouTube"
        connectedLabel="YouTube Live"
        state={ytState}
        loading={ytLoading}
        error={ytError}
      />
      {ttState && (
        <PlatformStatus
          label="TikTok"
          connectedLabel="TikTok Live"
          state={ttState}
          loading={ttLoading}
          error={ttError}
        />
      )}
    </div>
  );
}

const UnifiedChat = ({
  twitchMessages,
  ytMessages,
  ttMessages = EMPTY_TT_MESSAGES,
  tiktokUsername,
  channelName,
  ytConnectionState,
  ytLoading,
  ytError,
  ttConnectionState,
  ttLoading,
  ttError,
  twitchConnected,
  onReply,
  onMentionUser,
  onCopyMessage,
  currentUserDisplayName,
  fontSize = 14,
  chatFont = "inter" as ChatFont,
  splitChatEnabled = false,
  ignoredUsers = EMPTY_STRING_ARRAY,
  showDeletedMessages = false,
  maxDisplayedMessages = MAX_DISPLAYED_MESSAGES,
  renderThirdPartyEmotesOnYoutube = false,
  markFirstMessages = false,
  streamStartedAt = null,
  ref,
}: UnifiedChatProps) => {
  const { onTimeoutUser, onTimeoutYouTubeUser } = useModerationContext();
  const containerRef = useRef<HTMLDivElement>(null);
  const [emoteTooltip, setEmoteTooltip] = useState<{
    url: string;
    name: string;
    source: string;
    x: number;
    y: number;
  } | null>(null);
  const [twitchTimeoutDialog, setTwitchTimeoutDialog] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const [ytTimeoutMenu, setYtTimeoutMenu] = useState<{
    x: number;
    y: number;
    channelId: string;
    username: string;
  } | null>(null);
  const [ytTimeoutDialog, setYtTimeoutDialog] = useState<{
    channelId: string;
    username: string;
  } | null>(null);
  const [messageMenu, setMessageMenu] = useState<{
    x: number;
    y: number;
    entry: UnifiedEntry;
  } | null>(null);
  const [chatterHistory, setChatterHistory] = useState<{
    author: string;
    platform: Platform;
    authorAvatar?: string;
  } | null>(null);

  const handleViewHistory = (
    author: string,
    platform: Platform = "twitch",
    authorAvatar?: string,
  ) => {
    setChatterHistory({ author, platform, authorAvatar });
  };

  const handleUsernameClick = (e: React.MouseEvent, author: string) => {
    e.preventDefault();
    e.stopPropagation();
    onMentionUser?.(author);
  };

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (
        (e.target as HTMLElement | null)?.closest(
          ".mod-context-menu, .yt-timeout-dialog, .yt-timeout-overlay, .tw-timeout-dialog, .tw-timeout-overlay",
        )
      ) {
        return;
      }
      setTwitchTimeoutDialog(null);
      setYtTimeoutMenu(null);
      setMessageMenu(null);
    };
    if (messageMenu || ytTimeoutMenu || twitchTimeoutDialog) {
      window.addEventListener("click", handleClick);
      window.addEventListener("contextmenu", handleClick);
    }
    return () => {
      window.removeEventListener("click", handleClick);
      window.removeEventListener("contextmenu", handleClick);
    };
  }, [messageMenu, ytTimeoutMenu, twitchTimeoutDialog]);

  const ignoredSet = useMemo(
    () => new Set(ignoredUsers.map((u) => u.toLowerCase())),
    [ignoredUsers],
  );

  const entries: UnifiedEntry[] = useMemo(() => {
    const tw: UnifiedEntry[] = twitchMessages.flatMap((m) =>
      !ignoredSet.has(m.author.toLowerCase())
        ? [{ source: "twitch" as const, msg: m }]
        : [],
    );
    const yt: UnifiedEntry[] = ytMessages.flatMap((m) =>
      !ignoredSet.has(m.author.toLowerCase())
        ? [{ source: "youtube" as const, msg: m }]
        : [],
    );
    const tt: UnifiedEntry[] = ttMessages.flatMap((m) =>
      !ignoredSet.has(m.author.toLowerCase())
        ? [{ source: "tiktok" as const, msg: m }]
        : [],
    );
    const merged = [...tw, ...yt, ...tt].sort(
      (a, b) => getTime(a) - getTime(b),
    );
    return merged.length > maxDisplayedMessages
      ? merged.slice(-maxDisplayedMessages)
      : merged;
  }, [
    twitchMessages,
    ytMessages,
    ttMessages,
    ignoredSet,
    maxDisplayedMessages,
  ]);

  // Older messages loaded from IndexedDB (both platforms), kept contiguous
  // with the live window so the timeline never shows a gap.
  const { history: olderEntries } = useLazyChatHistory<UnifiedEntry>({
    channel: channelName,
    enabled: true,
    live: entries,
    containerRef,
    keyOf: getKey,
    timestampOf: getTime,
    isOptimistic: (entry) => entry.msg.optimistic === true,
    isEphemeral: (entry) => entry.msg.messageType === "automod",
    mapStored: (message) => {
      if (message.platform === "youtube") {
        const stored = message as unknown as Record<string, unknown>;
        const parts = stored.parts as YTMessage["parts"] | undefined;
        return {
          source: "youtube",
          msg: {
            ...stored,
            timestamp:
              message.timestamp instanceof Date
                ? message.timestamp
                : new Date(message.timestamp),
            parts:
              Array.isArray(parts) && parts.length > 0
                ? parts
                : [{ type: "text", text: String(stored.content ?? "") }],
          } as YTMessage,
        };
      }
      if (message.platform === "tiktok") {
        const stored = message as unknown as Record<string, unknown>;
        const parts = stored.parts as
          Array<{ type?: string; text?: string }> | undefined;
        return {
          source: "tiktok",
          msg: {
            ...stored,
            timestamp:
              message.timestamp instanceof Date
                ? message.timestamp
                : new Date(message.timestamp),
            parts:
              Array.isArray(parts) && parts.length > 0
                ? parts.map((p) => ({
                    type: "text" as const,
                    text: String(p?.text ?? ""),
                  }))
                : [{ type: "text", text: String(stored.content ?? "") }],
          } as TikTokMessage,
        };
      }
      return { source: "twitch", msg: message as TwitchMessage };
    },
    maxHistory: maxDisplayedMessages,
    liveCap: maxDisplayedMessages,
  });

  const renderedEntries = useMemo(() => {
    if (olderEntries.length === 0) return entries;
    const liveKeys = new Set(entries.map(getKey));
    const older = olderEntries.filter(
      (entry) =>
        !liveKeys.has(getKey(entry)) &&
        !ignoredSet.has(entry.msg.author.toLowerCase()),
    );
    if (older.length === 0) return entries;
    return [...older, ...entries].sort((a, b) => getTime(a) - getTime(b));
  }, [olderEntries, entries, ignoredSet]);

  const streamStartMs = getStreamStartMs(streamStartedAt);
  const firstScanScope = firstScanScopeKey(channelName, streamStartMs);
  const firstScanItems = useMemo(
    () =>
      renderedEntries.map((entry) => ({
        key: getKey(entry),
        authorKey: `${entry.source}:${entry.msg.author.toLowerCase()}`,
        timeMs: getTime(entry),
        isPreloaded:
          entry.source === "twitch" ? entry.msg.isPreloaded : undefined,
      })),
    [renderedEntries],
  );
  const firstMessageIds = useFirstMessageIds(
    firstScanItems,
    firstScanScope,
    streamStartMs,
  );

  const mentionColors = useMentionColorMap(twitchMessages);

  const { isAtBottom, newMessagesCount, scrollToBottom } = useChatAutoScroll({
    containerRef,
    messages: renderedEntries,
  });

  const scrollToMessage = useCallback((targetId: string) => {
    const container = containerRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(targetId)}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("message-highlight");
    setTimeout(() => el.classList.remove("message-highlight"), 2000);
  }, []);

  useImperativeHandle(ref, () => ({ scrollToBottom }));

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "IMG" && target.classList.contains("chat-emote")) {
        const tooltipUrl = target.getAttribute("data-tooltip-url");
        const emoteName = target.getAttribute("data-emote-name") || "Emote";
        const emoteSource =
          target.getAttribute("data-emote-source") || "Twitch";
        const emoteAuthor =
          target.getAttribute("data-emote-author") || undefined;
        if (tooltipUrl) {
          const rect = target.getBoundingClientRect();
          setEmoteTooltip((prev) => {
            if (
              prev &&
              prev.url === tooltipUrl &&
              prev.x === rect.left &&
              prev.y === rect.top
            )
              return prev;
            return {
              url: tooltipUrl,
              name: emoteName,
              source: emoteSource,
              author: emoteAuthor,
              x: rect.left,
              y: rect.top,
            };
          });
        }
      } else {
        setEmoteTooltip(null);
      }
    };
    const el = containerRef.current;
    if (el) {
      el.addEventListener("pointermove", handlePointerMove);
    }
    return () => {
      if (el) {
        el.removeEventListener("pointermove", handlePointerMove);
      }
    };
  }, []);

  const { handleTouchStart, handleTouchEnd, handleTouchMove, handleCopy } =
    useChatTouchGestures<UnifiedEntry>({
      onReply: onReply
        ? (entry) => {
            if (entry.source === "twitch") onReply(entry.msg as TwitchMessage);
          }
        : undefined,
      onLongPress: (entry) =>
        setMessageMenu({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
          entry,
        }),
      onCopyMessage,
      getContent: getEntryContent,
      canReply: canReplyToEntry,
    });

  const ytState = ytConnectionState;
  const ttState = tiktokUsername ? ttConnectionState : undefined;
  const emptyState = getChatEmptyStateInfo({
    channelName,
    twitchConnected,
    ytState,
    ytLoading,
    ttState,
    ttLoading,
  });

  return (
    <div className="unified-chat-wrapper">
      <UnifiedStatusBar
        twitchConnected={twitchConnected}
        ytState={ytState}
        ytLoading={ytLoading}
        ytError={ytError}
        ttState={ttState}
        ttLoading={ttLoading}
        ttError={ttError}
      />
      <div
        ref={containerRef}
        className={`messages-container unified-messages-container${splitChatEnabled ? " split-chat" : ""}`}
        style={
          {
            "--chat-font-size": `${fontSize}px`,
            "--chat-font-family": FONT_FAMILY_MAP[chatFont],
          } as React.CSSProperties
        }
      >
        {renderedEntries.length === 0 && <ChatEmptyState {...emptyState} />}
        {renderedEntries.map((entry, index) => {
          if (entry.source === "twitch") {
            return (
              <UnifiedTwitchMessageItem
                key={getKey(entry)}
                entry={entry}
                index={index}
                entries={renderedEntries}
                currentUserDisplayName={currentUserDisplayName}
                mentionColors={mentionColors}
                showFirstMessage={
                  markFirstMessages && firstMessageIds.has(getKey(entry))
                }
                onReply={onReply}
                onCopyMessage={onCopyMessage}
                onTimeoutMenu={(x, y, userId, username) =>
                  setTwitchTimeoutDialog({ userId, username })
                }
                onMessageMenu={(x, y, e) => setMessageMenu({ x, y, entry: e })}
                onUsernameClick={(e, author) => handleUsernameClick(e, author)}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                onTouchMove={handleTouchMove}
                onScrollToMessage={scrollToMessage}
              />
            );
          }
          if (entry.source === "tiktok") {
            return (
              <TikTokMessageItem
                key={getKey(entry)}
                entry={entry}
                index={index}
                showFirstMessage={
                  markFirstMessages && firstMessageIds.has(getKey(entry))
                }
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                onTouchMove={handleTouchMove}
                onContextMenu={(x, y, e) => setMessageMenu({ x, y, entry: e })}
                onUsernameClick={(e, author) => handleUsernameClick(e, author)}
              />
            );
          }
          return (
            <YouTubeMessageItem
              key={getKey(entry)}
              entry={entry}
              index={index}
              showFirstMessage={
                markFirstMessages && firstMessageIds.has(getKey(entry))
              }
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              onTouchMove={handleTouchMove}
              onContextMenu={(x, y, e) => setMessageMenu({ x, y, entry: e })}
              onTimeoutMenu={(x, y, channelId, username) =>
                setYtTimeoutDialog({ channelId, username })
              }
              onUsernameClick={(e, author) => handleUsernameClick(e, author)}
              showDeletedMessages={showDeletedMessages}
              renderThirdPartyEmotes={renderThirdPartyEmotesOnYoutube}
            />
          );
        })}
      </div>

      {!isAtBottom && (
        <ScrollToBottomButton
          count={newMessagesCount}
          onClick={scrollToBottom}
        />
      )}

      {emoteTooltip && <EmoteTooltip {...emoteTooltip} />}

      {messageMenu && (
        <MessageMenu
          x={messageMenu.x}
          y={messageMenu.y}
          entry={messageMenu.entry}
          onReply={onReply}
          onCopy={handleCopy}
          onViewHistory={(author, avatar) =>
            handleViewHistory(author, messageMenu.entry.source, avatar)
          }
          onOpenYouTubeTimeoutMenu={(x, y, channelId, username) =>
            setYtTimeoutDialog({ channelId, username })
          }
          onOpenTwitchTimeoutMenu={(userId, username) =>
            setTwitchTimeoutDialog({ userId, username })
          }
          onClose={() => setMessageMenu(null)}
        />
      )}

      {chatterHistory && (
        <ChatterHistoryOverlay
          author={chatterHistory.author}
          platform={chatterHistory.platform}
          authorAvatar={chatterHistory.authorAvatar}
          channel={channelName}
          onClose={() => setChatterHistory(null)}
        />
      )}

      {twitchTimeoutDialog && (
        <TwitchTimeoutDialog
          userId={twitchTimeoutDialog.userId}
          username={twitchTimeoutDialog.username}
          onConfirm={(userId, seconds, username) => {
            onTimeoutUser?.(userId, seconds, username);
            setTwitchTimeoutDialog(null);
          }}
          onClose={() => setTwitchTimeoutDialog(null)}
        />
      )}

      {ytTimeoutMenu && (
        <YouTubeTimeoutMenu
          channelId={ytTimeoutMenu.channelId}
          username={ytTimeoutMenu.username}
          x={ytTimeoutMenu.x}
          y={ytTimeoutMenu.y}
          onTimeout={(channelId, seconds, username) =>
            onTimeoutYouTubeUser?.(channelId, seconds, username)
          }
          onClose={() => setYtTimeoutMenu(null)}
        />
      )}

      {ytTimeoutDialog && (
        <YouTubeTimeoutDialog
          channelId={ytTimeoutDialog.channelId}
          username={ytTimeoutDialog.username}
          onConfirm={(channelId, seconds, username) => {
            onTimeoutYouTubeUser?.(channelId, seconds, username);
            setYtTimeoutDialog(null);
          }}
          onClose={() => setYtTimeoutDialog(null)}
        />
      )}
    </div>
  );
};

export default memo(UnifiedChat);
