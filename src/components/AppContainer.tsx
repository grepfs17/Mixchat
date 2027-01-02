import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { SettingsProvider } from "../contexts/SettingsContext";
import { useStreamMonitor } from "../hooks/app/useStreamMonitor";
import { useAuthSessions } from "../hooks/app/useAuthSessions";
import { useTwitchChannels } from "../hooks/app/useTwitchChannels";
import { useChatSettings } from "../hooks/app/useChatSettings";
import { useAutoDriveBackup } from "../hooks/app/useAutoDriveBackup";
import { useYoutubeLink } from "../hooks/app/useYoutubeLink";
import { useYoutubeStreams } from "../hooks/app/useYoutubeStreams";
import { useTikTokLink } from "../hooks/app/useTikTokLink";
import { useEmbedState } from "../hooks/app/useEmbedState";
import { useUiState } from "../hooks/app/useUiState";
import { useMyChannelInfo } from "../hooks/app/useMyChannelInfo";
import { useAppModals } from "../hooks/app/useAppModals";
import { useInitialLoading } from "../hooks/app/useInitialLoading";
import { useTwitchScopeCheck } from "../hooks/app/useTwitchScopeCheck";
import { useChannelSelection } from "../hooks/app/useChannelSelection";
import {
  parseMixchatVodDeepLink,
  type MixchatVodDeepLink,
} from "../lib/notes/types";
import { IS_TWITCH_ONLY, type TwitchScopeRole } from "../lib/constants";
// storageMigration runs at import time, importing it triggers the migration.
import "../lib/storageMigration";
import { primeAudioContext } from "../hooks/chat/useTwitchChat";
import type { StreamTransitionInfo } from "./StreamGrid";
import LandingPage from "./LandingPage";
import AppSidebar from "./app/AppSidebar";
import HomeChannelView from "./app/HomeChannelView";
import ChatView from "./app/ChatView";
import AppModals from "./app/AppModals";
import LoadingScreen, { type LoadingStep } from "./app/LoadingScreen";

export interface TwitchChannel {
  id: string;
  name: string;
  displayName: string;
  title: string;
  profileImageUrl?: string;
  viewerCount?: number;
  gameName?: string;
  thumbnailUrl?: string;
  isLive?: boolean;
}

const NotesArchiveModal = lazy(() => import("./notes/NotesArchiveModal"));

function NotesArchiveOverlay({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <Suspense
      fallback={<div className="notes-modal-overlay" aria-busy="true" />}
    >
      <NotesArchiveModal onClose={onClose} />
    </Suspense>
  );
}

function buildLoadingSteps({
  hasTwitchSession,
  tokenReady,
  isRestoringSession,
  channelsReady,
}: {
  hasTwitchSession: boolean;
  tokenReady: boolean;
  isRestoringSession: boolean;
  channelsReady: boolean;
}): LoadingStep[] {
  const steps: LoadingStep[] = [
    {
      id: "session",
      label: "Restoring your session",
      detail: isRestoringSession
        ? "Reading saved preferences"
        : "Session restored",
      status: isRestoringSession ? "active" : "complete",
      weight: 20,
    },
  ];

  if (hasTwitchSession) {
    steps.push({
      id: "account",
      label: "Connecting to Twitch",
      detail: tokenReady ? "Account connected" : "Refreshing access token",
      status: tokenReady ? "complete" : "active",
      weight: 30,
    });
  }

  steps.push({
    id: "channels",
    label: "Loading followed channels",
    detail: channelsReady
      ? "Channels ready"
      : tokenReady
        ? "Fetching your channel list"
        : "Waiting for Twitch",
    status: channelsReady ? "complete" : tokenReady ? "active" : "pending",
    weight: 45,
  });

  steps.push({
    id: "ready",
    label: "Preparing your workspace",
    detail: channelsReady ? "All set" : "Waiting for channels",
    status: channelsReady ? "complete" : "pending",
    weight: 5,
  });

  return steps;
}

function resolveTwitchScopeRole(
  session: { userId?: string; username?: string } | undefined,
  selectedChannel: string,
  selectedChannelName: string,
  moderatedChannels: Array<{ id: string; name: string }>,
): TwitchScopeRole {
  if (!session) return "viewer";
  const login = session.username?.toLowerCase();
  const channelLogin = selectedChannelName.toLowerCase();
  const channel = selectedChannel.toLowerCase();
  const isOwnChannel =
    (!!session.userId &&
      !!selectedChannel &&
      session.userId === selectedChannel) ||
    (!!login && (channelLogin === login || channel === login));
  if (isOwnChannel) return "broadcaster";
  const isModerator = moderatedChannels.some(
    (channelItem) =>
      (!!selectedChannel && channelItem.id === selectedChannel) ||
      (!!channelLogin && channelItem.name.toLowerCase() === channelLogin),
  );
  return isModerator ? "moderator" : "viewer";
}

function workspaceGridColumns(leftColumnVisible: boolean | undefined): string {
  return leftColumnVisible ? "280px 1fr" : "0px 1fr";
}

function contentGridColumns(
  showStreamEmbed: boolean | undefined,
  selectedTwitchChannel: string | undefined,
  videoRatio: number,
): string {
  return showStreamEmbed && selectedTwitchChannel
    ? `${videoRatio}fr 8px ${100 - videoRatio}fr`
    : "1fr";
}

function appGridClassName(streamTransition: StreamTransitionInfo | null) {
  return `app-grid${streamTransition ? " app-grid--transitioning" : ""}`;
}

function isPlainNotesArchiveClick(event: MouseEvent): boolean {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }
  const target = event.target instanceof Element ? event.target : null;
  return Boolean(target?.closest("[data-notes-archive-link]"));
}

export default function AppContainer() {
  const {
    sessions,
    isLoggingIn,
    isLoading,
    isRestoringSession,
    setIsLoading,
    twitchLogin: handleTwitchLogin,
    twitchLogout,
    youtubeLogin: handleYoutubeLogin,
    youtubeDriveLogin: handleYoutubeDriveLogin,
    youtubeLogout: handleYoutubeLogout,
    clearTwitchSession,
    twitchDevice,
    cancelTwitchDevice,
  } = useAuthSessions();
  const [streamTransition, setStreamTransition] =
    useState<StreamTransitionInfo | null>(null);
  // Captured before channel restore rewrites the URL, so a notes link can open
  // its VOD once the selected channel is known. ChatView reports the consume,
  // which drops it so a later remount cannot reopen the same VOD.
  const [initialVod, setInitialVod] = useState<MixchatVodDeepLink | null>(() =>
    typeof window === "undefined"
      ? null
      : parseMixchatVodDeepLink(
          window.location.pathname,
          window.location.search,
        ),
  );
  const consumeInitialVod = useCallback(() => setInitialVod(null), []);
  const [showNotesArchive, setShowNotesArchive] = useState(false);
  const closeNotesArchive = useCallback(() => setShowNotesArchive(false), []);

  // The footer link and the stream-notes drawer both open the archive as a
  // modal. Links keep their /notes href as a no-JS and modified-click fallback.
  useEffect(() => {
    const openArchive = () => setShowNotesArchive(true);
    const handleLinkClick = (event: MouseEvent) => {
      if (!isPlainNotesArchiveClick(event)) return;
      event.preventDefault();
      setShowNotesArchive(true);
    };
    window.addEventListener("mixchat:show-notes-archive", openArchive);
    document.addEventListener("click", handleLinkClick);
    return () => {
      window.removeEventListener("mixchat:show-notes-archive", openArchive);
      document.removeEventListener("click", handleLinkClick);
    };
  }, []);
  const {
    twitchChannels,
    allTwitchChannels,
    moderatedChannels,
    sortedChannels,
    selectedTwitchChannel,
    selectedTwitchChannelName,
    selectedTwitchChannelDisplayName,
    channelsLoading,
    channelsError,
    channelsReady,
    favoriteChannels,
    setChannelData,
    toggleFavorite,
    clearSelection,
    reset: resetChannels,
  } = useTwitchChannels({
    session: sessions.twitch,
    isInitialAuthLoading: isLoading,
    onSessionInvalid: clearTwitchSession,
    onStreamTransition: setStreamTransition,
  });
  const chatSettings = useChatSettings();
  const { showStreamEmbed, hideChatTimestamps, autoFoldSidebar } = chatSettings;
  useAutoDriveBackup({
    enabled: !IS_TWITCH_ONLY && chatSettings.autoBackupDrive,
    hasYoutubeSession: !!sessions.youtube,
    hasDriveScope: !!sessions.youtube?.hasDriveScope,
  });
  const { linkedYoutubeUrl, linkedYoutubeChannelIds, notifyLinksChanged } =
    useYoutubeLink({
      selectedTwitchChannel,
      twitchSession: sessions.twitch,
      youtubeSession: sessions.youtube,
    });
  const youtubeStreams = useYoutubeStreams({
    linkedYoutubeUrl,
    channelKey: selectedTwitchChannel || selectedTwitchChannelName,
  });
  const {
    linkedTikTokUsername,
    linkedTikTokChannelIds,
    notifyTikTokLinksChanged,
  } = useTikTokLink({ selectedTwitchChannel });
  const {
    videoRatio,
    isDragging,
    setIsDragging,
    embedRef,
    playerType,
    setPlayerType,
    hlsQualities,
    setHlsQualities,
    selectedHlsQualityIdx,
    setSelectedHlsQualityIdx,
    showHlsQualityMenu,
    setShowHlsQualityMenu,
    viewerCount,
    channelIsLive,
  } = useEmbedState({
    selectedTwitchChannel,
    selectedTwitchChannelName,
    twitchAccessToken: sessions.twitch?.accessToken,
    linkedYoutubeUrl,
    defaultPlayerType: chatSettings.defaultPlayerType,
    defaultResolution: chatSettings.defaultResolution,
  });
  const {
    leftColumnVisible,
    setLeftColumnVisible,
    showWatchlistManager,
    setShowWatchlistManager,
    showYoutubeLinker,
    setShowYoutubeLinker,
    showTikTokLinker,
    setShowTikTokLinker,
  } = useUiState();
  const myChannelInfo = useMyChannelInfo(sessions.twitch);

  const {
    showOnboarding,
    showFavoriteChannels,
    setShowFavoriteChannels,
    handleOnboardingComplete,
  } = useAppModals(sessions.twitch);

  const twitchScopeRole = resolveTwitchScopeRole(
    sessions.twitch,
    selectedTwitchChannel,
    selectedTwitchChannelName,
    moderatedChannels,
  );
  const twitchScopeCheck = useTwitchScopeCheck(
    sessions.twitch,
    twitchScopeRole,
  );
  const missingTwitchScopesKey = twitchScopeCheck.missingScopes.join(" ");
  const [dismissedTwitchScopeKey, setDismissedTwitchScopeKey] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (!sessions.twitch || twitchScopeCheck.status === "ok") {
      setDismissedTwitchScopeKey(null);
    }
  }, [sessions.twitch, twitchScopeCheck.status]);

  const showTwitchScopesModal =
    Boolean(sessions.twitch) &&
    twitchScopeCheck.status === "missing" &&
    twitchScopeCheck.missingScopes.length > 0 &&
    dismissedTwitchScopeKey !== missingTwitchScopesKey;

  const handleReconnectTwitchScopes = useCallback(() => {
    setDismissedTwitchScopeKey(missingTwitchScopesKey);
    handleTwitchLogin();
  }, [handleTwitchLogin, missingTwitchScopesKey]);

  const dismissTwitchScopes = useCallback(() => {
    setDismissedTwitchScopeKey(missingTwitchScopesKey);
  }, [missingTwitchScopesKey]);

  const clientId = import.meta.env.PUBLIC_TWITCH_CLIENT_ID;
  const { newLiveStreamer, clearNewNotification } = useStreamMonitor({
    session: sessions.twitch,
    clientId,
    enabled: !!sessions.twitch,
    checkInterval: 60000, // Check every minute
  });

  // Mark app-level loading complete once the initial channel fetch settles.
  useInitialLoading(
    channelsReady,
    sessions.twitch,
    isRestoringSession,
    setIsLoading,
  );

  const loadingSteps = useMemo<LoadingStep[]>(
    () =>
      buildLoadingSteps({
        hasTwitchSession: !!sessions.twitch,
        tokenReady: !!sessions.twitch?.accessToken,
        isRestoringSession,
        channelsReady,
      }),
    [isRestoringSession, sessions.twitch, channelsReady],
  );

  // Channel selection plus the reload auto-fold guard.
  const { handleChannelSelect } = useChannelSelection({
    setChannelData,
    autoFoldSidebar,
    setLeftColumnVisible,
    selectedTwitchChannel,
  });

  // Auth login flows now live in useAuthSessions. The Twitch logout also has
  // to clear non-auth state (channel list, current selection, favorites).
  const handleTwitchLogout = useCallback(() => {
    twitchLogout();
    resetChannels();
    // A deep-linked VOD never survives an account switch.
    consumeInitialVod();
  }, [consumeInitialVod, twitchLogout, resetChannels]);

  // While sessions are being restored and channels are loading, show the
  // staged loading screen so the wait is informative.
  if (isLoading) {
    return <LoadingScreen steps={loadingSteps} />;
  }

  // Not logged in and not loading, show the landing page
  if (!isLoggingIn && !sessions.twitch) {
    return (
      <>
        <LandingPage
          onTwitchLogin={handleTwitchLogin}
          twitchOnly={IS_TWITCH_ONLY}
        />
        <NotesArchiveOverlay
          open={showNotesArchive}
          onClose={closeNotesArchive}
        />
      </>
    );
  }

  return (
    <SettingsProvider value={chatSettings}>
      <div
        className="main-layout"
        style={{
          display: "grid",
          gridTemplateColumns: workspaceGridColumns(leftColumnVisible),
          gap: "0",
          height: "100%",
          transition: "grid-template-columns 250ms ease",
        }}
        data-hide-timestamps={hideChatTimestamps}
        onClick={primeAudioContext}
        onKeyDown={primeAudioContext}
        role="presentation"
      >
        <AppSidebar
          leftColumnVisible={leftColumnVisible}
          setLeftColumnVisible={setLeftColumnVisible}
          sessions={sessions}
          sortedChannels={sortedChannels}
          allTwitchChannels={allTwitchChannels}
          moderatedChannels={moderatedChannels}
          channelsLoading={channelsLoading}
          channelsError={channelsError}
          selectedTwitchChannel={selectedTwitchChannel}
          favoriteChannels={favoriteChannels}
          linkedYoutubeChannelIds={linkedYoutubeChannelIds}
          linkedTikTokChannelIds={linkedTikTokChannelIds}
          onToggleFavorite={toggleFavorite}
          onChannelSelect={handleChannelSelect}
          onTwitchLogin={handleTwitchLogin}
          onTwitchLogout={handleTwitchLogout}
          onYoutubeLogin={handleYoutubeLogin}
          onYoutubeLogout={handleYoutubeLogout}
          onYoutubeDriveLogin={handleYoutubeDriveLogin}
          onManageWatchlist={() => setShowWatchlistManager(true)}
          onManageYoutubeLinks={() => setShowYoutubeLinker(true)}
          onManageTikTokLinks={() => setShowTikTokLinker(true)}
          onGoHome={() => {
            clearSelection();
            consumeInitialVod();
            setStreamTransition(null);
            window.history.pushState({}, "", "/");
          }}
        />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: contentGridColumns(
              showStreamEmbed,
              selectedTwitchChannel,
              videoRatio,
            ),
            gap: "0",
            overflow: "hidden",
          }}
          data-app-grid
          className={appGridClassName(streamTransition)}
        >
          {sessions.twitch && !selectedTwitchChannel ? (
            <HomeChannelView
              twitchSession={sessions.twitch}
              youtubeSession={sessions.youtube}
              myChannelInfo={myChannelInfo}
              leftColumnVisible={leftColumnVisible}
              setLeftColumnVisible={setLeftColumnVisible}
              setShowFavoriteChannels={setShowFavoriteChannels}
              onChannelSelect={handleChannelSelect}
              twitchChannels={twitchChannels}
              favoriteChannels={favoriteChannels}
              linkedYoutubeChannelIds={linkedYoutubeChannelIds}
              onToggleFavorite={toggleFavorite}
              channelsLoading={channelsLoading}
            />
          ) : (
            <ChatView
              twitchSession={sessions.twitch}
              youtubeSession={sessions.youtube}
              selectedTwitchChannel={selectedTwitchChannel}
              selectedTwitchChannelName={selectedTwitchChannelName}
              selectedTwitchChannelDisplayName={
                selectedTwitchChannelDisplayName
              }
              showStreamEmbed={showStreamEmbed}
              setShowStreamEmbed={chatSettings.setShowStreamEmbed}
              viewerCount={viewerCount}
              channelIsLive={channelIsLive}
              leftColumnVisible={leftColumnVisible}
              setLeftColumnVisible={setLeftColumnVisible}
              linkedYoutubeUrl={linkedYoutubeUrl}
              linkedTikTokUsername={linkedTikTokUsername}
              youtubeStreams={youtubeStreams}
              playerType={playerType}
              setPlayerType={setPlayerType}
              hlsQualities={hlsQualities}
              setHlsQualities={setHlsQualities}
              selectedHlsQualityIdx={selectedHlsQualityIdx}
              setSelectedHlsQualityIdx={setSelectedHlsQualityIdx}
              showHlsQualityMenu={showHlsQualityMenu}
              setShowHlsQualityMenu={setShowHlsQualityMenu}
              embedRef={embedRef}
              isDragging={isDragging}
              setIsDragging={setIsDragging}
              streamTransition={streamTransition}
              setStreamTransition={setStreamTransition}
              onTwitchLogin={handleTwitchLogin}
              onYoutubeLogin={handleYoutubeLogin}
              onChannelSelect={handleChannelSelect}
              chatSettings={chatSettings}
              initialVod={initialVod}
              onInitialVodConsumed={consumeInitialVod}
            />
          )}
        </div>
        <AppModals
          newLiveStreamer={newLiveStreamer}
          clearNewNotification={clearNewNotification}
          onChannelSelect={handleChannelSelect}
          showWatchlistManager={showWatchlistManager}
          setShowWatchlistManager={setShowWatchlistManager}
          allTwitchChannels={allTwitchChannels}
          showYoutubeLinker={showYoutubeLinker}
          setShowYoutubeLinker={setShowYoutubeLinker}
          showTikTokLinker={showTikTokLinker}
          setShowTikTokLinker={setShowTikTokLinker}
          notifyLinksChanged={notifyLinksChanged}
          notifyTikTokLinksChanged={notifyTikTokLinksChanged}
          showFavoriteChannels={showFavoriteChannels}
          setShowFavoriteChannels={setShowFavoriteChannels}
          favoriteChannels={favoriteChannels}
          onToggleFavorite={toggleFavorite}
          isDragging={isDragging}
          isLoggingIn={isLoggingIn}
          streamTransition={streamTransition}
          selectedTwitchChannel={selectedTwitchChannel}
          embedRef={embedRef}
          setStreamTransition={setStreamTransition}
          showOnboarding={showOnboarding}
          handleOnboardingComplete={handleOnboardingComplete}
          twitchDevice={twitchDevice}
          cancelTwitchDevice={cancelTwitchDevice}
          twitchSession={sessions.twitch}
          showTwitchScopesModal={showTwitchScopesModal}
          missingTwitchScopes={twitchScopeCheck.missingScopes}
          onReconnectTwitch={handleReconnectTwitchScopes}
          onDismissTwitchScopes={dismissTwitchScopes}
        />
        <NotesArchiveOverlay
          open={showNotesArchive}
          onClose={closeNotesArchive}
        />
      </div>
    </SettingsProvider>
  );
}
