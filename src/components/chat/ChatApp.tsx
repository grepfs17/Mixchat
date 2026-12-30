import MobileTouchHintModal from "./shared/MobileTouchHintModal";
import YouTubeBanDialog from "./shared/YouTubeBanDialog";
import type { UnifiedInputHandle } from "./shared/UnifiedInput";
import type { MessageInputHandle } from "./shared/MessageInput";
import { usePinnedChatHighlight } from "../../hooks/chat/usePinnedChatHighlight";
import ChatAppChrome from "./ChatAppChrome";
import ChatAppContent, {
  shouldMountTikTokChat,
  shouldMountKickChat,
  type YtConnectionState,
} from "./ChatAppContent";
import ThemeMascots from "./ThemeMascots";
import {
  useChatAppState,
  type ChatAppStateProps,
} from "../../hooks/chat/useChatAppState";
import { ModerationContext } from "../../contexts/ModerationContext";
import type { ModModeTarget } from "../../contexts/ModerationContext";
import type { ChatTheme, Platform, TwitchMessage } from "../../lib/types";
import type { YTMessage } from "./unified/types";
import type { GiveawayEntry } from "../../lib/streamerTools/giveaway";
import { useGiveaway } from "../../hooks/chat/useGiveaway";
import {
  usePollCreator,
  type PollCreatorPhase,
} from "../../hooks/chat/usePollCreator";
import {
  usePredictionCreator,
  type PredictionCreatorPhase,
} from "../../hooks/chat/usePredictionCreator";
import { useSongQueue } from "../../hooks/chat/useSongQueue";
import { useMusicPlayer } from "../../hooks/chat/useMusicPlayer";
import { parsePollCommand } from "../../lib/streamerTools/poll";
import { parsePredictionCommand } from "../../lib/streamerTools/prediction";
import { useStreamToolsSettings } from "../../hooks/chat/useStreamToolsSettings";
import type { SongQueueItem } from "../../lib/songQueue/types";
import { sendHelixMessage } from "../../lib/twitch";
import { sendYouTubeChatMessage } from "../../lib/youtubeChat";
import { IS_DESKTOP } from "../../lib/constants";
import type { ToolId } from "./shared/StreamerToolsModal";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";

interface PollChatCommandDeps {
  isOnOwnChannel: boolean;
  showStreamTools: boolean;
  phase: PollCreatorPhase;
  openPollPanel: () => void;
  endPoll: () => Promise<void>;
  notify: (message: string, type: "success" | "error" | "info") => void;
}

/** Handle local poll commands. Returns true when the message was consumed. */
async function handlePollChatCommand(
  message: string,
  deps: PollChatCommandDeps,
): Promise<boolean> {
  const command = parsePollCommand(message);
  if (!command) return false;
  if (!deps.isOnOwnChannel && !deps.showStreamTools) {
    deps.notify(
      "Only the broadcaster or an approved moderator can manage Twitch polls.",
      "error",
    );
    return true;
  }
  if (command === "createpoll") {
    if (!deps.showStreamTools) {
      deps.notify("Turn on Stream tools to create polls.", "info");
      return true;
    }
    deps.openPollPanel();
    return true;
  }
  if (deps.phase !== "active") {
    deps.notify("No active poll.", "info");
    return true;
  }
  await deps.endPoll();
  return true;
}

interface PredictionChatCommandDeps {
  isOnOwnChannel: boolean;
  showStreamTools: boolean;
  phase: PredictionCreatorPhase;
  openPredictionPanel: () => void;
  lock: () => Promise<void>;
  cancel: () => Promise<void>;
  notify: (message: string, type: "success" | "error" | "info") => void;
}

/** Handle local prediction commands. Returns true when consumed. */
async function handlePredictionChatCommand(
  message: string,
  deps: PredictionChatCommandDeps,
): Promise<boolean> {
  const command = parsePredictionCommand(message);
  if (!command) return false;
  if (!deps.isOnOwnChannel) {
    deps.notify("Only the broadcaster can manage Twitch predictions.", "error");
    return true;
  }
  if (command === "createprediction") {
    if (!deps.showStreamTools) {
      deps.notify("Turn on Stream tools to create predictions.", "info");
      return true;
    }
    deps.openPredictionPanel();
    return true;
  }
  if (command === "lockprediction") {
    if (deps.phase !== "active") {
      deps.notify("There is no active prediction to lock.", "info");
      return true;
    }
    await deps.lock();
    return true;
  }
  if (deps.phase !== "active" && deps.phase !== "locked") {
    deps.notify("There is no active prediction to cancel.", "info");
    return true;
  }
  await deps.cancel();
  return true;
}

interface StreamToolsVisibilityInput {
  isOnOwnChannel: boolean;
  streamerToolsEnabled: boolean;
  isModerator: boolean;
  userId: string | undefined;
  settings: {
    enabled: boolean;
    allowMods: boolean;
    modAccess: "all" | "selected";
    allowedMods: Array<{ id: string }>;
  };
}

/** Pure decision for whether Stream tools UI is available to this viewer. */
function computeShowStreamTools({
  isOnOwnChannel,
  streamerToolsEnabled,
  isModerator,
  userId,
  settings,
}: StreamToolsVisibilityInput): boolean {
  if (IS_DESKTOP) return streamerToolsEnabled && isOnOwnChannel;
  if (isOnOwnChannel) return streamerToolsEnabled;
  if (!isModerator) return false;
  if (!settings.enabled || !settings.allowMods) return false;
  if (settings.modAccess !== "selected") return true;
  return settings.allowedMods.some((mod) => mod.id === userId);
}

/**
 * Feed the giveaway's own buffer one message at a time. The chat window is
 * capped and rotates, so entries can't be derived from it. Track ids to avoid
 * replaying messages across re-renders. Reset the ledger when the giveaway
 * leaves the running phase so the next run starts fresh.
 */
function useGiveawayIngestion(
  giveaway: ReturnType<typeof useGiveaway>,
  messages: TwitchMessage[],
  ytMessages: YTMessage[],
) {
  const ingestedIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (giveaway.phase !== "running") return;
    for (const m of messages) {
      if (!m?.id || ingestedIdsRef.current.has(m.id)) continue;
      ingestedIdsRef.current.add(m.id);
      giveaway.ingestMessage({ platform: "twitch", msg: m });
    }
  }, [messages, giveaway]);
  useEffect(() => {
    if (giveaway.phase !== "running") return;
    for (const m of ytMessages) {
      if (!m?.id || ingestedIdsRef.current.has(m.id)) continue;
      ingestedIdsRef.current.add(m.id);
      giveaway.ingestMessage({ platform: "youtube", msg: m });
    }
  }, [ytMessages, giveaway]);
  useEffect(() => {
    if (giveaway.phase !== "running") {
      ingestedIdsRef.current = new Set();
    }
  }, [giveaway.phase]);
}

function shouldShowPinnedBanner(
  highlight: { messageId: string; pinnedAt: Date } | null | undefined,
  dismissedMessageId: string | null | undefined,
  dismissedPinnedAt: string | null | undefined,
): boolean {
  if (!highlight) return false;
  return (
    dismissedMessageId !== highlight.messageId ||
    dismissedPinnedAt !== highlight.pinnedAt.toISOString()
  );
}

function shouldShowMusicBar(
  playlist: { items: unknown[] } | null | undefined,
  miniBarHidden: boolean,
): boolean {
  if (!playlist || playlist.items.length === 0) return false;
  return !miniBarHidden;
}

interface SongAndMusicToolsInput {
  selectedTwitchChannel: string | undefined;
  selectedTwitchChannelName: string | undefined;
  twitchSession: { userId?: string } | undefined;
  youtubeSession: { userId?: string } | undefined;
  youtubeVideoId: string | null;
  showStreamTools: boolean;
  streamToolsChannelKey: string | null;
  isOnOwnChannel: boolean;
  messages: TwitchMessage[];
  ytMessages: YTMessage[];
  handleSendMessage: (
    message: string,
    platforms: Platform[],
    replyToId?: string,
  ) => Promise<void>;
  showNotification: (
    message: string,
    type: "success" | "error" | "info",
  ) => void;
}

/**
 * Song queue + music player wiring: channel key, send/announce callbacks,
 * chat ingestion while the queue is open, and the mini-bar visibility flag.
 */
function useSongAndMusicTools({
  selectedTwitchChannel,
  selectedTwitchChannelName,
  twitchSession,
  youtubeSession,
  youtubeVideoId,
  showStreamTools,
  streamToolsChannelKey,
  isOnOwnChannel,
  messages,
  ytMessages,
  handleSendMessage,
  showNotification,
}: SongAndMusicToolsInput) {
  // Song Queue dedupes by message id internally, so ingesting every render
  // is safe.
  const onSongError = useCallback(
    (msg: string) => showNotification(msg, "error"),
    [showNotification],
  );

  // Use `sendHelixMessage` directly (not `handleSendMessage`) for automated
  // replies: the wrapper relies on `replyingTo` state and triggers reply
  // reset, scroll-into-view, and loading side effects we don't want.
  const onSongSendChat = useCallback(
    async (
      platform: "twitch" | "youtube",
      message: string,
      replyToMessageId: string,
    ) => {
      try {
        if (platform === "twitch") {
          if (!selectedTwitchChannel || !twitchSession?.userId) {
            console.warn(
              "[song-queue] cannot notify: twitch channel or session missing",
              { selectedTwitchChannel, hasSession: !!twitchSession },
            );
            return;
          }
          const serverMessageId = await sendHelixMessage(
            selectedTwitchChannel,
            twitchSession.userId,
            message,
            replyToMessageId || undefined,
          );
          if (!serverMessageId) {
            console.warn("[song-queue] Twitch send returned no message id");
          }
        } else if (platform === "youtube") {
          if (!youtubeVideoId) {
            console.warn(
              "[song-queue] cannot notify: youtube video id missing",
            );
            return;
          }
          try {
            await sendYouTubeChatMessage(youtubeVideoId, message);
          } catch (err) {
            showNotification(
              err instanceof Error
                ? err.message
                : "Failed to send song-queue message to YouTube",
              "error",
            );
          }
        }
      } catch (err) {
        // Best-effort. The rejection is still visible in the streamer UI.
        console.warn("[song-queue] chat-send failed", err);
        showNotification(
          err instanceof Error
            ? `Song queue reply failed: ${err.message}`
            : "Song queue reply failed",
          "error",
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      selectedTwitchChannel,
      twitchSession?.userId,
      youtubeVideoId,
      showNotification,
    ],
  );

  // Announce a new song to every platform the streamer is live on (fans out
  // to both when restreaming).
  const onSongAnnounce = useCallback(
    async (item: SongQueueItem) => {
      const videoUrl = `https://youtu.be/${item.videoId}`;
      const channelTitle = item.channelTitle ? ` by ${item.channelTitle}` : "";
      const submitter = item.submitter?.author
        ? ` (added by @${item.submitter.author})`
        : "";
      const message = `🎵 Now playing: ${item.title}${channelTitle}${submitter} - ${videoUrl}`;
      const platforms: Platform[] = [];
      if (selectedTwitchChannel && twitchSession) platforms.push("twitch");
      if (youtubeVideoId && youtubeSession) platforms.push("youtube");
      if (platforms.length === 0) return;
      try {
        await handleSendMessage(message, platforms);
      } catch (err) {
        console.warn("[song-queue] announce send failed", err);
        showNotification(
          err instanceof Error
            ? `Now-playing announce failed: ${err.message}`
            : "Now-playing announce failed",
          "error",
        );
      }
    },
    [
      selectedTwitchChannel,
      twitchSession,
      youtubeVideoId,
      youtubeSession,
      handleSendMessage,
      showNotification,
    ],
  );

  const songChannelKey = useMemo(() => {
    if (selectedTwitchChannelName) {
      return `twitch:${selectedTwitchChannelName.toLowerCase()}`;
    }
    if (youtubeSession?.userId) return `youtube:${youtubeSession.userId}`;
    return null;
  }, [selectedTwitchChannelName, youtubeSession?.userId]);

  const songQueue = useSongQueue({
    channelKey: songChannelKey ?? "twitch:unknown",
    owner: {
      twitchBroadcasterId: selectedTwitchChannel,
      youtubeChannelId: youtubeSession?.userId,
    },
    enabled: !IS_DESKTOP && showStreamTools && Boolean(songChannelKey),
    onError: onSongError,
    onSendChat: onSongSendChat,
    onAnnounceNowPlaying: onSongAnnounce,
  });
  const { ingestMessage: ingestSong, phase: songPhase } = songQueue;

  // Client-side (IndexedDB) hook always runs. Shared state (server polling and
  // pushes) is only used when Stream tools are available to this viewer, so a
  // regular viewer never requests the owner/moderator-only music route.
  const musicPlayer = useMusicPlayer({
    channelKey: IS_DESKTOP || !showStreamTools ? null : streamToolsChannelKey,
    isHost: isOnOwnChannel,
  });
  const showMusicBar = shouldShowMusicBar(
    musicPlayer.activePlaylist,
    musicPlayer.miniBarHidden,
  );

  useEffect(() => {
    if (songPhase !== "open") return;
    for (const m of messages) {
      if (!m?.id) continue;
      ingestSong({ platform: "twitch", msg: m });
    }
    for (const m of ytMessages) {
      if (!m?.id) continue;
      ingestSong({ platform: "youtube", msg: m });
    }
  }, [messages, ytMessages, ingestSong, songPhase]);

  return { songQueue, musicPlayer, showMusicBar, songChannelKey };
}

export default function ChatApp(props: ChatAppStateProps) {
  const currentModModeTarget: ModModeTarget =
    props.modModeTargets?.[props.selectedTwitchChannel ?? ""] ?? "off";

  const chatState = useChatAppState({
    ...props,
    modModeTarget: currentModModeTarget,
  });
  const {
    messages,
    isLoading,
    isVodPlayback,
    pendingRaid,
    setPendingRaid,
    isRaidInitiator,
    setIsRaidInitiator,
    isRefreshingEmotes,
    selectedPlatforms,
    replyingTo,
    streamIsLive,
    streamUptime,
    streamStartedAt,
    streamTitle,
    streamGameId,
    streamGameName,
    notification,
    chatDisplayRef,
    unifiedChatRef,
    ytLoading,
    ytError,
    showYoutubeSection,
    showTikTokSection,
    showKickSection,
    chatSplitRatio,
    isDraggingChatSplit,
    ytMessages,
    ytOptimisticMessages,
    youtubeVideoId,
    isModerator,
    isLeadModerator,
    modModeActive,
    isYouTubeModerator,
    youtubeModModeActive,
    isKickModerator,
    isKickBroadcaster,
    kickModModeActive,
    isFollowingChannelState,
    hypeTrain,
    setHypeTrain,
    poll,
    setPoll,
    prediction,
    setPrediction,
    celebration,
    setCelebration,
    setReplyingTo,
    setShowYoutubeSection,
    setIsDraggingChatSplit,
    setManualVideoId,
    setNotification,
    handleSendMessage,
    handleRefreshEmotes,
    handleDelete,
    handleBan,
    handleTimeout,
    handleUntimeout,
    handleWarn,
    handleShoutout,
    handlePinMessage,
    handleCancelRaid,
    handleUpdateTitle,
    handleUpdateCategory,
    handleSearchCategories,
    handleYtMessages,
    handleYtOptimisticMessage,
    handleYtOptimisticFailed,
    handleKickDelete,
    handleKickBan,
    handleKickTimeout,
    handleKickUntimeout,
    handleYtDelete,
    handleYtBan,
    handleYtTimeout,
    getYtMessageText,
    markYtMessageDeleted,
    slowModeWaitTime,
    followerModeMinutes,
    ignoredUsers,
    subscriptionStatuses,
    redemptionPubSubStatus,
  } = chatState;

  const [ytConnectionState, setYtConnectionState] = useState<YtConnectionState>(
    { connected: false, loading: true, error: null, reconnecting: false },
  );
  const handleYtConnectionChange = useCallback((state: YtConnectionState) => {
    setYtConnectionState(state);
  }, []);
  const [ttConnectionState, setTtConnectionState] = useState<YtConnectionState>(
    { connected: false, loading: true, error: null, reconnecting: false },
  );
  const handleTtConnectionChange = useCallback((state: YtConnectionState) => {
    setTtConnectionState(state);
  }, []);

  const messageInputRef = useRef<MessageInputHandle>(null);
  const unifiedInputRef = useRef<UnifiedInputHandle>(null);
  const handleMentionUser = useCallback((username: string) => {
    messageInputRef.current?.insertMention(username);
    unifiedInputRef.current?.insertMention(username);
  }, []);

  const {
    selectedTwitchChannel,
    selectedTwitchChannelName,
    twitchSession,
    linkedYoutubeUrl,
    linkedTikTokUsername,
    youtubeSession,
    compactActions = false,
    keepModActionsVisible = false,
    modActionsFirst = false,
    doubleClickConfirmModActions = false,
    chatTheme = "default" as ChatTheme,
    streamerToolsEnabled = false,
    isOnOwnChannel = false,
  } = props;

  // Reset YouTube connection when URL/video changes, intentional
  // eslint-disable-next-line no-adjust-state-on-prop-change
  useEffect(() => {
    if (!linkedYoutubeUrl || !youtubeVideoId) {
      setYtConnectionState({
        connected: false,
        loading: false,
        error: null,
        reconnecting: false,
      });
    }
  }, [linkedYoutubeUrl, youtubeVideoId]);

  const tiktokChatMounted = shouldMountTikTokChat(
    isVodPlayback,
    linkedTikTokUsername,
    props.unifyChatEnabled,
    showTikTokSection,
  );
  useEffect(() => {
    if (!tiktokChatMounted) {
      setTtConnectionState({
        connected: false,
        loading: false,
        error: null,
        reconnecting: false,
      });
    }
  }, [tiktokChatMounted]);

  const [kickConnectionState, setKickConnectionState] =
    useState<YtConnectionState>({
      connected: false,
      loading: true,
      error: null,
      reconnecting: false,
    });
  const handleKickConnectionChange = useCallback((state: YtConnectionState) => {
    setKickConnectionState(state);
  }, []);
  const kickChatMounted = shouldMountKickChat(
    isVodPlayback,
    props.linkedKickSlug,
    props.unifyChatEnabled,
    showKickSection,
  );
  useEffect(() => {
    if (!kickChatMounted) {
      setKickConnectionState({
        connected: false,
        loading: false,
        error: null,
        reconnecting: false,
      });
    }
  }, [kickChatMounted]);

  const showNotification = useCallback(
    (message: string, type: "success" | "error" | "info") => {
      setNotification({ message, type });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const streamToolsChannelKey = selectedTwitchChannelName
    ? `twitch:${selectedTwitchChannelName.toLowerCase()}`
    : null;
  const streamToolsSettings = useStreamToolsSettings(streamToolsChannelKey);
  const showStreamTools =
    !isVodPlayback &&
    computeShowStreamTools({
      isOnOwnChannel,
      streamerToolsEnabled,
      isModerator: !!chatState.isModerator,
      userId: twitchSession?.userId,
      settings: streamToolsSettings.settings,
    });
  const streamToolsRole: "owner" | "moderator" = isOnOwnChannel
    ? "owner"
    : "moderator";
  const broadcasterType = twitchSession?.broadcasterType;
  const affiliateEligible =
    broadcasterType === "affiliate" || broadcasterType === "partner";

  const pollCreator = usePollCreator({
    broadcasterId: selectedTwitchChannel || "",
    canManage: isOnOwnChannel,
    affiliateEligible,
    livePoll: poll,
    setPoll,
    onNotify: showNotification,
    relayChannelKey: showStreamTools ? streamToolsChannelKey : null,
    relayRole: streamToolsRole,
  });

  const predictionCreator = usePredictionCreator({
    broadcasterId: selectedTwitchChannel || "",
    canManage: isOnOwnChannel,
    livePrediction: prediction,
    setPrediction,
    onNotify: showNotification,
  });

  const handleSetModMode = useCallback(
    (target: ModModeTarget) => {
      if (props.setModModeTargetForChannel && selectedTwitchChannel) {
        props.setModModeTargetForChannel(selectedTwitchChannel, target);
      }
    },
    [props.setModModeTargetForChannel, selectedTwitchChannel],
  );

  const [ytBanDialog, setYtBanDialog] = useState<{
    channelId: string;
    username: string;
  } | null>(null);
  const openYtBanDialog = useCallback(
    (channelId: string, displayName?: string) => {
      setYtBanDialog({ channelId, username: displayName || channelId });
    },
    [],
  );
  const confirmYtBan = useCallback(
    (channelId: string, username: string) => {
      setYtBanDialog(null);
      void handleYtBan(channelId, username);
    },
    [handleYtBan],
  );
  const closeYtBanDialog = useCallback(() => setYtBanDialog(null), []);

  const [streamerToolsOpen, setStreamerToolsOpen] = useState(false);
  const [streamerToolsInitialTool, setStreamerToolsInitialTool] = useState<
    | "giveaway"
    | "poll"
    | "prediction"
    | "song-queue"
    | "music-player"
    | "ads"
    | null
  >(null);
  // The minimized Ads Manager pill is shown after minimizing with the Ads
  // tool active, and cleared when the modal closes without minimizing.
  const [adsIndicatorVisible, setAdsIndicatorVisible] = useState(false);

  // Keep the server-side master switch in sync with the streamer's local
  // preference so moderators see the same enabled/disabled state.
  const syncStreamToolsEnabled = streamToolsSettings.update;
  useEffect(() => {
    if (!isOnOwnChannel || !streamToolsSettings.loaded) return;
    if (streamToolsSettings.settings.enabled === streamerToolsEnabled) return;
    void syncStreamToolsEnabled({ enabled: streamerToolsEnabled }).catch(
      () => {},
    );
  }, [
    isOnOwnChannel,
    streamToolsSettings.loaded,
    streamToolsSettings.settings.enabled,
    streamerToolsEnabled,
    syncStreamToolsEnabled,
  ]);

  useEffect(() => {
    if (!showStreamTools && streamerToolsOpen) setStreamerToolsOpen(false);
  }, [showStreamTools, streamerToolsOpen]);

  const openStreamerTools = useCallback(
    (
      initialTool:
        | "giveaway"
        | "poll"
        | "prediction"
        | "song-queue"
        | "music-player"
        | "ads"
        | null = null,
    ) => {
      setStreamerToolsInitialTool(initialTool);
      setStreamerToolsOpen(true);
    },
    [],
  );
  const closeStreamerTools = useCallback(() => {
    setStreamerToolsOpen(false);
    setStreamerToolsInitialTool(null);
    setAdsIndicatorVisible(false);
  }, []);
  const minimizeStreamerTools = useCallback((activeTool: ToolId | null) => {
    setStreamerToolsOpen(false);
    setStreamerToolsInitialTool(null);
    setAdsIndicatorVisible(activeTool === "ads");
  }, []);

  const handleSendFromInput = useCallback(
    async (message: string, platforms: Platform[], replyToId?: string) => {
      const handled = await handlePollChatCommand(message, {
        isOnOwnChannel,
        showStreamTools,
        phase: pollCreator.phase,
        openPollPanel: () => openStreamerTools("poll"),
        endPoll: pollCreator.end,
        notify: showNotification,
      });
      if (handled) return;
      const predictionHandled = await handlePredictionChatCommand(message, {
        isOnOwnChannel,
        showStreamTools,
        phase: predictionCreator.phase,
        openPredictionPanel: () => openStreamerTools("prediction"),
        lock: predictionCreator.lock,
        cancel: predictionCreator.cancel,
        notify: showNotification,
      });
      if (predictionHandled) return;
      await handleSendMessage(message, platforms, replyToId);
    },
    [
      handleSendMessage,
      isOnOwnChannel,
      openStreamerTools,
      pollCreator.end,
      pollCreator.phase,
      predictionCreator.cancel,
      predictionCreator.lock,
      predictionCreator.phase,
      showNotification,
      showStreamTools,
    ],
  );

  const contentState = useMemo(
    () => ({ ...chatState, handleSendMessage: handleSendFromInput }),
    [chatState, handleSendFromInput],
  );

  const handleAnnounceWinner = useCallback(
    async (winner: GiveawayEntry, message: string) => {
      const platforms: Platform[] = [];
      if (winner.platform === "twitch") platforms.push("twitch");
      if (winner.platform === "youtube") platforms.push("youtube");
      if (platforms.length === 0) return;
      try {
        if (platforms.includes("twitch")) {
          await handleSendMessage(message, ["twitch"]);
        }
        if (platforms.includes("youtube") && youtubeVideoId) {
          try {
            await sendYouTubeChatMessage(youtubeVideoId, message);
          } catch (err) {
            showNotification(
              err instanceof Error
                ? err.message
                : "Failed to send winner to YouTube",
              "error",
            );
          }
        }
      } catch (err) {
        showNotification(
          err instanceof Error ? err.message : "Failed to announce winner",
          "error",
        );
      }
    },
    [handleSendMessage, youtubeVideoId, showNotification],
  );

  // Poll the Twitch GQL pinnedChatHighlight for the currently-viewed Twitch
  // channel. Pinned chat is a property of the selected Twitch stream, not
  // the chat layout, so we always poll when a Twitch channel is selected.
  const pinned = usePinnedChatHighlight(
    isVodPlayback ? null : (selectedTwitchChannelName ?? null),
  );
  const showPinnedBanner = shouldShowPinnedBanner(
    pinned.highlight,
    pinned.dismissedMessageId,
    pinned.dismissedPinnedAt,
  );

  const giveaway = useGiveaway({
    owner: {
      twitchBroadcasterId: selectedTwitchChannel,
      youtubeChannelId: youtubeSession?.userId,
    },
    enabled: showStreamTools,
    channelKey: IS_DESKTOP ? null : streamToolsChannelKey,
  });

  useGiveawayIngestion(giveaway, messages, ytMessages);

  const { songQueue, musicPlayer, showMusicBar, songChannelKey } =
    useSongAndMusicTools({
      selectedTwitchChannel,
      selectedTwitchChannelName,
      twitchSession,
      youtubeSession,
      youtubeVideoId,
      showStreamTools,
      streamToolsChannelKey,
      isOnOwnChannel,
      messages,
      ytMessages,
      handleSendMessage,
      showNotification,
    });

  const moderationValue = useMemo(
    () => ({
      isModerator: isModerator && !isVodPlayback,
      isLeadModerator: isLeadModerator && !isVodPlayback,
      isBroadcaster: isOnOwnChannel && !isVodPlayback,
      modModeActive: modModeActive && !isVodPlayback,
      compactActions,
      keepModActionsVisible,
      modActionsFirst,
      doubleClickConfirmModActions,
      isYouTubeModerator,
      youtubeModModeActive,
      youtubeVideoId,
      youtubeOwnChannelId: youtubeSession?.userId ?? null,
      isKickModerator,
      isKickBroadcaster,
      kickModModeActive,
      onDeleteKickMessage: handleKickDelete,
      onBanKickUser: handleKickBan,
      onTimeoutKickUser: handleKickTimeout,
      onUntimeoutKickUser: handleKickUntimeout,
      onDeleteMessage: handleDelete,
      onBanUser: handleBan,
      onTimeoutUser: handleTimeout,
      onUntimeoutUser: handleUntimeout,
      onWarnUser: handleWarn,
      onShoutoutUser: handleShoutout,
      onPinMessage: handlePinMessage,
      onDeleteYouTubeMessage: handleYtDelete,
      onBanYouTubeUser: openYtBanDialog,
      onTimeoutYouTubeUser: handleYtTimeout,
      onSetModMode: handleSetModMode,
    }),
    [
      isModerator,
      isLeadModerator,
      isVodPlayback,
      isOnOwnChannel,
      modModeActive,
      compactActions,
      keepModActionsVisible,
      modActionsFirst,
      doubleClickConfirmModActions,
      isYouTubeModerator,
      youtubeModModeActive,
      youtubeVideoId,
      youtubeSession?.userId,
      isKickModerator,
      isKickBroadcaster,
      kickModModeActive,
      handleKickDelete,
      handleKickBan,
      handleKickTimeout,
      handleKickUntimeout,
      handleDelete,
      handleBan,
      handleTimeout,
      handleUntimeout,
      handleWarn,
      handleShoutout,
      handlePinMessage,
      handleYtDelete,
      openYtBanDialog,
      handleYtTimeout,
      handleSetModMode,
    ],
  );

  return (
    <ModerationContext.Provider value={moderationValue}>
      <div
        data-chat-app-container
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          position: "relative",
        }}
      >
        <ChatAppChrome
          state={chatState}
          appProps={props}
          giveaway={giveaway}
          poll={pollCreator}
          prediction={predictionCreator}
          songQueue={songQueue}
          musicPlayer={musicPlayer}
          showStreamTools={showStreamTools}
          streamToolsRole={streamToolsRole}
          affiliateEligible={affiliateEligible}
          streamToolsSettings={streamToolsSettings.settings}
          onUpdateStreamToolsSettings={streamToolsSettings.update}
          showMusicBar={showMusicBar}
          streamerToolsOpen={streamerToolsOpen}
          streamerToolsInitialTool={streamerToolsInitialTool}
          pinned={pinned}
          showPinnedBanner={showPinnedBanner}
          onOpenStreamerTools={openStreamerTools}
          onCloseStreamerTools={closeStreamerTools}
          onMinimizeStreamerTools={minimizeStreamerTools}
          adsIndicatorVisible={adsIndicatorVisible}
          onAnnounceWinner={handleAnnounceWinner}
          youtubeConnected={!!youtubeSession}
          publicOrigin={
            typeof window !== "undefined" ? window.location.origin : ""
          }
          channelKey={songChannelKey}
        />

        <ChatAppContent
          state={contentState}
          appProps={props}
          ytConnectionState={ytConnectionState}
          onYtConnectionChange={handleYtConnectionChange}
          ttConnectionState={ttConnectionState}
          onTtConnectionChange={handleTtConnectionChange}
          kickConnectionState={kickConnectionState}
          onKickConnectionChange={handleKickConnectionChange}
          messageInputRef={messageInputRef}
          unifiedInputRef={unifiedInputRef}
          onMentionUser={handleMentionUser}
          onOpenModTools={openStreamerTools}
          onNotification={showNotification}
          showModTools={showStreamTools}
        />

        <MobileTouchHintModal twitchConnected={props.twitchConnected} />
        {ytBanDialog && (
          <YouTubeBanDialog
            channelId={ytBanDialog.channelId}
            username={ytBanDialog.username}
            videoId={youtubeVideoId}
            onConfirm={confirmYtBan}
            onClose={closeYtBanDialog}
          />
        )}
        <ThemeMascots chatTheme={chatTheme} />
      </div>
    </ModerationContext.Provider>
  );
}
