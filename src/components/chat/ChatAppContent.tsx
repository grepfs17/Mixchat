import { useCallback, type RefObject } from "react";
import ChatDisplay from "./display";
import UnifiedInput, { type UnifiedInputHandle } from "./shared/UnifiedInput";
import MessageInput, { type MessageInputHandle } from "./shared/MessageInput";
import YouTubeChat from "./shared/YouTubeChat";
import TikTokChat from "./shared/TikTokChat";
import KickChat from "./shared/KickChat";
import KickMessageInput from "./shared/KickMessageInput";
import UnifiedChat from "./unified";
import SplitLayout from "./SplitLayout";
import type {
  ChatAppState,
  ChatAppStateProps,
} from "../../hooks/chat/useChatAppState";
import type { ChatFont, TwitchMessage } from "../../lib/types";
import { MAX_DISPLAYED_MESSAGES } from "../../lib/types";
import { getUnmatchedTikTokOptimistic } from "../../lib/tiktokMessages";
import { getUnmatchedKickOptimistic } from "../../lib/kickTypes";
import type { KickMessage, TikTokMessage, YTMessage } from "./unified/types";

export interface YtConnectionState {
  connected: boolean;
  loading: boolean;
  error: string | null;
  reconnecting: boolean;
}

/**
 * First-message marks are global; when the user picked channels in the
 * setting they only apply on those channels. An empty selection applies
 * everywhere.
 */
export function isFirstMessageChannelInScope(
  channelName: string | undefined,
  selectedChannels: string[],
): boolean {
  if (selectedChannels.length === 0) return true;
  const normalized = (channelName ?? "").trim().toLowerCase();
  return selectedChannels.some((c) => c.toLowerCase() === normalized);
}

function resolveChatAppSettings(appProps: ChatAppStateProps) {
  return {
    fontSize: appProps.fontSize ?? 14,
    chatFont: appProps.chatFont ?? ("inter" as ChatFont),
    splitChatEnabled: appProps.splitChatEnabled ?? false,
    showDeletedMessages: appProps.showDeletedMessages ?? true,
    maxDisplayedMessages:
      appProps.maxDisplayedMessages ?? MAX_DISPLAYED_MESSAGES,
    hideViewerCount: appProps.hideViewerCount ?? false,
    sidebarVisible: appProps.sidebarVisible ?? true,
    showStreamEmbed: appProps.showStreamEmbed ?? true,
    renderThirdPartyEmotesOnYoutube:
      appProps.renderThirdPartyEmotesOnYoutube ?? false,
    showEmoteAutocompleteOnYoutube:
      appProps.showEmoteAutocompleteOnYoutube ?? false,
    markFirstMessages: appProps.markFirstMessages ?? false,
    markFirstMessageChannels: appProps.markFirstMessageChannels ?? [],
    isOnOwnChannel: appProps.isOnOwnChannel ?? false,
  };
}

function shouldMarkFirstMessages(
  markFirstMessages: boolean,
  selectedChannels: string[],
  channelName: string | undefined,
): boolean {
  return (
    markFirstMessages &&
    isFirstMessageChannelInScope(channelName, selectedChannels)
  );
}

function getViewerUsername(session: { username?: string } | undefined): string {
  return session?.username ?? "";
}

function getViewerDisplayName(
  session: { displayName?: string } | undefined,
): string | undefined {
  return session?.displayName;
}

/** Reads the VOD playhead for stream-note timestamps. */
function readVodOffsetMs(
  playerRef: RefObject<{ getCurrentTime(): number } | null> | undefined,
): number | null {
  const player = playerRef?.current;
  if (!player) return null;
  try {
    const seconds = player.getCurrentTime();
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.round(seconds * 1000);
  } catch {
    return null;
  }
}

function getDisplayYoutubeMessages(
  isVodPlayback: boolean,
  ytMessages: YTMessage[],
  ytOptimisticMessages: YTMessage[],
  getYtMessageText: (message: YTMessage) => string,
): YTMessage[] {
  if (isVodPlayback) return [];

  const normalize = (value: string) =>
    value.normalize("NFKC").trim().toLowerCase();
  const pending = ytOptimisticMessages.filter((optimistic) => {
    const optimisticText = normalize(getYtMessageText(optimistic));
    const optimisticAuthor = normalize(optimistic.author);
    return !ytMessages.some((message) => {
      const messageText = normalize(getYtMessageText(message));
      if (optimistic.authorChannelId && message.authorChannelId) {
        return (
          message.authorChannelId === optimistic.authorChannelId &&
          messageText === optimisticText
        );
      }
      return (
        normalize(message.author) === optimisticAuthor &&
        messageText === optimisticText
      );
    });
  });

  return [...ytMessages, ...pending];
}

function getDisplayTikTokMessages(
  isVodPlayback: boolean,
  ttMessages: TikTokMessage[],
  ttOptimisticMessages: TikTokMessage[],
): TikTokMessage[] {
  if (isVodPlayback) return [];
  const pending = getUnmatchedTikTokOptimistic(
    ttMessages,
    ttOptimisticMessages,
  );
  return [...ttMessages, ...pending];
}

function getDisplayKickMessages(
  isVodPlayback: boolean,
  kickMessages: KickMessage[],
  kickOptimisticMessages: KickMessage[],
): KickMessage[] {
  if (isVodPlayback) return [];
  const pending = getUnmatchedKickOptimistic(
    kickMessages,
    kickOptimisticMessages,
  );
  return pending.length > 0 ? [...kickMessages, ...pending] : kickMessages;
}

interface YoutubeChatDisplay {
  ytConnectionState: YtConnectionState | undefined;
  ytLoading: boolean;
  ytError: string | null;
  twitchConnected: boolean;
}

function getYoutubeChatDisplay(
  isVodPlayback: boolean,
  linkedYoutubeUrl: string | undefined,
  ytConnectionState: YtConnectionState,
  ytLoading: boolean,
  ytError: string | null,
  isTwitchChatConnected: boolean,
): YoutubeChatDisplay {
  if (isVodPlayback) {
    return {
      ytConnectionState: undefined,
      ytLoading: false,
      ytError: null,
      twitchConnected: true,
    };
  }
  return {
    ytConnectionState: linkedYoutubeUrl ? ytConnectionState : undefined,
    ytLoading,
    ytError,
    twitchConnected: isTwitchChatConnected,
  };
}

interface LiveChatInteractions {
  onReply?: (message: TwitchMessage) => void;
  onMentionUser?: (username: string) => void;
  streamUptime?: string;
}

function getLiveChatInteractions(
  isVodPlayback: boolean,
  onReply: (message: TwitchMessage) => void,
  onMentionUser: (username: string) => void,
  streamUptime: string | undefined,
): LiveChatInteractions {
  if (isVodPlayback) return {};
  return {
    onReply,
    onMentionUser,
    streamUptime,
  };
}

function shouldShowHiddenYoutubeChat(
  isVodPlayback: boolean,
  linkedYoutubeUrl: string | undefined,
  youtubeVideoId: string | null | undefined,
  showYoutubeSection: boolean,
): boolean {
  return (
    !isVodPlayback &&
    Boolean(linkedYoutubeUrl) &&
    Boolean(youtubeVideoId) &&
    showYoutubeSection
  );
}

function shouldShowHiddenTikTokChat(
  isVodPlayback: boolean,
  tiktokUsername: string | null | undefined,
): boolean {
  return !isVodPlayback && Boolean(tiktokUsername);
}

export function shouldMountTikTokChat(
  isVodPlayback: boolean,
  linkedTikTokUsername: string | null | undefined,
  unifyChatEnabled: boolean | undefined,
  showTikTokSection: boolean,
): boolean {
  return (
    !isVodPlayback &&
    Boolean(linkedTikTokUsername) &&
    (Boolean(unifyChatEnabled) || showTikTokSection)
  );
}

export function shouldMountKickChat(
  isVodPlayback: boolean,
  linkedKickSlug: string | null | undefined,
  unifyChatEnabled: boolean | undefined,
  showKickSection: boolean,
): boolean {
  return (
    !isVodPlayback &&
    Boolean(linkedKickSlug) &&
    (Boolean(unifyChatEnabled) || showKickSection)
  );
}

function hasYoutubeInput(
  linkedYoutubeUrl: string | undefined,
  youtubeVideoId: string | null | undefined,
): boolean {
  return Boolean(linkedYoutubeUrl && youtubeVideoId);
}

function getUnifiedChannelName(channelName: string | undefined): string {
  return channelName ?? "";
}

interface ChatAppContentProps {
  state: ChatAppState;
  appProps: ChatAppStateProps;
  ytConnectionState: YtConnectionState;
  onYtConnectionChange: (state: YtConnectionState) => void;
  ttConnectionState: YtConnectionState;
  onTtConnectionChange: (state: YtConnectionState) => void;
  kickConnectionState: YtConnectionState;
  onKickConnectionChange: (state: YtConnectionState) => void;
  messageInputRef: RefObject<MessageInputHandle | null>;
  unifiedInputRef: RefObject<UnifiedInputHandle | null>;
  onMentionUser: (username: string) => void;
  onOpenModTools: () => void;
  onNotification: (message: string, type: "success" | "error" | "info") => void;
  showModTools: boolean;
}

export default function ChatAppContent(props: ChatAppContentProps) {
  return props.appProps.unifyChatEnabled ? (
    <UnifiedChatContent {...props} />
  ) : (
    <SplitChatContent {...props} />
  );
}

/**
 * Chat, header, and status data shared by the unified and split layouts. VOD
 * playback replaces live chat with the replay and hides live-only values.
 */
function deriveVodDisplay(
  state: Pick<
    ChatAppState,
    | "isVodPlayback"
    | "messages"
    | "isLoading"
    | "vodMessages"
    | "vodChatLoading"
    | "streamTitle"
    | "streamGameName"
    | "streamIsLive"
    | "vodTitle"
    | "vodGameName"
  >,
  viewerCount: number | null | undefined,
) {
  return {
    messages: state.isVodPlayback ? state.vodMessages : state.messages,
    loading: state.isVodPlayback ? state.vodChatLoading : state.isLoading,
    streamTitle: state.isVodPlayback ? state.vodTitle : state.streamTitle,
    streamGameName: state.isVodPlayback
      ? state.vodGameName
      : state.streamGameName,
    streamIsLive: state.isVodPlayback ? false : state.streamIsLive,
    viewerCount: state.isVodPlayback ? null : viewerCount,
  };
}

function pickChatState<T>(
  isVodPlayback: boolean,
  key: string | null | undefined,
  state: T | undefined,
): T | undefined {
  return !isVodPlayback && key ? state : undefined;
}

function HiddenUnifiedPlatformChats({
  isVodPlayback,
  linkedYoutubeUrl,
  linkedKickSlug,
  youtubeVideoId,
  tiktokUsername,
  showYoutubeSection,
  selectedTwitchChannelName,
  youtubeSession,
  ytConnectionState,
  onYtConnectionChange,
  ttConnectionState,
  onTtConnectionChange,
  kickConnectionState,
  onKickConnectionChange,
  fontSize,
  chatFont,
  splitChatEnabled,
  renderThirdPartyEmotesOnYoutube,
  ytMessages,
  handleYtMessages,
  markYtMessageDeleted,
  ttMessages,
  handleTtMessages,
  kickChatMounted,
  kickChannel,
  kickChannelLoading,
  kickChannelError,
  retryKickChannel,
  kickMessages,
  kickOptimisticMessages,
  handleKickHistory,
  handleKickMessage,
  handleKickMessageDeleted,
  handleKickUserBanned,
}: {
  isVodPlayback: boolean;
  linkedYoutubeUrl?: string;
  linkedKickSlug?: string;
  youtubeVideoId: string | null;
  tiktokUsername: string | null;
  showYoutubeSection: boolean;
  selectedTwitchChannelName: string;
  youtubeSession?: import("../../lib/types").PlatformSession;
  ytConnectionState: YtConnectionState;
  onYtConnectionChange: (state: YtConnectionState) => void;
  ttConnectionState: YtConnectionState;
  onTtConnectionChange: (state: YtConnectionState) => void;
  kickConnectionState: YtConnectionState;
  onKickConnectionChange: (state: YtConnectionState) => void;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  renderThirdPartyEmotesOnYoutube: boolean;
  ytMessages: YTMessage[];
  handleYtMessages: (messages: YTMessage[]) => void;
  markYtMessageDeleted: (id: string, deletedByText?: string) => void;
  ttMessages: TikTokMessage[];
  handleTtMessages: (messages: TikTokMessage[]) => void;
  kickChatMounted: boolean;
  kickChannel: ChatAppState["kickChannel"];
  kickChannelLoading: boolean;
  kickChannelError: string | null;
  retryKickChannel: () => void;
  kickMessages: KickMessage[];
  kickOptimisticMessages: KickMessage[];
  handleKickHistory: ChatAppState["handleKickHistory"];
  handleKickMessage: ChatAppState["handleKickMessage"];
  handleKickMessageDeleted: ChatAppState["handleKickMessageDeleted"];
  handleKickUserBanned: ChatAppState["handleKickUserBanned"];
}) {
  const showHiddenYoutubeChat = shouldShowHiddenYoutubeChat(
    isVodPlayback,
    linkedYoutubeUrl,
    youtubeVideoId,
    showYoutubeSection,
  );
  const showHiddenTikTokChat = shouldShowHiddenTikTokChat(
    isVodPlayback,
    tiktokUsername,
  );
  return (
    <>
      {showHiddenYoutubeChat && youtubeVideoId && (
        <div style={{ display: "none" }} aria-hidden="true">
          <YouTubeChat
            videoId={youtubeVideoId}
            channel={selectedTwitchChannelName}
            authUserId={youtubeSession?.userId}
            onMessages={handleYtMessages}
            onMessageDeleted={markYtMessageDeleted}
            onConnectionChange={onYtConnectionChange}
            fontSize={fontSize}
            chatFont={chatFont}
            splitChatEnabled={splitChatEnabled}
            showDeletedMessages={true}
            renderThirdPartyEmotes={renderThirdPartyEmotesOnYoutube}
            enableLazyHistory={false}
          />
        </div>
      )}
      {showHiddenTikTokChat && tiktokUsername && (
        <div style={{ display: "none" }} aria-hidden="true">
          <TikTokChat
            username={tiktokUsername}
            channel={selectedTwitchChannelName}
            onMessages={handleTtMessages}
            onConnectionChange={onTtConnectionChange}
            fontSize={fontSize}
            chatFont={chatFont}
            splitChatEnabled={splitChatEnabled}
            enableLazyHistory={false}
          />
        </div>
      )}
      {kickChatMounted && linkedKickSlug && (
        <div style={{ display: "none" }} aria-hidden="true">
          <KickChat
            slug={linkedKickSlug}
            channel={selectedTwitchChannelName}
            channelInfo={kickChannel}
            channelLoading={kickChannelLoading}
            channelError={kickChannelError}
            onRetryChannel={retryKickChannel}
            messages={kickMessages}
            optimisticMessages={kickOptimisticMessages}
            onHistory={handleKickHistory}
            onMessage={handleKickMessage}
            onMessageDeleted={handleKickMessageDeleted}
            onUserBanned={handleKickUserBanned}
            onConnectionChange={onKickConnectionChange}
            fontSize={fontSize}
            chatFont={chatFont}
            splitChatEnabled={splitChatEnabled}
            enableLazyHistory={false}
          />
        </div>
      )}
    </>
  );
}

interface UnifiedChatSurfaceProps {
  state: ChatAppState;
  appProps: ChatAppStateProps;
  display: ReturnType<typeof deriveVodDisplay>;
  displayYtMessages: YTMessage[];
  displayTtMessages: TikTokMessage[];
  displayKickMessages: KickMessage[];
  youtubeChatDisplay: ReturnType<typeof getYoutubeChatDisplay>;
  interactions: LiveChatInteractions;
  tiktokChatState?: YtConnectionState;
  kickChatState?: YtConnectionState;
  unifiedChannelName: string;
  viewerDisplayName?: string;
  markFirstMessagesActive: boolean;
  getVodOffsetMs: () => number | null;
  onNotification: (message: string, type: "success" | "error" | "info") => void;
  onOpenModTools: () => void;
  showModTools: boolean;
  selectedTwitchChannelName: string;
  selectedTwitchChannelDisplayName: string;
  fontSize: number;
  chatFont: ChatFont;
  splitChatEnabled: boolean;
  showDeletedMessages: boolean;
  maxDisplayedMessages: number;
  hideViewerCount: boolean;
  sidebarVisible: boolean;
  showStreamEmbed: boolean;
  renderThirdPartyEmotesOnYoutube: boolean;
  markFirstMessages: boolean;
  isOnOwnChannel: boolean;
  streamStartedAt?: Date | null;
  linkedKickSlug?: string;
  tiktokUsername: string | null;
}

function UnifiedChatSurface(props: UnifiedChatSurfaceProps) {
  const {
    state,
    appProps,
    display,
    displayYtMessages,
    displayTtMessages,
    displayKickMessages,
    youtubeChatDisplay,
    interactions,
    tiktokChatState,
    kickChatState,
    unifiedChannelName,
    viewerDisplayName,
    markFirstMessagesActive,
    getVodOffsetMs,
    onNotification,
    onOpenModTools,
    showModTools,
    selectedTwitchChannelName,
    selectedTwitchChannelDisplayName,
    fontSize,
    chatFont,
    splitChatEnabled,
    showDeletedMessages,
    maxDisplayedMessages,
    hideViewerCount,
    sidebarVisible,
    showStreamEmbed,
    renderThirdPartyEmotesOnYoutube,
    markFirstMessages,
    isOnOwnChannel,
    streamStartedAt,
    linkedKickSlug,
    tiktokUsername,
  } = props;

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <ChatDisplay
        messages={display.messages}
        isLoading={display.loading}
        vodMode={state.isVodPlayback}
        vodError={state.vodChatError}
        onDownloadVod={state.downloadVod}
        onDownloadVodChat={state.downloadVodChat}
        selectedPlatforms={state.selectedPlatforms}
        onReply={interactions.onReply}
        onMentionUser={interactions.onMentionUser}
        channelName={selectedTwitchChannelName}
        channelDisplayName={selectedTwitchChannelDisplayName}
        streamTitle={display.streamTitle}
        streamGameName={display.streamGameName}
        isStreamLive={display.streamIsLive}
        streamUptime={interactions.streamUptime}
        streamStartedAt={streamStartedAt}
        vodId={state.activeVodId}
        getVodOffsetMs={getVodOffsetMs}
        onOpenVod={appProps.onOpenVod}
        youtubeVideoId={state.youtubeVideoId}
        viewerCount={display.viewerCount}
        hideViewerCount={hideViewerCount}
        onRefreshEmotes={state.handleRefreshEmotes}
        isRefreshingEmotes={state.isRefreshingEmotes}
        onToggleSidebar={appProps.onToggleSidebar}
        sidebarVisible={sidebarVisible}
        onCopyMessage={() => onNotification("Message copied!", "success")}
        showStreamEmbed={showStreamEmbed}
        onToggleStreamEmbed={appProps.onToggleStreamEmbed}
        currentUserDisplayName={viewerDisplayName}
        fontSize={fontSize}
        chatFont={chatFont}
        splitChatEnabled={splitChatEnabled}
        onUpdateTitle={state.handleUpdateTitle}
        onUpdateCategory={state.handleUpdateCategory}
        onSearchCategories={state.handleSearchCategories}
        youtubeVideos={state.ytVideos}
        onSelectYoutubeVideo={state.selectYoutubeVideo}
        ignoredUsers={state.ignoredUsers}
        ytMessages={state.ytMessages}
        showModTools={showModTools}
        onOpenModTools={onOpenModTools}
        subscriptionStatuses={state.subscriptionStatuses}
        redemptionPubSubStatus={state.redemptionPubSubStatus}
        isOnOwnChannel={isOnOwnChannel}
        maxDisplayedMessages={maxDisplayedMessages}
        markFirstMessages={markFirstMessagesActive}
        unifiedChatSlot={
          <UnifiedChat
            ref={state.unifiedChatRef}
            twitchMessages={display.messages}
            channelName={unifiedChannelName}
            ytMessages={displayYtMessages}
            ytConnectionState={youtubeChatDisplay.ytConnectionState}
            ytLoading={youtubeChatDisplay.ytLoading}
            ytError={youtubeChatDisplay.ytError}
            ttMessages={displayTtMessages}
            tiktokUsername={tiktokUsername}
            ttConnectionState={tiktokChatState}
            ttLoading={tiktokChatState?.loading ?? false}
            ttError={tiktokChatState?.error ?? null}
            kickMessages={displayKickMessages}
            kickSlug={linkedKickSlug}
            kickConnectionState={kickChatState}
            kickLoading={kickChatState?.loading ?? false}
            kickError={kickChatState?.error ?? null}
            twitchConnected={youtubeChatDisplay.twitchConnected}
            onReply={interactions.onReply}
            onMentionUser={interactions.onMentionUser}
            onCopyMessage={() => onNotification("Message copied!", "success")}
            currentUserDisplayName={viewerDisplayName}
            fontSize={fontSize}
            chatFont={chatFont}
            splitChatEnabled={splitChatEnabled}
            ignoredUsers={state.ignoredUsers}
            showDeletedMessages={showDeletedMessages}
            maxDisplayedMessages={maxDisplayedMessages}
            renderThirdPartyEmotesOnYoutube={renderThirdPartyEmotesOnYoutube}
            markFirstMessages={markFirstMessagesActive}
            streamStartedAt={streamStartedAt}
          />
        }
      />
    </div>
  );
}

function UnifiedChatInputArea({
  state,
  appProps,
  unifiedInputRef,
  viewerUsername,
  youtubeInputAvailable,
  isVodPlayback,
  onNotification,
  renderThirdPartyEmotesOnYoutube,
  showEmoteAutocompleteOnYoutube,
}: {
  state: ChatAppState;
  appProps: ChatAppStateProps;
  unifiedInputRef: RefObject<UnifiedInputHandle | null>;
  viewerUsername: string;
  youtubeInputAvailable: boolean;
  isVodPlayback: boolean;
  onNotification: (message: string, type: "success" | "error" | "info") => void;
  renderThirdPartyEmotesOnYoutube: boolean;
  showEmoteAutocompleteOnYoutube: boolean;
}) {
  const { linkedKickSlug, kickSession, onKickLogin } = appProps;
  if (isVodPlayback) return null;
  const { kickChannel, kickMessages, youtubeVideoId, ytMessages } = state;
  return (
    <>
      <UnifiedInput
        ref={unifiedInputRef}
        onSendMessage={state.handleSendMessage}
        isLoading={state.isLoading}
        replyingTo={state.replyingTo}
        onCancelReply={() => state.setReplyingTo(undefined)}
        chatMessages={state.messages}
        currentUsername={viewerUsername}
        onInputFocus={() => state.unifiedChatRef.current?.scrollToBottom()}
        slowModeWaitTime={state.slowModeWaitTime}
        followerModeMinutes={state.followerModeMinutes}
        isFollowing={state.isFollowingChannelState}
        channelName={appProps.selectedTwitchChannelName ?? ""}
        youtubeVideoId={youtubeVideoId}
        ytChatMessages={ytMessages}
        onOptimisticYoutube={state.handleYtOptimisticMessage}
        onOptimisticYoutubeFailed={state.handleYtOptimisticFailed}
        youtubeAvailable={youtubeInputAvailable}
        youtubeAuthenticated={Boolean(appProps.youtubeSession)}
        onYoutubeLogin={appProps.onYoutubeLogin}
        emoteAutocompleteMode={appProps.emoteAutocompleteMode}
        showEmoteAutocompleteOnYoutube={
          renderThirdPartyEmotesOnYoutube && showEmoteAutocompleteOnYoutube
        }
      />
      {linkedKickSlug && kickSession && kickChannel && (
        <KickMessageInput
          slug={linkedKickSlug}
          broadcasterUserId={kickChannel.userId}
          chatMessages={kickMessages}
          currentUsername={kickSession.username || kickSession.displayName}
          emoteAutocompleteMode={appProps.emoteAutocompleteMode}
          onOptimisticMessage={state.handleKickOptimisticMessage}
          onOptimisticFailed={state.handleKickOptimisticFailed}
          onError={(message) => onNotification(message, "error")}
        />
      )}
      {linkedKickSlug && !kickSession && onKickLogin && (
        <div className="kick-readonly-bar">
          <button
            type="button"
            className="kick-signin-btn"
            onClick={onKickLogin}
          >
            Sign in with Kick to chat
          </button>
        </div>
      )}
    </>
  );
}

function UnifiedChatContent({
  state,
  appProps,
  ytConnectionState,
  onYtConnectionChange,
  ttConnectionState,
  onTtConnectionChange,
  kickConnectionState,
  onKickConnectionChange,
  unifiedInputRef,
  onMentionUser,
  onOpenModTools,
  onNotification,
  showModTools,
}: ChatAppContentProps) {
  const {
    linkedYoutubeUrl,
    linkedKickSlug,
    selectedTwitchChannelName = "",
    selectedTwitchChannelDisplayName = "",
    youtubeSession,
    viewerCount,
  } = appProps;
  const {
    fontSize,
    chatFont,
    splitChatEnabled,
    showDeletedMessages,
    maxDisplayedMessages,
    hideViewerCount,
    sidebarVisible,
    showStreamEmbed,
    renderThirdPartyEmotesOnYoutube,
    showEmoteAutocompleteOnYoutube,
    markFirstMessages,
    markFirstMessageChannels,
    isOnOwnChannel,
  } = resolveChatAppSettings(appProps);
  const {
    isTwitchChatConnected,
    isVodPlayback,
    vodPlayerRef,
    setReplyingTo,
    streamUptime,
    streamStartedAt,
    ytMessages,
    ytOptimisticMessages,
    youtubeVideoId,
    getYtMessageText,
    ytLoading,
    ytError,
    tiktokUsername,
    ttMessages,
    ttOptimisticMessages,
    showKickSection,
    kickMessages,
    kickOptimisticMessages,
    kickChannel,
    kickChannelLoading,
    kickChannelError,
    retryKickChannel,
    handleKickHistory,
    handleKickMessage,
    handleKickMessageDeleted,
    handleKickUserBanned,
    handleTtMessages,
    handleYtMessages,
    markYtMessageDeleted,
  } = state;

  const handleReply = useCallback(
    (message: TwitchMessage) => setReplyingTo(message),
    [setReplyingTo],
  );
  const getVodOffsetMs = useCallback(
    () => readVodOffsetMs(vodPlayerRef),
    [vodPlayerRef],
  );
  const markFirstMessagesActive = shouldMarkFirstMessages(
    markFirstMessages,
    markFirstMessageChannels,
    selectedTwitchChannelName,
  );
  const display = deriveVodDisplay(state, viewerCount);
  const displayYtMessages = getDisplayYoutubeMessages(
    isVodPlayback,
    ytMessages,
    ytOptimisticMessages,
    getYtMessageText,
  );
  const displayTtMessages = getDisplayTikTokMessages(
    isVodPlayback,
    ttMessages,
    ttOptimisticMessages,
  );
  const displayKickMessages = getDisplayKickMessages(
    isVodPlayback,
    kickMessages,
    kickOptimisticMessages,
  );
  const tiktokChatState = pickChatState(
    isVodPlayback,
    tiktokUsername,
    ttConnectionState,
  );
  const kickChatState = pickChatState(
    isVodPlayback,
    linkedKickSlug,
    kickConnectionState,
  );
  const youtubeChatDisplay = getYoutubeChatDisplay(
    isVodPlayback,
    linkedYoutubeUrl,
    ytConnectionState,
    ytLoading,
    ytError,
    isTwitchChatConnected,
  );
  const interactions = getLiveChatInteractions(
    isVodPlayback,
    handleReply,
    onMentionUser,
    streamUptime,
  );
  const youtubeInputAvailable = hasYoutubeInput(
    linkedYoutubeUrl,
    youtubeVideoId,
  );
  const unifiedChannelName = getUnifiedChannelName(selectedTwitchChannelName);
  const viewerUsername = getViewerUsername(appProps.twitchSession);
  const viewerDisplayName = getViewerDisplayName(appProps.twitchSession);
  const kickChatMounted = shouldMountKickChat(
    isVodPlayback,
    linkedKickSlug,
    appProps.unifyChatEnabled,
    showKickSection,
  );

  return (
    <>
      <HiddenUnifiedPlatformChats
        isVodPlayback={isVodPlayback}
        linkedYoutubeUrl={linkedYoutubeUrl}
        linkedKickSlug={linkedKickSlug}
        youtubeVideoId={youtubeVideoId}
        tiktokUsername={tiktokUsername}
        showYoutubeSection={state.showYoutubeSection}
        selectedTwitchChannelName={selectedTwitchChannelName}
        youtubeSession={youtubeSession}
        ytConnectionState={ytConnectionState}
        onYtConnectionChange={onYtConnectionChange}
        ttConnectionState={ttConnectionState}
        onTtConnectionChange={onTtConnectionChange}
        kickConnectionState={kickConnectionState}
        onKickConnectionChange={onKickConnectionChange}
        fontSize={fontSize}
        chatFont={chatFont}
        splitChatEnabled={splitChatEnabled}
        renderThirdPartyEmotesOnYoutube={renderThirdPartyEmotesOnYoutube}
        ytMessages={ytMessages}
        handleYtMessages={handleYtMessages}
        markYtMessageDeleted={markYtMessageDeleted}
        ttMessages={ttMessages}
        handleTtMessages={handleTtMessages}
        kickChatMounted={kickChatMounted}
        kickChannel={kickChannel}
        kickChannelLoading={kickChannelLoading}
        kickChannelError={kickChannelError}
        retryKickChannel={retryKickChannel}
        kickMessages={kickMessages}
        kickOptimisticMessages={kickOptimisticMessages}
        handleKickHistory={handleKickHistory}
        handleKickMessage={handleKickMessage}
        handleKickMessageDeleted={handleKickMessageDeleted}
        handleKickUserBanned={handleKickUserBanned}
      />
      <UnifiedChatSurface
        state={state}
        appProps={appProps}
        display={display}
        displayYtMessages={displayYtMessages}
        displayTtMessages={displayTtMessages}
        displayKickMessages={displayKickMessages}
        youtubeChatDisplay={youtubeChatDisplay}
        interactions={interactions}
        tiktokChatState={tiktokChatState}
        kickChatState={kickChatState}
        unifiedChannelName={unifiedChannelName}
        viewerDisplayName={viewerDisplayName}
        markFirstMessagesActive={markFirstMessagesActive}
        getVodOffsetMs={getVodOffsetMs}
        onNotification={onNotification}
        onOpenModTools={onOpenModTools}
        showModTools={showModTools}
        selectedTwitchChannelName={selectedTwitchChannelName}
        selectedTwitchChannelDisplayName={selectedTwitchChannelDisplayName}
        fontSize={fontSize}
        chatFont={chatFont}
        splitChatEnabled={splitChatEnabled}
        showDeletedMessages={showDeletedMessages}
        maxDisplayedMessages={maxDisplayedMessages}
        hideViewerCount={hideViewerCount}
        sidebarVisible={sidebarVisible}
        showStreamEmbed={showStreamEmbed}
        renderThirdPartyEmotesOnYoutube={renderThirdPartyEmotesOnYoutube}
        markFirstMessages={markFirstMessagesActive}
        isOnOwnChannel={isOnOwnChannel}
        streamStartedAt={streamStartedAt}
        linkedKickSlug={linkedKickSlug}
        tiktokUsername={tiktokUsername}
      />
      <UnifiedChatInputArea
        state={state}
        appProps={appProps}
        unifiedInputRef={unifiedInputRef}
        viewerUsername={viewerUsername}
        youtubeInputAvailable={youtubeInputAvailable}
        isVodPlayback={isVodPlayback}
        onNotification={onNotification}
        renderThirdPartyEmotesOnYoutube={renderThirdPartyEmotesOnYoutube}
        showEmoteAutocompleteOnYoutube={showEmoteAutocompleteOnYoutube}
      />
    </>
  );
}

function SplitChatContent({
  state,
  appProps,
  onYtConnectionChange,
  ttConnectionState,
  onTtConnectionChange,
  kickConnectionState,
  onKickConnectionChange,
  messageInputRef,
  onMentionUser,
  onOpenModTools,
  onNotification,
  showModTools,
}: ChatAppContentProps) {
  const {
    linkedYoutubeUrl,
    linkedKickSlug,
    kickSession,
    onKickLogin,
    selectedTwitchChannelName,
    selectedTwitchChannelDisplayName,
    twitchConnected,
    youtubeSession,
    useYoutubeEmbed = true,
    fontSize = 14,
    chatFont = "inter" as ChatFont,
    splitChatEnabled = false,
    showDeletedMessages = true,
    maxDisplayedMessages = MAX_DISPLAYED_MESSAGES,
    hideViewerCount = false,
    viewerCount,
    onToggleSidebar,
    sidebarVisible = true,
    showStreamEmbed = true,
    onToggleStreamEmbed,
    renderThirdPartyEmotesOnYoutube = false,
    showEmoteAutocompleteOnYoutube = false,
    markFirstMessages = false,
    markFirstMessageChannels = [],
    isOnOwnChannel = false,
  } = appProps;
  const {
    messages,
    isLoading,
    isTwitchChatConnected,
    isVodPlayback,
    activeVodId,
    vodPlayerRef,
    vodChatError,
    downloadVod,
    downloadVodChat,
    selectedPlatforms,
    setReplyingTo,
    replyingTo,
    streamUptime,
    streamStartedAt,
    handleRefreshEmotes,
    isRefreshingEmotes,
    handleUpdateTitle,
    handleUpdateCategory,
    handleSearchCategories,
    ignoredUsers,
    ytMessages,
    ytOptimisticMessages,
    chatSplitRatio,
    isDraggingChatSplit,
    setIsDraggingChatSplit,
    youtubeVideoId,
    ytVideos,
    ytNotice,
    ytLoading,
    ytError,
    setManualVideoId,
    selectYoutubeVideo,
    setShowYoutubeSection,
    handleYtMessages,
    handleYtOptimisticMessage,
    handleYtOptimisticFailed,
    tiktokUsername,
    showTikTokSection,
    ttOptimisticMessages,
    setShowTikTokSection,
    showKickSection,
    kickMessages,
    kickOptimisticMessages,
    kickChannel,
    kickChannelLoading,
    kickChannelError,
    retryKickChannel,
    setShowKickSection,
    handleKickHistory,
    handleKickMessage,
    handleKickMessageDeleted,
    handleKickUserBanned,
    handleKickOptimisticMessage,
    handleKickOptimisticFailed,
    handleTtMessages,
    handleTtOptimisticMessage,
    handleTtOptimisticFailed,
    handleSendMessage,
    slowModeWaitTime,
    followerModeMinutes,
    isFollowingChannelState,
  } = state;

  const getVodOffsetMs = useCallback(
    () => readVodOffsetMs(vodPlayerRef),
    [vodPlayerRef],
  );

  const markFirstMessagesActive =
    markFirstMessages &&
    isFirstMessageChannelInScope(
      selectedTwitchChannelName,
      markFirstMessageChannels,
    );

  const display = deriveVodDisplay(state, viewerCount);
  const displayMessages = display.messages;
  const displayLoading = display.loading;
  const displayStreamTitle = display.streamTitle;
  const displayStreamGameName = display.streamGameName;
  const displayStreamIsLive = display.streamIsLive;
  const displayViewerCount = display.viewerCount;

  return (
    <SplitLayout
      chatSlot={
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}
          >
            <ChatDisplay
              ref={state.chatDisplayRef}
              messages={displayMessages}
              isLoading={displayLoading}
              vodMode={isVodPlayback}
              vodError={vodChatError}
              onDownloadVod={downloadVod}
              onDownloadVodChat={downloadVodChat}
              twitchConnected={isVodPlayback || isTwitchChatConnected}
              selectedPlatforms={selectedPlatforms}
              onReply={
                isVodPlayback ? undefined : (message) => setReplyingTo(message)
              }
              onMentionUser={isVodPlayback ? undefined : onMentionUser}
              channelName={selectedTwitchChannelName}
              channelDisplayName={selectedTwitchChannelDisplayName}
              streamTitle={displayStreamTitle}
              streamGameName={displayStreamGameName}
              isStreamLive={displayStreamIsLive}
              streamUptime={isVodPlayback ? undefined : streamUptime}
              streamStartedAt={streamStartedAt}
              vodId={activeVodId}
              getVodOffsetMs={getVodOffsetMs}
              onOpenVod={appProps.onOpenVod}
              viewerCount={displayViewerCount}
              hideViewerCount={hideViewerCount}
              onRefreshEmotes={handleRefreshEmotes}
              isRefreshingEmotes={isRefreshingEmotes}
              onToggleSidebar={onToggleSidebar}
              sidebarVisible={sidebarVisible}
              onCopyMessage={() => onNotification("Message copied!", "success")}
              showStreamEmbed={showStreamEmbed}
              onToggleStreamEmbed={onToggleStreamEmbed}
              currentUserDisplayName={appProps.twitchSession?.displayName}
              fontSize={fontSize}
              chatFont={chatFont}
              splitChatEnabled={splitChatEnabled}
              onUpdateTitle={handleUpdateTitle}
              onUpdateCategory={handleUpdateCategory}
              onSearchCategories={handleSearchCategories}
              youtubeVideos={ytVideos}
              onSelectYoutubeVideo={selectYoutubeVideo}
              ignoredUsers={ignoredUsers}
              ytMessages={ytMessages}
              showModTools={showModTools}
              onOpenModTools={onOpenModTools}
              subscriptionStatuses={state.subscriptionStatuses}
              redemptionPubSubStatus={state.redemptionPubSubStatus}
              isOnOwnChannel={isOnOwnChannel}
              maxDisplayedMessages={maxDisplayedMessages}
              markFirstMessages={markFirstMessagesActive}
            />
          </div>
          {!isVodPlayback && (
            <MessageInput
              ref={messageInputRef}
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              isConnected={{ twitch: twitchConnected }}
              replyingTo={replyingTo}
              onCancelReply={() => setReplyingTo(undefined)}
              chatMessages={messages}
              currentUsername={appProps.twitchSession?.username || ""}
              onInputFocus={() =>
                state.chatDisplayRef.current?.scrollToBottom()
              }
              slowModeWaitTime={slowModeWaitTime}
              followerModeMinutes={followerModeMinutes}
              isFollowing={isFollowingChannelState}
              channelName={selectedTwitchChannelName}
              emoteAutocompleteMode={appProps.emoteAutocompleteMode}
            />
          )}
        </div>
      }
      linkedYoutubeUrl={linkedYoutubeUrl}
      showYoutubeSection={isVodPlayback ? false : state.showYoutubeSection}
      linkedTikTokUsername={tiktokUsername ?? undefined}
      showTikTokSection={isVodPlayback ? false : showTikTokSection}
      linkedKickSlug={linkedKickSlug}
      showKickSection={isVodPlayback ? false : showKickSection}
      kickChannel={kickChannel}
      kickChannelLoading={kickChannelLoading}
      kickChannelError={kickChannelError}
      onRetryKickChannel={retryKickChannel}
      kickSession={kickSession}
      onKickLogin={onKickLogin}
      kickMessages={kickMessages}
      kickOptimisticMessages={kickOptimisticMessages}
      kickLoading={kickConnectionState.loading}
      kickError={kickConnectionState.error}
      onSetShowKickSection={setShowKickSection}
      onKickHistory={handleKickHistory}
      onKickMessage={handleKickMessage}
      onKickMessageDeleted={handleKickMessageDeleted}
      onKickUserBanned={handleKickUserBanned}
      onKickOptimisticMessage={handleKickOptimisticMessage}
      onKickOptimisticFailed={handleKickOptimisticFailed}
      onKickConnectionChange={onKickConnectionChange}
      isOnOwnChannel={isOnOwnChannel}
      chatSplitRatio={chatSplitRatio}
      isDraggingChatSplit={isDraggingChatSplit}
      onSetIsDraggingChatSplit={setIsDraggingChatSplit}
      youtubeVideoId={youtubeVideoId}
      ytNotice={ytNotice}
      useYoutubeEmbed={useYoutubeEmbed}
      ytMessages={ytMessages}
      ytOptimisticMessages={ytOptimisticMessages}
      ytLoading={ytLoading}
      ytError={ytError}
      onSetManualVideoId={setManualVideoId}
      onSetShowYoutubeSection={setShowYoutubeSection}
      ttOptimisticMessages={ttOptimisticMessages}
      ttLoading={ttConnectionState.loading}
      ttError={ttConnectionState.error}
      onSetShowTikTokSection={setShowTikTokSection}
      onTtMessages={handleTtMessages}
      onTtOptimisticMessage={handleTtOptimisticMessage}
      onTtOptimisticFailed={handleTtOptimisticFailed}
      onTtConnectionChange={onTtConnectionChange}
      fontSize={fontSize}
      chatFont={chatFont}
      splitChatEnabled={splitChatEnabled}
      showDeletedMessages={showDeletedMessages}
      onYtMessages={handleYtMessages}
      youtubeSession={youtubeSession}
      onOptimisticMessage={handleYtOptimisticMessage}
      onOptimisticFailed={handleYtOptimisticFailed}
      onShowError={(message) => onNotification(message, "error")}
      onYtConnectionChange={onYtConnectionChange}
      channelName={selectedTwitchChannelName}
      renderThirdPartyEmotesOnYoutube={renderThirdPartyEmotesOnYoutube}
      showEmoteAutocompleteOnYoutube={
        renderThirdPartyEmotesOnYoutube && showEmoteAutocompleteOnYoutube
      }
      emoteAutocompleteMode={appProps.emoteAutocompleteMode}
      markFirstMessages={markFirstMessagesActive}
      streamStartedAt={streamStartedAt}
    />
  );
}
