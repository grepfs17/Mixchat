import type { CSSProperties } from "react";
import { useCallback, useRef, useState } from "react";
import { SiKick } from "react-icons/si";
import KickChat from "./KickChat";
import KickMessageInput, {
  type KickMessageInputHandle,
} from "./KickMessageInput";
import KickTimeoutDialog from "./KickTimeoutDialog";
import { kickProfileUrl } from "../../../lib/kickLinks";
import type { KickChannelInfo, KickModerationEvent } from "../../../lib/kick";
import type { KickMessage } from "../../../lib/kickTypes";
import type {
  ChatFont,
  EmoteAutocompleteMode,
  PlatformSession,
} from "../../../lib/types";
import { useModerationContext } from "../../../contexts/ModerationContext";

export interface KickConnectionState {
  connected: boolean;
  loading: boolean;
  error: string | null;
  reconnecting: boolean;
}

interface KickPanelProps {
  kickSlug: string;
  channel?: string;
  channelInfo: KickChannelInfo | null;
  channelLoading: boolean;
  channelError: string | null;
  onRetryChannel: () => void;
  kickSession?: PlatformSession;
  onKickLogin?: () => void;
  kickMessages: KickMessage[];
  kickOptimisticMessages: KickMessage[];
  kickLoading: boolean;
  kickError: string | null;
  onSetShowKickSection: (show: boolean) => void;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  onKickHistory: (messages: KickMessage[]) => void;
  onKickMessage: (message: KickMessage) => void;
  onKickMessageDeleted: (messageId: string, moderatorName?: string) => void;
  onKickUserBanned: (event: KickModerationEvent) => void;
  onOptimisticMessage: (id: string, text: string) => void;
  onOptimisticFailed: (id: string) => void;
  onError: (message: string) => void;
  onConnectionChange?: (state: KickConnectionState) => void;
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  style?: CSSProperties;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
  emoteAutocompleteMode?: EmoteAutocompleteMode;
}

function KickPanelHeader({
  kickSlug,
  onRemoveChat,
}: {
  kickSlug: string;
  onRemoveChat: () => void;
}) {
  return (
    <div className="kick-panel-bar">
      <span className="kick-panel-label">
        <SiKick size={13} style={{ color: "var(--color-kick)" }} />
        Kick @{kickSlug}
      </span>
      <a
        className="kick-panel-toolbar-btn"
        href={kickProfileUrl(kickSlug)}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open on Kick
      </a>
      <button
        type="button"
        onClick={onRemoveChat}
        className="kick-panel-toolbar-btn"
        title="Hide Kick chat"
      >
        Remove Chat
      </button>
    </div>
  );
}

function KickReadonlyFooter({
  kickSession,
  kickLoading,
  kickError,
  channelLoading,
  channelError,
  onKickLogin,
}: {
  kickSession?: PlatformSession;
  kickLoading: boolean;
  kickError: string | null;
  channelLoading: boolean;
  channelError: string | null;
  onKickLogin?: () => void;
}) {
  if (kickSession) {
    const text = channelLoading
      ? "Connecting to Kick chat..."
      : channelError || kickError || "Loading Kick channel...";
    return <div className="kick-readonly-bar">{text}</div>;
  }
  if (onKickLogin) {
    return (
      <div className="kick-readonly-bar">
        <button type="button" className="kick-signin-btn" onClick={onKickLogin}>
          Sign in with Kick to chat
        </button>
      </div>
    );
  }
  const text =
    kickLoading && !kickError
      ? "Connecting to Kick chat..."
      : "Kick chat is read-only";
  return <div className="kick-readonly-bar">{text}</div>;
}

function KickPanelFooter({
  kickSession,
  channelInfo,
  channelLoading,
  channelError,
  kickLoading,
  kickError,
  onKickLogin,
  kickSlug,
  kickMessages,
  emoteAutocompleteMode,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  messageInputRef,
}: {
  kickSession?: PlatformSession;
  channelInfo: KickChannelInfo | null;
  channelLoading: boolean;
  channelError: string | null;
  kickLoading: boolean;
  kickError: string | null;
  onKickLogin?: () => void;
  kickSlug: string;
  kickMessages: KickMessage[];
  emoteAutocompleteMode: EmoteAutocompleteMode;
  onOptimisticMessage: (id: string, text: string) => void;
  onOptimisticFailed: (id: string) => void;
  onError: (message: string) => void;
  messageInputRef: React.RefObject<KickMessageInputHandle | null>;
}) {
  if (!kickSession || !channelInfo) {
    return (
      <KickReadonlyFooter
        kickSession={kickSession}
        kickLoading={kickLoading}
        kickError={kickError}
        channelLoading={channelLoading}
        channelError={channelError}
        onKickLogin={onKickLogin}
      />
    );
  }
  return (
    <KickMessageInput
      ref={messageInputRef}
      slug={kickSlug}
      broadcasterUserId={channelInfo.userId}
      chatMessages={kickMessages}
      currentUsername={kickSession.username || kickSession.displayName}
      emoteAutocompleteMode={emoteAutocompleteMode}
      onOptimisticMessage={onOptimisticMessage}
      onOptimisticFailed={onOptimisticFailed}
      onError={onError}
    />
  );
}

export default function KickPanel({
  kickSlug,
  channel,
  channelInfo,
  channelLoading,
  channelError,
  onRetryChannel,
  kickSession,
  onKickLogin,
  kickMessages,
  kickOptimisticMessages,
  kickLoading,
  kickError,
  onSetShowKickSection,
  fontSize,
  chatFont,
  splitChatEnabled,
  onKickHistory,
  onKickMessage,
  onKickMessageDeleted,
  onKickUserBanned,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  onConnectionChange,
  onUsernameClick,
  style,
  markFirstMessages = false,
  streamStartedAt = null,
  emoteAutocompleteMode = "default",
}: KickPanelProps) {
  const messageInputRef = useRef<KickMessageInputHandle>(null);
  const [timeoutTarget, setTimeoutTarget] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const { onTimeoutKickUser } = useModerationContext();

  const handleUsernameClick = useCallback(
    (e: React.MouseEvent, author: string, avatar?: string) => {
      e.preventDefault();
      e.stopPropagation();
      messageInputRef.current?.insertMention(author);
      onUsernameClick?.(e, author, avatar);
    },
    [onUsernameClick],
  );

  const handleRemoveChat = useCallback(
    () => onSetShowKickSection(false),
    [onSetShowKickSection],
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderBottom: "1px solid #333",
        ...style,
      }}
    >
      <KickPanelHeader kickSlug={kickSlug} onRemoveChat={handleRemoveChat} />

      <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
        <KickChat
          slug={kickSlug}
          channel={channel}
          channelInfo={channelInfo}
          channelLoading={channelLoading}
          channelError={channelError}
          onRetryChannel={onRetryChannel}
          messages={kickMessages}
          optimisticMessages={kickOptimisticMessages}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          onHistory={onKickHistory}
          onMessage={onKickMessage}
          onMessageDeleted={onKickMessageDeleted}
          onUserBanned={onKickUserBanned}
          onConnectionChange={onConnectionChange}
          onUsernameClick={handleUsernameClick}
          onOpenTimeout={(userId, username) =>
            setTimeoutTarget({ userId, username })
          }
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
        />
      </div>

      <KickPanelFooter
        kickSession={kickSession}
        channelInfo={channelInfo}
        channelLoading={channelLoading}
        channelError={channelError}
        kickLoading={kickLoading}
        kickError={kickError}
        onKickLogin={onKickLogin}
        kickSlug={kickSlug}
        kickMessages={kickMessages}
        emoteAutocompleteMode={emoteAutocompleteMode}
        onOptimisticMessage={onOptimisticMessage}
        onOptimisticFailed={onOptimisticFailed}
        onError={onError}
        messageInputRef={messageInputRef}
      />

      {timeoutTarget && (
        <KickTimeoutDialog
          userId={timeoutTarget.userId}
          username={timeoutTarget.username}
          onConfirm={(userId, seconds, username) => {
            onTimeoutKickUser?.(userId, seconds, username);
            setTimeoutTarget(null);
          }}
          onClose={() => setTimeoutTarget(null)}
        />
      )}
    </div>
  );
}
