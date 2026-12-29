import YouTubePanel from "./shared/YouTubePanel";
import TikTokPanel from "./shared/TikTokPanel";
import type { TikTokMessage, YTMessage } from "./unified/types";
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

export default function SplitChat({
  chatSlot,
  linkedYoutubeUrl,
  showYoutubeSection,
  linkedTikTokUsername,
  showTikTokSection,
  isOnOwnChannel = false,
  chatSplitRatio,
  isDraggingChatSplit,
  onSetIsDraggingChatSplit,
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
}: SplitChatProps) {
  const showYoutubePanel = Boolean(linkedYoutubeUrl && showYoutubeSection);
  const showTikTokPanel = Boolean(linkedTikTokUsername && showTikTokSection);
  const showSecondaryPanels = showYoutubePanel || showTikTokPanel;

  return (
    <>
      {showSecondaryPanels && (
        <div
          style={{
            height: `${chatSplitRatio}%`,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {showYoutubePanel && (
            <YouTubePanel
              style={{ flex: 1, minHeight: 0 }}
              linkedYoutubeUrl={linkedYoutubeUrl!}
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

          {showTikTokPanel && linkedTikTokUsername && (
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
        </div>
      )}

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
