import type { CSSProperties } from "react";
import { useCallback, useRef, useState } from "react";
import TikTokChat from "./TikTokChat";
import TikTokMessageInput, {
  type TikTokMessageInputHandle,
} from "./TikTokMessageInput";
import { tiktokProfileUrl } from "../../../lib/tiktokLinks";
import type { ChatFont } from "../../../lib/types";
import type { TikTokMessage } from "../unified/types";

interface TikTokPanelProps {
  tiktokUsername: string;
  channel?: string;
  isOnOwnChannel?: boolean;
  ttOptimisticMessages: TikTokMessage[];
  ttLoading: boolean;
  ttError: string | null;
  onSetShowTikTokSection: (show: boolean) => void;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  onTtMessages: (msgs: TikTokMessage[]) => void;
  onOptimisticMessage: (id: string, text: string) => void;
  onOptimisticFailed: (id: string) => void;
  onError: (msg: string) => void;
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
  style?: CSSProperties;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
}

export default function TikTokPanel({
  tiktokUsername,
  channel,
  isOnOwnChannel = false,
  ttOptimisticMessages,
  ttLoading,
  ttError,
  onSetShowTikTokSection,
  fontSize,
  chatFont,
  splitChatEnabled,
  onTtMessages,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  onConnectionChange,
  onUsernameClick,
  style,
  markFirstMessages = false,
  streamStartedAt = null,
}: TikTokPanelProps) {
  const messageInputRef = useRef<TikTokMessageInputHandle>(null);
  const [canSend, setCanSend] = useState(false);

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
    () => onSetShowTikTokSection(false),
    [onSetShowTikTokSection],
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
      <div className="tt-panel-bar">
        <span className="tt-panel-label">TikTok @{tiktokUsername}</span>
        <a
          className="tt-panel-toolbar-btn"
          href={tiktokProfileUrl(tiktokUsername)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open on TikTok
        </a>
        <button
          type="button"
          onClick={handleRemoveChat}
          className="tt-panel-toolbar-btn"
          title="Hide TikTok chat"
        >
          Remove Chat
        </button>
      </div>

      <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
        <TikTokChat
          username={tiktokUsername}
          channel={channel}
          onMessages={onTtMessages}
          optimisticMessages={ttOptimisticMessages}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          onConnectionChange={onConnectionChange}
          onCanSendChange={setCanSend}
          onUsernameClick={handleUsernameClick}
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
        />
      </div>

      {canSend && isOnOwnChannel ? (
        <TikTokMessageInput
          ref={messageInputRef}
          username={tiktokUsername}
          channelName={channel ?? ""}
          onOptimisticMessage={onOptimisticMessage}
          onOptimisticFailed={onOptimisticFailed}
          onError={onError}
        />
      ) : (
        <div className="tt-readonly-bar">
          {ttLoading && !ttError
            ? "Connecting to TikTok chat..."
            : canSend
              ? "Only the channel broadcaster can send TikTok messages"
              : "TikTok chat is read-only"}
        </div>
      )}
    </div>
  );
}
