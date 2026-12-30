import YouTubePanel from "./shared/YouTubePanel";
import TikTokPanel from "./shared/TikTokPanel";
import KickPanel, { type KickConnectionState } from "./shared/KickPanel";
import type { TikTokMessage, YTMessage, KickMessage } from "./unified/types";
import type { KickChannelInfo, KickModerationEvent } from "../../lib/kick";
import type {
  ChatFont,
  EmoteAutocompleteMode,
  PlatformSession,
} from "../../lib/types";

interface SplitChatProps {
  chatSlot: React.ReactNode;
  linkedYoutubeUrl?: string;
  showYoutubeSection: boolean;
  linkedTikTokUsername?: string;
  showTikTokSection: boolean;
  linkedKickSlug?: string;
  showKickSection: boolean;
  kickChannel: KickChannelInfo | null;
  kickChannelLoading: boolean;
  kickChannelError: string | null;
  onRetryKickChannel: () => void;
  kickSession?: PlatformSession;
  onKickLogin?: () => void;
  kickMessages: KickMessage[];
  kickOptimisticMessages: KickMessage[];
  kickLoading: boolean;
  kickError: string | null;
  onSetShowKickSection: (show: boolean) => void;
  onKickHistory: (messages: KickMessage[]) => void;
  onKickMessage: (message: KickMessage) => void;
  onKickMessageDeleted: (messageId: string, moderatorName?: string) => void;
  onKickUserBanned: (event: KickModerationEvent) => void;
  onKickOptimisticMessage: (id: string, text: string) => void;
  onKickOptimisticFailed: (id: string) => void;
  onKickConnectionChange?: (state: KickConnectionState) => void;
  isOnOwnChannel?: boolean;
  chatSplitRatio: number;
  isDraggingChatSplit: boolean;
  onSetIsDraggingChatSplit: (dragging: boolean) => void;
  youtubeVideoId: string | null;
  ytNotice: string | null;
  useYoutubeEmbed: boolean;
  ytMessages: YTMessage[];
  ytOptimisticMessages: YTMessage[];
  ytLoading: boolean;
  ytError: string | null;
  onSetManualVideoId: (id: string) => void;
  onSetShowYoutubeSection: (show: boolean) => void;
  ttOptimisticMessages: TikTokMessage[];
  ttLoading: boolean;
  ttError: string | null;
  onSetShowTikTokSection: (show: boolean) => void;
  onTtMessages: (messages: TikTokMessage[]) => void;
  onTtOptimisticMessage: (id: string, text: string) => void;
  onTtOptimisticFailed: (id: string) => void;
  onTtConnectionChange?: (state: {
    connected: boolean;
    loading: boolean;
    error: string | null;
    reconnecting: boolean;
  }) => void;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  showDeletedMessages: boolean;
  onYtMessages: (messages: YTMessage[]) => void;
  youtubeSession?: PlatformSession;
  onOptimisticMessage: (id: string, text: string) => void;
  onOptimisticFailed: (id: string) => void;
  onShowError: (message: string) => void;
  onYtConnectionChange?: (state: {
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
  channelName?: string;
  renderThirdPartyEmotesOnYoutube?: boolean;
  showEmoteAutocompleteOnYoutube?: boolean;
  emoteAutocompleteMode?: EmoteAutocompleteMode;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
}

function hasSecondaryPanels(props: SplitChatProps): boolean {
  return Boolean(
    (props.linkedYoutubeUrl && props.showYoutubeSection) ||
    (props.linkedTikTokUsername && props.showTikTokSection) ||
    (props.linkedKickSlug && props.showKickSection),
  );
}

function SecondaryPanels(props: SplitChatProps) {
  const {
    linkedYoutubeUrl,
    showYoutubeSection,
    linkedTikTokUsername,
    showTikTokSection,
    linkedKickSlug,
    showKickSection,
    chatSplitRatio,
    isOnOwnChannel = false,
    youtubeVideoId,
    ytNotice,
    useYoutubeEmbed,
    ytMessages,
    ytOptimisticMessages,
    ytLoading,
    ytError,
    onSetManualVideoId,
    onSetShowYoutubeSection,
    ttOptimisticMessages,
    ttLoading,
    ttError,
    onSetShowTikTokSection,
    onTtMessages,
    onTtOptimisticMessage,
    onTtOptimisticFailed,
    onTtConnectionChange,
    kickChannel,
    kickChannelLoading,
    kickChannelError,
    onRetryKickChannel,
    kickSession,
    onKickLogin,
    kickMessages,
    kickOptimisticMessages,
    kickLoading,
    kickError,
    onSetShowKickSection,
    onKickHistory,
    onKickMessage,
    onKickMessageDeleted,
    onKickUserBanned,
    onKickOptimisticMessage,
    onKickOptimisticFailed,
    onKickConnectionChange,
    fontSize,
    chatFont,
    splitChatEnabled,
    showDeletedMessages,
    onYtMessages,
    youtubeSession,
    onOptimisticMessage,
    onOptimisticFailed,
    onShowError,
    onYtConnectionChange,
    onUsernameClick,
    channelName,
    renderThirdPartyEmotesOnYoutube,
    showEmoteAutocompleteOnYoutube,
    emoteAutocompleteMode,
    markFirstMessages = false,
    streamStartedAt = null,
  } = props;

  const showYoutube = Boolean(linkedYoutubeUrl && showYoutubeSection);
  const showTikTok = Boolean(linkedTikTokUsername && showTikTokSection);
  const showKick = Boolean(linkedKickSlug && showKickSection);

  return (
    <div
      style={{
        height: `${chatSplitRatio}%`,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {showYoutube && linkedYoutubeUrl && (
        <YouTubePanel
          style={{ flex: 1, minHeight: 0 }}
          linkedYoutubeUrl={linkedYoutubeUrl}
          youtubeVideoId={youtubeVideoId ?? null}
          ytNotice={ytNotice}
          channel={channelName}
          useYoutubeEmbed={useYoutubeEmbed}
          ytMessages={ytMessages}
          ytOptimisticMessages={ytOptimisticMessages}
          ytLoading={ytLoading}
          ytError={ytError}
          onSetManualVideoId={onSetManualVideoId}
          onSetShowYoutubeSection={onSetShowYoutubeSection}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          showDeletedMessages={showDeletedMessages}
          onYtMessages={onYtMessages}
          youtubeSession={youtubeSession}
          onOptimisticMessage={onOptimisticMessage}
          onOptimisticFailed={onOptimisticFailed}
          onError={onShowError}
          onConnectionChange={onYtConnectionChange}
          onUsernameClick={onUsernameClick}
          renderThirdPartyEmotes={renderThirdPartyEmotesOnYoutube}
          showEmoteAutocomplete={showEmoteAutocompleteOnYoutube}
          emoteAutocompleteMode={emoteAutocompleteMode}
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
        />
      )}

      {showTikTok && linkedTikTokUsername && (
        <TikTokPanel
          style={{ flex: 1, minHeight: 0 }}
          tiktokUsername={linkedTikTokUsername}
          channel={channelName}
          isOnOwnChannel={isOnOwnChannel}
          ttOptimisticMessages={ttOptimisticMessages}
          ttLoading={ttLoading}
          ttError={ttError}
          onSetShowTikTokSection={onSetShowTikTokSection}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          onTtMessages={onTtMessages}
          onOptimisticMessage={onTtOptimisticMessage}
          onOptimisticFailed={onTtOptimisticFailed}
          onError={onShowError}
          onConnectionChange={onTtConnectionChange}
          onUsernameClick={onUsernameClick}
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
        />
      )}

      {showKick && linkedKickSlug && (
        <KickPanel
          style={{ flex: 1, minHeight: 0 }}
          kickSlug={linkedKickSlug}
          channel={channelName}
          channelInfo={kickChannel}
          channelLoading={kickChannelLoading}
          channelError={kickChannelError}
          onRetryChannel={onRetryKickChannel}
          kickSession={kickSession}
          onKickLogin={onKickLogin}
          kickMessages={kickMessages}
          kickOptimisticMessages={kickOptimisticMessages}
          kickLoading={kickLoading}
          kickError={kickError}
          onSetShowKickSection={onSetShowKickSection}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          onKickHistory={onKickHistory}
          onKickMessage={onKickMessage}
          onKickMessageDeleted={onKickMessageDeleted}
          onKickUserBanned={onKickUserBanned}
          onOptimisticMessage={onKickOptimisticMessage}
          onOptimisticFailed={onKickOptimisticFailed}
          onError={onShowError}
          onConnectionChange={onKickConnectionChange}
          onUsernameClick={onUsernameClick}
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
          emoteAutocompleteMode={emoteAutocompleteMode}
        />
      )}
    </div>
  );
}

export default function SplitChat(props: SplitChatProps) {
  const { chatSlot, isDraggingChatSplit, onSetIsDraggingChatSplit } = props;
  const showSecondaryPanels = hasSecondaryPanels(props);

  return (
    <>
      {showSecondaryPanels && <SecondaryPanels {...props} />}

      {showSecondaryPanels && (
        <div
          className={`panel-resizer${
            isDraggingChatSplit ? " panel-resizer--dragging" : ""
          }`}
          style={{
            height: "8px",
            cursor: "row-resize",
            userSelect: "none",
            zIndex: 10,
          }}
          role="separator"
          aria-orientation="vertical"
          aria-label="Chat split resizer"
          tabIndex={0}
          onMouseDown={() => onSetIsDraggingChatSplit(true)}
        />
      )}

      {chatSlot}

      {isDraggingChatSplit && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            cursor: "row-resize",
            background: "transparent",
          }}
        />
      )}
    </>
  );
}
