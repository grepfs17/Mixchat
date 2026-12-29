import type { CSSProperties } from "react";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import YouTubeChat from "./YouTubeChat";
import DesktopYouTubeChat from "./DesktopYouTubeChat";
import {
  isTauriShell,
  openExternalUrl,
  youtubeChatPopoutUrl,
} from "../../../lib/desktopShell";
import YouTubeMessageInput, {
  type YouTubeMessageInputHandle,
} from "./YouTubeMessageInput";
import "../../../styles/chat/YouTubePanel.css";
import type {
  PlatformSession,
  ChatFont,
  EmoteAutocompleteMode,
} from "../../../lib/types";
import type { YTMessage } from "../unified/types";
import { parseDirectVideoId } from "../../../lib/youtubeStreamSelection";

interface YouTubePanelProps {
  linkedYoutubeUrl: string;
  youtubeVideoId: string | null;
  ytNotice: string | null;
  channel?: string;
  useYoutubeEmbed: boolean;
  ytMessages: YTMessage[];
  ytOptimisticMessages: YTMessage[];
  ytLoading: boolean;
  ytError: string | null;
  onSetManualVideoId: (id: string) => void;
  onSetShowYoutubeSection: (show: boolean) => void;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  showDeletedMessages: boolean;
  onYtMessages: (msgs: YTMessage[]) => void;
  youtubeSession?: PlatformSession;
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
  renderThirdPartyEmotes?: boolean;
  showEmoteAutocomplete?: boolean;
  emoteAutocompleteMode?: EmoteAutocompleteMode;
  markFirstMessages?: boolean;
  streamStartedAt?: Date | null;
}

function ManualVideoForm({
  initialValue = "",
  onSubmit,
  onCancel,
}: {
  initialValue?: string;
  onSubmit: (videoId: string) => void;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState(initialValue);

  const submit = () => {
    const videoId = parseDirectVideoId(value);
    if (!videoId) return;
    onSubmit(videoId);
    setValue("");
  };

  return (
    <div
      style={{
        display: "flex",
        gap: "6px",
        padding: "6px",
        background: "#141414",
        borderBottom: "1px solid #333",
        flexShrink: 0,
      }}
    >
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Video ID or YouTube URL"
        className="channel-search"
        aria-label="YouTube video ID or URL"
        style={{
          flex: 1,
          minWidth: 0,
          padding: "5px 8px",
          fontSize: "12px",
          backgroundColor: "#222",
          border: "1px solid #444",
          color: "#fff",
          borderRadius: "0px",
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            submit();
          }
        }}
      />
      <button
        type="button"
        onClick={submit}
        disabled={!parseDirectVideoId(value)}
        style={{
          background: "#FF0000",
          color: "#fff",
          border: "none",
          borderRadius: "0px",
          padding: "5px 10px",
          cursor: "pointer",
          fontSize: "12px",
        }}
      >
        Load
      </button>
      {onCancel ? (
        <button
          type="button"
          onClick={onCancel}
          style={{
            background: "#333",
            color: "#fff",
            border: "none",
            borderRadius: "0px",
            padding: "5px 10px",
            cursor: "pointer",
            fontSize: "12px",
          }}
        >
          Cancel
        </button>
      ) : null}
    </div>
  );
}

/** Stable subscribe for the client-only snapshot below. */
const subscribeNoop = () => () => {};

function PanelNotice({ notice }: { notice: string | null }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      style={{
        padding: "4px 8px",
        background: "#2a1f10",
        color: "#fbbf24",
        fontSize: "11px",
        borderBottom: "1px solid #333",
        flexShrink: 0,
      }}
    >
      {notice}
    </div>
  );
}

function OfficialChatBar({
  youtubeVideoId,
  onTogglePicker,
  onRemove,
}: {
  youtubeVideoId: string;
  onTogglePicker: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="yt-panel-official-bar">
      <span className="yt-panel-official-label">Official YouTube chat</span>
      <button
        type="button"
        onClick={() =>
          void openExternalUrl(youtubeChatPopoutUrl(youtubeVideoId))
        }
        className="yt-panel-toolbar-btn"
      >
        Open in browser
      </button>
      <button
        type="button"
        onClick={onTogglePicker}
        className="yt-panel-toolbar-btn"
      >
        Change Video
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="yt-panel-toolbar-btn"
        title="Hide YouTube chat"
      >
        Remove Chat
      </button>
    </div>
  );
}

function ChatSurface({
  useYoutubeEmbed,
  isClient,
  youtubeVideoId,
  channel,
  authUserId,
  ytMessages,
  ytOptimisticMessages,
  fontSize,
  chatFont,
  splitChatEnabled,
  showDeletedMessages,
  onYtMessages,
  onConnectionChange,
  onUsernameClick,
  renderThirdPartyEmotes,
  markFirstMessages,
  streamStartedAt,
  onTogglePicker,
  onRemove,
}: {
  useYoutubeEmbed: boolean;
  isClient: boolean;
  youtubeVideoId: string;
  channel?: string;
  authUserId?: string;
  ytMessages: YTMessage[];
  ytOptimisticMessages: YTMessage[];
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  showDeletedMessages: boolean;
  onYtMessages: (msgs: YTMessage[]) => void;
  onConnectionChange?: YouTubePanelProps["onConnectionChange"];
  onUsernameClick: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  renderThirdPartyEmotes?: boolean;
  markFirstMessages: boolean;
  streamStartedAt: Date | null;
  onTogglePicker: () => void;
  onRemove: () => void;
}) {
  return (
    <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
      {useYoutubeEmbed ? (
        isClient ? (
          <iframe
            src={`https://www.youtube.com/live_chat?v=${youtubeVideoId}&embed_domain=${window.location.hostname}&dark_theme=1`}
            style={{ width: "100%", height: "100%", border: "none" }}
            title="YouTube Live Chat"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="origin"
          />
        ) : (
          <div style={{ flex: 1, background: "#0f0f0f" }} />
        )
      ) : (
        <YouTubeChat
          videoId={youtubeVideoId}
          channel={channel}
          authUserId={authUserId}
          onMessages={onYtMessages}
          optimisticMessages={ytOptimisticMessages}
          fontSize={fontSize}
          chatFont={chatFont}
          splitChatEnabled={splitChatEnabled}
          showDeletedMessages={showDeletedMessages}
          onConnectionChange={onConnectionChange}
          onUsernameClick={onUsernameClick}
          renderThirdPartyEmotes={renderThirdPartyEmotes}
          markFirstMessages={markFirstMessages}
          streamStartedAt={streamStartedAt}
        />
      )}
      <div
        style={{
          position: "absolute",
          top: "4px",
          right: "4px",
          display: "flex",
          gap: "4px",
        }}
      >
        <button
          type="button"
          onClick={onTogglePicker}
          style={{
            background: "rgba(0,0,0,0.6)",
            color: "#fff",
            border: "none",
            borderRadius: "0px",
            padding: "2px 6px",
            fontSize: "10px",
            cursor: "pointer",
          }}
        >
          Change Video
        </button>
        <button
          type="button"
          onClick={onRemove}
          style={{
            background: "rgba(0,0,0,0.6)",
            color: "#fff",
            border: "none",
            borderRadius: "0px",
            padding: "2px 6px",
            fontSize: "10px",
            cursor: "pointer",
          }}
          title="Hide YouTube chat"
        >
          Remove Chat
        </button>
      </div>
    </div>
  );
}

function Composer({
  useYoutubeEmbed,
  youtubeVideoId,
  youtubeSession,
  ytMessages,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  showEmoteAutocomplete,
  emoteAutocompleteMode,
  inputRef,
}: {
  useYoutubeEmbed: boolean;
  youtubeVideoId: string;
  youtubeSession?: PlatformSession;
  ytMessages: YTMessage[];
  onOptimisticMessage: (id: string, text: string) => void;
  onOptimisticFailed: (id: string) => void;
  onError: (msg: string) => void;
  showEmoteAutocomplete: boolean;
  emoteAutocompleteMode?: EmoteAutocompleteMode;
  inputRef: React.RefObject<YouTubeMessageInputHandle | null>;
}) {
  if (useYoutubeEmbed) return null;
  if (youtubeSession) {
    return (
      <YouTubeMessageInput
        ref={inputRef}
        youtubeVideoId={youtubeVideoId}
        chatMessages={ytMessages}
        onOptimisticMessage={onOptimisticMessage}
        onOptimisticFailed={onOptimisticFailed}
        onError={onError}
        showEmoteAutocomplete={showEmoteAutocomplete}
        emoteAutocompleteMode={emoteAutocompleteMode}
      />
    );
  }
  return (
    <div
      style={{
        padding: "8px 12px",
        fontSize: "12px",
        color: "#aaa",
        textAlign: "center",
        backgroundColor: "#0f0f0f",
      }}
    >
      <button
        type="button"
        onClick={() =>
          (
            document.querySelector<HTMLElement>(
              ".login-btn.youtube-btn",
            ) as HTMLElement | null
          )?.click()
        }
        style={{
          color: "#ff6b6b",
          background: "none",
          border: "none",
          padding: 0,
          cursor: "pointer",
          fontSize: "inherit",
        }}
      >
        Login with YouTube
      </button>{" "}
      to send messages
    </div>
  );
}

function EmptyState({
  ytLoading,
  ytError,
  linkedYoutubeUrl,
  onSetManualVideoId,
  onSetShowYoutubeSection,
}: {
  ytLoading: boolean;
  ytError: string | null;
  linkedYoutubeUrl: string;
  onSetManualVideoId: (id: string) => void;
  onSetShowYoutubeSection: (show: boolean) => void;
}) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#0f0f0f",
        padding: "20px",
        gap: "10px",
      }}
    >
      {ytLoading ? (
        <p style={{ color: "#aaa", fontSize: "13px", textAlign: "center" }}>
          🔍 Looking for live stream on YouTube…
        </p>
      ) : (
        <>
          <p style={{ color: "#aaa", fontSize: "13px", textAlign: "center" }}>
            YouTube linked: {linkedYoutubeUrl}
            <br />
            {ytError ? (
              <span style={{ color: "#f87171" }}>
                {ytError}. You can enter a video ID manually:
              </span>
            ) : (
              <span>No live stream detected. Enter a video ID manually:</span>
            )}
          </p>
          <ManualVideoForm onSubmit={onSetManualVideoId} />
          <button
            type="button"
            onClick={() => onSetShowYoutubeSection(false)}
            style={{
              background: "#333",
              color: "#fff",
              border: "none",
              borderRadius: "0px",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: "13px",
            }}
          >
            Remove
          </button>
        </>
      )}
    </div>
  );
}

export default function YouTubePanel({
  linkedYoutubeUrl,
  youtubeVideoId,
  ytNotice,
  channel,
  useYoutubeEmbed,
  ytMessages,
  ytOptimisticMessages,
  ytLoading,
  ytError,
  onSetManualVideoId,
  onSetShowYoutubeSection,
  fontSize,
  chatFont,
  splitChatEnabled,
  showDeletedMessages,
  onYtMessages,
  youtubeSession,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  onConnectionChange,
  onUsernameClick,
  style,
  renderThirdPartyEmotes,
  showEmoteAutocomplete = false,
  emoteAutocompleteMode,
  markFirstMessages = false,
  streamStartedAt = null,
}: YouTubePanelProps) {
  const messageInputRef = useRef<YouTubeMessageInputHandle>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The desktop shell swaps the iframe for its own chat window. Rendering the
  // iframe first lets YouTube open the embed URL in the system browser before
  // that branch takes over. The client snapshot keeps the first render
  // identical to the server output, so the iframe never mounts early.
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const desktopOfficial = isClient && useYoutubeEmbed && isTauriShell();

  const handleUsernameClick = useCallback(
    (e: React.MouseEvent, author: string, avatar?: string) => {
      e.preventDefault();
      e.stopPropagation();
      messageInputRef.current?.insertMention(author);
      onUsernameClick?.(e, author, avatar);
    },
    [onUsernameClick],
  );

  const handleTogglePicker = useCallback(
    () => setPickerOpen((open) => !open),
    [],
  );

  const handleRemoveChat = useCallback(
    () => onSetShowYoutubeSection(false),
    [onSetShowYoutubeSection],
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
      <PanelNotice notice={ytNotice} />

      {pickerOpen && youtubeVideoId ? (
        <ManualVideoForm
          onSubmit={(videoId) => {
            onSetManualVideoId(videoId);
            setPickerOpen(false);
          }}
          onCancel={() => setPickerOpen(false)}
        />
      ) : null}

      {youtubeVideoId ? (
        <>
          {desktopOfficial ? (
            <>
              <OfficialChatBar
                youtubeVideoId={youtubeVideoId}
                onTogglePicker={handleTogglePicker}
                onRemove={handleRemoveChat}
              />
              <DesktopYouTubeChat videoId={youtubeVideoId} />
            </>
          ) : (
            <ChatSurface
              useYoutubeEmbed={useYoutubeEmbed}
              isClient={isClient}
              youtubeVideoId={youtubeVideoId}
              channel={channel}
              authUserId={youtubeSession?.userId}
              ytMessages={ytMessages}
              ytOptimisticMessages={ytOptimisticMessages}
              fontSize={fontSize}
              chatFont={chatFont}
              splitChatEnabled={splitChatEnabled}
              showDeletedMessages={showDeletedMessages}
              onYtMessages={onYtMessages}
              onConnectionChange={onConnectionChange}
              onUsernameClick={handleUsernameClick}
              renderThirdPartyEmotes={renderThirdPartyEmotes}
              markFirstMessages={markFirstMessages}
              streamStartedAt={streamStartedAt}
              onTogglePicker={handleTogglePicker}
              onRemove={handleRemoveChat}
            />
          )}
          <Composer
            useYoutubeEmbed={useYoutubeEmbed}
            youtubeVideoId={youtubeVideoId}
            youtubeSession={youtubeSession}
            ytMessages={ytMessages}
            onOptimisticMessage={onOptimisticMessage}
            onOptimisticFailed={onOptimisticFailed}
            onError={onError}
            showEmoteAutocomplete={showEmoteAutocomplete}
            emoteAutocompleteMode={emoteAutocompleteMode}
            inputRef={messageInputRef}
          />
        </>
      ) : (
        <EmptyState
          ytLoading={ytLoading}
          ytError={ytError}
          linkedYoutubeUrl={linkedYoutubeUrl}
          onSetManualVideoId={onSetManualVideoId}
          onSetShowYoutubeSection={onSetShowYoutubeSection}
        />
      )}
    </div>
  );
}
