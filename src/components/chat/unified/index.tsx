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
import { KickMessageItem } from "./KickMessageItem";
import MessageMenu from "../shared/MessageMenu";
import TwitchTimeoutDialog from "../shared/TwitchTimeoutDialog";
import YouTubeTimeoutMenu from "../shared/YouTubeTimeoutMenu";
import YouTubeTimeoutDialog from "../shared/YouTubeTimeoutDialog";
import KickTimeoutDialog from "../shared/KickTimeoutDialog";
import { getKickMessageText } from "../../../lib/kick";
import EmoteTooltip from "../shared/EmoteTooltip";
import ChatterHistoryOverlay from "../shared/ChatterHistoryOverlay";
import ScrollToBottomButton from "../shared/ScrollToBottomButton";
import ChatEmptyState from "../shared/ChatEmptyState";
import type {
  UnifiedEntry,
  MessagePart,
  TikTokMessage,
  YTMessage,
  KickMessage,
} from "./types";
import { getKey, getTime } from "./types";

interface UnifiedChatProps {
  twitchMessages: TwitchMessage[];
  ytMessages: YTMessage[];
  ttMessages?: TikTokMessage[];
  tiktokUsername?: string | null;
  kickMessages?: KickMessage[];
  kickSlug?: string | null;
  kickConnectionState?: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  };
  kickLoading?: boolean;
  kickError?: string | null;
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
const EMPTY_TIKTOK_MESSAGES: TikTokMessage[] = [];
const EMPTY_KICK_MESSAGES: KickMessage[] = [];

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
  kickState,
  kickLoading,
}: {
  channelName: string;
  twitchConnected?: boolean;
  ytState: UnifiedChatProps["ytConnectionState"];
  ytLoading?: boolean;
  ttState: UnifiedChatProps["ttConnectionState"];
  ttLoading?: boolean;
  kickState?: UnifiedChatProps["kickConnectionState"];
  kickLoading?: boolean;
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
  const isKickConnecting =
    !!kickState &&
    !kickState.connected &&
    !kickState.error &&
    (kickState.loading || kickState.reconnecting);
  const isKickSearching = !!kickLoading && !kickState?.connected;
  const isChatConnected =
    twitchConnected === true ||
    !!ytState?.connected ||
    !!ttState?.connected ||
    !!kickState?.connected;
  const hasConnectionInfo =
    twitchConnected !== undefined ||
    ytState !== undefined ||
    ttState !== undefined ||
    kickState !== undefined;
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
  if (isKickConnecting || isKickSearching) {
    return {
      title: "Connecting to Kick chat\u2026",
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

function buildUnifiedEntries(
  twitchMessages: TwitchMessage[],
  ytMessages: YTMessage[],
  ttMessages: TikTokMessage[],
  kickMessages: KickMessage[],
  ignoredSet: Set<string>,
  maxDisplayedMessages: number,
): UnifiedEntry[] {
  const keep = (author: string) => !ignoredSet.has(author.toLowerCase());
  const tw: UnifiedEntry[] = twitchMessages.flatMap((m) =>
    keep(m.author) ? [{ source: "twitch" as const, msg: m }] : [],
  );
  const yt: UnifiedEntry[] = ytMessages.flatMap((m) =>
    keep(m.author) ? [{ source: "youtube" as const, msg: m }] : [],
  );
  const tt: UnifiedEntry[] = ttMessages.flatMap((m) =>
    keep(m.author) ? [{ source: "tiktok" as const, msg: m }] : [],
  );
  const kick: UnifiedEntry[] = kickMessages.flatMap((m) =>
    keep(m.author) ? [{ source: "kick" as const, msg: m }] : [],
  );
  const merged = [...tw, ...yt, ...tt, ...kick].sort(
    (a, b) => getTime(a) - getTime(b),
  );
  return merged.length > maxDisplayedMessages
    ? merged.slice(-maxDisplayedMessages)
    : merged;
}

function mergeUnifiedEntries(
  olderEntries: UnifiedEntry[],
  entries: UnifiedEntry[],
  ignoredSet: Set<string>,
): UnifiedEntry[] {
  if (olderEntries.length === 0) return entries;
  const liveKeys = new Set(entries.map(getKey));
  const older = olderEntries.filter(
    (entry) =>
      !liveKeys.has(getKey(entry)) &&
      !ignoredSet.has(entry.msg.author.toLowerCase()),
  );
  if (older.length === 0) return entries;
  return [...older, ...entries].sort((a, b) => getTime(a) - getTime(b));
}

function buildUnifiedFirstScanItems(entries: UnifiedEntry[]) {
  return entries.map((entry) => ({
    key: getKey(entry),
    authorKey: `${entry.source}:${entry.msg.author.toLowerCase()}`,
    timeMs: getTime(entry),
    isPreloaded: entry.source === "twitch" ? entry.msg.isPreloaded : undefined,
  }));
}

function getUnifiedEntryContent(entry: UnifiedEntry): string {
  if (entry.source === "twitch") return (entry.msg as TwitchMessage).content;
  if (entry.source === "tiktok") {
    return (entry.msg as TikTokMessage).parts.map((p) => p.text ?? "").join("");
  }
  if (entry.source === "kick") {
    return getKickMessageText(entry.msg as KickMessage);
  }
  return (entry.msg as YTMessage).parts
    .map((p: MessagePart) =>
      p.type === "text" ? (p.text ?? "") : (p.emojiText ?? p.alt ?? ""),
    )
    .join("");
}

function mapStoredUnifiedEntry(message: TwitchMessage): UnifiedEntry {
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
  if (message.platform === "kick") {
    const stored = message as unknown as Record<string, unknown>;
    return {
      source: "kick",
      msg: {
        ...(stored as unknown as KickMessage),
        timestamp:
          message.timestamp instanceof Date
            ? message.timestamp
            : new Date(message.timestamp),
        platform: "kick",
        content: String(stored.content ?? ""),
        userId: stored.userId ?? stored.authorId,
        authorId: stored.authorId ?? stored.userId,
        messageType:
          (stored.messageType as KickMessage["messageType"]) ?? "chat",
      } as KickMessage,
    };
  }
  return { source: "twitch", msg: message };
}

function UnifiedPlatformStatusBar({
  twitchConnected,
  ytState,
  ytLoading,
  ytError,
  ttState,
  ttLoading,
  ttError,
  kickState,
  kickLoading,
  kickError,
}: {
  twitchConnected?: boolean;
  ytState: UnifiedChatProps["ytConnectionState"];
  ytLoading?: boolean;
  ytError?: string | null;
  ttState?: UnifiedChatProps["ttConnectionState"];
  ttLoading?: boolean;
  ttError?: string | null;
  kickState?: UnifiedChatProps["kickConnectionState"];
  kickLoading?: boolean;
  kickError?: string | null;
}) {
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
      {kickState && (
        <PlatformStatus
          label="Kick"
          connectedLabel="Kick Live"
          state={kickState}
          loading={kickLoading}
          error={kickError}
        />
      )}
    </div>
  );
}

interface UnifiedRowContext {
  renderedEntries: UnifiedEntry[];
  currentUserDisplayName?: string;
  mentionColors: ReturnType<typeof useMentionColorMap>;
  markFirstMessages: boolean;
  firstMessageIds: ReadonlySet<string>;
  onReply?: (message: TwitchMessage) => void;
  onCopyMessage?: () => void;
  handleUsernameClick: (e: React.MouseEvent, author: string) => void;
  handleTouchStart: (entry: UnifiedEntry) => void;
  handleTouchEnd: (entry: UnifiedEntry) => void;
  handleTouchMove: (e: React.TouchEvent) => void;
  scrollToMessage: (id: string) => void;
  setTwitchTimeoutDialog: (target: {
    userId: string;
    username: string;
  }) => void;
  setMessageMenu: (menu: { x: number; y: number; entry: UnifiedEntry }) => void;
  setKickTimeoutDialog: (target: { userId: string; username: string }) => void;
  setYtTimeoutDialog: (target: { channelId: string; username: string }) => void;
  showDeletedMessages: boolean;
  renderThirdPartyEmotesOnYoutube: boolean;
}

function UnifiedChatMessageRow({
  entry,
  index,
  rowContext: ctx,
}: {
  entry: UnifiedEntry;
  index: number;
  rowContext: UnifiedRowContext;
}) {
  const showFirstMessage =
    ctx.markFirstMessages && ctx.firstMessageIds.has(getKey(entry));
  const onMessageMenu = (x: number, y: number, e: UnifiedEntry) =>
    ctx.setMessageMenu({ x, y, entry: e });
  const onUsernameClick = (e: React.MouseEvent, author: string) =>
    ctx.handleUsernameClick(e, author);

  if (entry.source === "twitch") {
    return (
      <UnifiedTwitchMessageItem
        key={getKey(entry)}
        entry={entry}
        index={index}
        entries={ctx.renderedEntries}
        currentUserDisplayName={ctx.currentUserDisplayName}
        mentionColors={ctx.mentionColors}
        showFirstMessage={showFirstMessage}
        onReply={ctx.onReply}
        onCopyMessage={ctx.onCopyMessage}
        onTimeoutMenu={(x, y, userId, username) =>
          ctx.setTwitchTimeoutDialog({ userId, username })
        }
        onMessageMenu={onMessageMenu}
        onUsernameClick={onUsernameClick}
        onTouchStart={ctx.handleTouchStart}
        onTouchEnd={ctx.handleTouchEnd}
        onTouchMove={ctx.handleTouchMove}
        onScrollToMessage={ctx.scrollToMessage}
      />
    );
  }
  if (entry.source === "tiktok") {
    return (
      <TikTokMessageItem
        key={getKey(entry)}
        entry={entry}
        index={index}
        showFirstMessage={showFirstMessage}
        onTouchStart={ctx.handleTouchStart}
        onTouchEnd={ctx.handleTouchEnd}
        onTouchMove={ctx.handleTouchMove}
        onContextMenu={onMessageMenu}
        onUsernameClick={onUsernameClick}
      />
    );
  }
  if (entry.source === "kick") {
    return (
      <KickMessageItem
        key={getKey(entry)}
        entry={entry}
        index={index}
        showFirstMessage={showFirstMessage}
        onTouchStart={ctx.handleTouchStart}
        onTouchEnd={ctx.handleTouchEnd}
        onTouchMove={ctx.handleTouchMove}
        onContextMenu={onMessageMenu}
        onUsernameClick={onUsernameClick}
        onOpenTimeout={(userId, username) =>
          ctx.setKickTimeoutDialog({ userId, username })
        }
        onScrollToMessage={ctx.scrollToMessage}
      />
    );
  }
  return (
    <YouTubeMessageItem
      key={getKey(entry)}
      entry={entry}
      index={index}
      showFirstMessage={showFirstMessage}
      onTouchStart={ctx.handleTouchStart}
      onTouchEnd={ctx.handleTouchEnd}
      onTouchMove={ctx.handleTouchMove}
      onContextMenu={onMessageMenu}
      onTimeoutMenu={(x, y, channelId, username) =>
        ctx.setYtTimeoutDialog({ channelId, username })
      }
      onUsernameClick={onUsernameClick}
      showDeletedMessages={ctx.showDeletedMessages}
      renderThirdPartyEmotes={ctx.renderThirdPartyEmotesOnYoutube}
    />
  );
}

function hasUnifiedStatusBar(
  twitchConnected: boolean | undefined,
  ytState: UnifiedChatProps["ytConnectionState"],
  ttState: UnifiedChatProps["ttConnectionState"],
  kickState: UnifiedChatProps["kickConnectionState"],
): boolean {
  return (
    ytState !== undefined ||
    ttState !== undefined ||
    kickState !== undefined ||
    twitchConnected !== undefined
  );
}

function orUndefined<T>(key: unknown, value: T | undefined): T | undefined {
  return key ? value : undefined;
}

function isTwitchEntry(entry: UnifiedEntry): boolean {
  return entry.source === "twitch";
}

function createTouchReplyHandler(
  onReply?: (message: TwitchMessage) => void,
): ((entry: UnifiedEntry) => void) | undefined {
  if (!onReply) return undefined;
  return (entry) => {
    if (entry.source === "twitch") onReply(entry.msg as TwitchMessage);
  };
}

function UnifiedChatOverlays({
  emoteTooltip,
  messageMenu,
  chatterHistory,
  twitchTimeoutDialog,
  ytTimeoutMenu,
  ytTimeoutDialog,
  kickTimeoutDialog,
  channelName,
  onReply,
  handleCopy,
  handleViewHistory,
  setTwitchTimeoutDialog,
  setYtTimeoutMenu,
  setYtTimeoutDialog,
  setKickTimeoutDialog,
  setMessageMenu,
  setChatterHistory,
}: {
  emoteTooltip: {
    url: string;
    name: string;
    source: string;
    author?: string;
    x: number;
    y: number;
  } | null;
  messageMenu: { x: number; y: number; entry: UnifiedEntry } | null;
  chatterHistory: {
    author: string;
    platform: Platform;
    authorAvatar?: string;
  } | null;
  twitchTimeoutDialog: { userId: string; username: string } | null;
  ytTimeoutMenu: {
    x: number;
    y: number;
    channelId: string;
    username: string;
  } | null;
  ytTimeoutDialog: { channelId: string; username: string } | null;
  kickTimeoutDialog: { userId: string; username: string } | null;
  channelName: string;
  onReply?: (message: TwitchMessage) => void;
  handleCopy: (entry: UnifiedEntry) => void;
  handleViewHistory: (
    author: string,
    platform?: Platform,
    authorAvatar?: string,
  ) => void;
  setTwitchTimeoutDialog: React.Dispatch<
    React.SetStateAction<{ userId: string; username: string } | null>
  >;
  setYtTimeoutMenu: React.Dispatch<
    React.SetStateAction<{
      x: number;
      y: number;
      channelId: string;
      username: string;
    } | null>
  >;
  setYtTimeoutDialog: React.Dispatch<
    React.SetStateAction<{ channelId: string; username: string } | null>
  >;
  setKickTimeoutDialog: React.Dispatch<
    React.SetStateAction<{ userId: string; username: string } | null>
  >;
  setMessageMenu: React.Dispatch<
    React.SetStateAction<{ x: number; y: number; entry: UnifiedEntry } | null>
  >;
  setChatterHistory: React.Dispatch<
    React.SetStateAction<{
      author: string;
      platform: Platform;
      authorAvatar?: string;
    } | null>
  >;
}) {
  const { onTimeoutUser, onTimeoutYouTubeUser, onTimeoutKickUser } =
    useModerationContext();
  return (
    <>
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
          onOpenKickTimeoutMenu={(userId, username) =>
            setKickTimeoutDialog({ userId, username })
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

      {kickTimeoutDialog && (
        <KickTimeoutDialog
          userId={kickTimeoutDialog.userId}
          username={kickTimeoutDialog.username}
          onConfirm={(userId, seconds, username) => {
            onTimeoutKickUser?.(userId, seconds, username);
            setKickTimeoutDialog(null);
          }}
          onClose={() => setKickTimeoutDialog(null)}
        />
      )}
    </>
  );
}

const UnifiedChat = ({
  twitchMessages,
  ytMessages,
  ttMessages = EMPTY_TIKTOK_MESSAGES,
  tiktokUsername,
  kickMessages = EMPTY_KICK_MESSAGES,
  kickSlug,
  kickConnectionState,
  kickLoading,
  kickError,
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
  const [kickTimeoutDialog, setKickTimeoutDialog] = useState<{
    userId: string;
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
      setKickTimeoutDialog(null);
      setMessageMenu(null);
    };
    if (
      messageMenu ||
      ytTimeoutMenu ||
      twitchTimeoutDialog ||
      kickTimeoutDialog
    ) {
      window.addEventListener("click", handleClick);
      window.addEventListener("contextmenu", handleClick);
    }
    return () => {
      window.removeEventListener("click", handleClick);
      window.removeEventListener("contextmenu", handleClick);
    };
  }, [messageMenu, ytTimeoutMenu, twitchTimeoutDialog, kickTimeoutDialog]);

  const ignoredSet = useMemo(
    () => new Set(ignoredUsers.map((u) => u.toLowerCase())),
    [ignoredUsers],
  );

  const entries: UnifiedEntry[] = useMemo(
    () =>
      buildUnifiedEntries(
        twitchMessages,
        ytMessages,
        ttMessages,
        kickMessages,
        ignoredSet,
        maxDisplayedMessages,
      ),
    [
      twitchMessages,
      ytMessages,
      ttMessages,
      kickMessages,
      ignoredSet,
      maxDisplayedMessages,
    ],
  );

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
    mapStored: mapStoredUnifiedEntry,
    maxHistory: maxDisplayedMessages,
    liveCap: maxDisplayedMessages,
  });

  const renderedEntries = useMemo(
    () => mergeUnifiedEntries(olderEntries, entries, ignoredSet),
    [olderEntries, entries, ignoredSet],
  );

  const streamStartMs = getStreamStartMs(streamStartedAt);
  const firstScanScope = firstScanScopeKey(channelName, streamStartMs);
  const firstScanItems = useMemo(
    () => buildUnifiedFirstScanItems(renderedEntries),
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
      onReply: createTouchReplyHandler(onReply),
      onLongPress: (entry) =>
        setMessageMenu({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
          entry,
        }),
      onCopyMessage,
      getContent: getUnifiedEntryContent,
      canReply: isTwitchEntry,
    });

  const ytState = ytConnectionState;
  const ttState = orUndefined(tiktokUsername, ttConnectionState);
  const kickState = orUndefined(kickSlug, kickConnectionState);
  const showStatusBar = hasUnifiedStatusBar(
    twitchConnected,
    ytState,
    ttState,
    kickState,
  );
  const emptyState = getChatEmptyStateInfo({
    channelName,
    twitchConnected,
    ytState,
    ytLoading,
    ttState,
    ttLoading,
    kickState,
    kickLoading,
  });

  const rowContext: UnifiedRowContext = {
    renderedEntries,
    currentUserDisplayName,
    mentionColors,
    markFirstMessages,
    firstMessageIds,
    onReply,
    onCopyMessage,
    handleUsernameClick,
    handleTouchStart,
    handleTouchEnd,
    handleTouchMove,
    scrollToMessage,
    setTwitchTimeoutDialog,
    setMessageMenu,
    setKickTimeoutDialog,
    setYtTimeoutDialog,
    showDeletedMessages,
    renderThirdPartyEmotesOnYoutube,
  };

  return (
    <div className="unified-chat-wrapper">
      {showStatusBar && (
        <UnifiedPlatformStatusBar
          twitchConnected={twitchConnected}
          ytState={ytState}
          ytLoading={ytLoading}
          ytError={ytError}
          ttState={ttState}
          ttLoading={ttLoading}
          ttError={ttError}
          kickState={kickState}
          kickLoading={kickLoading}
          kickError={kickError}
        />
      )}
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
        {renderedEntries.map((entry, index) => (
          <UnifiedChatMessageRow
            key={getKey(entry)}
            entry={entry}
            index={index}
            rowContext={rowContext}
          />
        ))}
      </div>

      {!isAtBottom && (
        <ScrollToBottomButton
          count={newMessagesCount}
          onClick={scrollToBottom}
        />
      )}

      <UnifiedChatOverlays
        emoteTooltip={emoteTooltip}
        messageMenu={messageMenu}
        chatterHistory={chatterHistory}
        twitchTimeoutDialog={twitchTimeoutDialog}
        ytTimeoutMenu={ytTimeoutMenu}
        ytTimeoutDialog={ytTimeoutDialog}
        kickTimeoutDialog={kickTimeoutDialog}
        channelName={channelName}
        onReply={onReply}
        handleCopy={handleCopy}
        handleViewHistory={handleViewHistory}
        setTwitchTimeoutDialog={setTwitchTimeoutDialog}
        setYtTimeoutMenu={setYtTimeoutMenu}
        setYtTimeoutDialog={setYtTimeoutDialog}
        setKickTimeoutDialog={setKickTimeoutDialog}
        setMessageMenu={setMessageMenu}
        setChatterHistory={setChatterHistory}
      />
    </div>
  );
};

export default memo(UnifiedChat);
