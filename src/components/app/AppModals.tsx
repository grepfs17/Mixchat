import type { Dispatch, RefObject, SetStateAction } from "react";
import LiveNotification from "../LiveNotification";
import WatchlistManager from "../WatchlistManager";
import YouTubeLinker from "../YouTubeLinker";
import TikTokLinker from "../TikTokLinker";
import KickLinker from "../KickLinker";
import FavoriteChannelsModal from "../FavoriteChannelsModal";
import StreamTransitionOverlay from "../StreamTransitionOverlay";
import OnboardingWizard from "../OnboardingWizard";
import TwitchDeviceLoginModal from "../TwitchDeviceLoginModal";
import FirefoxTrackingProtectionModal from "../FirefoxTrackingProtectionModal";
import { markStreamerNotified } from "../../lib/streamMonitor";
import type { LiveStreamer } from "../../lib/streamMonitor";
import type { TwitchChannel } from "../AppContainer";
import type { PlatformSession } from "../../lib/types";
import type { StreamTransitionInfo } from "../StreamGrid";
import type { TwitchDeviceState } from "../../hooks/app/useAuthSessions";

interface AppModalsProps {
  newLiveStreamer: LiveStreamer | null;
  clearNewNotification: () => void;
  onChannelSelect: (channelId: string) => void;
  showWatchlistManager: boolean;
  setShowWatchlistManager: Dispatch<SetStateAction<boolean>>;
  allTwitchChannels: TwitchChannel[];
  showYoutubeLinker: boolean;
  setShowYoutubeLinker: Dispatch<SetStateAction<boolean>>;
  showTikTokLinker: boolean;
  setShowTikTokLinker: Dispatch<SetStateAction<boolean>>;
  showKickLinker: boolean;
  setShowKickLinker: Dispatch<SetStateAction<boolean>>;
  notifyLinksChanged: () => void;
  notifyTikTokLinksChanged: () => void;
  notifyKickLinksChanged: () => void;
  showFavoriteChannels: boolean;
  setShowFavoriteChannels: Dispatch<SetStateAction<boolean>>;
  favoriteChannels: string[];
  onToggleFavorite: (channelId: string) => void;
  isDragging: boolean;
  isLoggingIn: boolean;
  streamTransition: StreamTransitionInfo | null;
  selectedTwitchChannel: string;
  embedRef: RefObject<HTMLDivElement | null>;
  setStreamTransition: Dispatch<SetStateAction<StreamTransitionInfo | null>>;
  showOnboarding: boolean;
  handleOnboardingComplete: () => void;
  twitchDevice: TwitchDeviceState | null;
  cancelTwitchDevice: () => void;
  twitchSession?: PlatformSession;
}

function LiveNotificationOverlay({
  streamer,
  onChannelSelect,
  clearNewNotification,
}: {
  streamer: LiveStreamer | null;
  onChannelSelect: (channelId: string) => void;
  clearNewNotification: () => void;
}) {
  if (!streamer) return null;
  return (
    <LiveNotification
      streamer={streamer}
      onViewNow={() => {
        markStreamerNotified(streamer.id);
        onChannelSelect(streamer.id);
        clearNewNotification();
      }}
      onClose={() => {
        markStreamerNotified(streamer.id);
        clearNewNotification();
      }}
    />
  );
}

function WatchlistOverlay({
  show,
  availableChannels,
  onClose,
}: {
  show: boolean;
  availableChannels: TwitchChannel[];
  onClose: () => void;
}) {
  if (!show) return null;
  return (
    <WatchlistManager availableChannels={availableChannels} onClose={onClose} />
  );
}

function FavoriteChannelsOverlay({
  show,
  allChannels,
  favoriteChannels,
  onToggleFavorite,
  onChannelSelect,
  onClose,
}: {
  show: boolean;
  allChannels: TwitchChannel[];
  favoriteChannels: string[];
  onToggleFavorite: (channelId: string) => void;
  onChannelSelect: (channelId: string) => void;
  onClose: () => void;
}) {
  if (!show) return null;
  return (
    <FavoriteChannelsModal
      allChannels={allChannels}
      favoriteChannels={favoriteChannels}
      onToggleFavorite={onToggleFavorite}
      onChannelSelect={onChannelSelect}
      onClose={onClose}
    />
  );
}

function LinkerModals({
  allTwitchChannels,
  twitchSession,
  showYoutubeLinker,
  setShowYoutubeLinker,
  showTikTokLinker,
  setShowTikTokLinker,
  showKickLinker,
  setShowKickLinker,
  notifyLinksChanged,
  notifyTikTokLinksChanged,
  notifyKickLinksChanged,
}: {
  allTwitchChannels: TwitchChannel[];
  twitchSession?: PlatformSession;
  showYoutubeLinker: boolean;
  setShowYoutubeLinker: Dispatch<SetStateAction<boolean>>;
  showTikTokLinker: boolean;
  setShowTikTokLinker: Dispatch<SetStateAction<boolean>>;
  showKickLinker: boolean;
  setShowKickLinker: Dispatch<SetStateAction<boolean>>;
  notifyLinksChanged: () => void;
  notifyTikTokLinksChanged: () => void;
  notifyKickLinksChanged: () => void;
}) {
  const ownChannel = twitchSession
    ? {
        id: twitchSession.userId,
        name: twitchSession.username ?? twitchSession.displayName,
        displayName: twitchSession.displayName,
        profileImageUrl: twitchSession.profileImageUrl,
      }
    : undefined;
  return (
    <>
      {showYoutubeLinker && (
        <YouTubeLinker
          availableChannels={allTwitchChannels}
          onClose={() => setShowYoutubeLinker(false)}
          onLinksChanged={notifyLinksChanged}
        />
      )}
      {showTikTokLinker && (
        <TikTokLinker
          availableChannels={allTwitchChannels}
          ownChannel={ownChannel}
          onClose={() => setShowTikTokLinker(false)}
          onLinksChanged={notifyTikTokLinksChanged}
        />
      )}
      {showKickLinker && (
        <KickLinker
          availableChannels={allTwitchChannels}
          ownChannel={ownChannel}
          onClose={() => setShowKickLinker(false)}
          onLinksChanged={notifyKickLinksChanged}
        />
      )}
    </>
  );
}

function ResizeOverlay({ isDragging }: { isDragging: boolean }) {
  if (!isDragging) return null;
  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 9999,
        cursor: "col-resize",
        background: "transparent",
        userSelect: "none",
      }}
    />
  );
}

function LoggingInOverlay({ isLoggingIn }: { isLoggingIn: boolean }) {
  if (!isLoggingIn) return null;
  return (
    <div className="loading-overlay">
      <div className="loading-spinner"></div>
      <div className="loading-text">Connecting...</div>
    </div>
  );
}

function StreamTransitionOverlayHost({
  streamTransition,
  selectedTwitchChannel,
  embedRef,
  onAnimationComplete,
}: {
  streamTransition: StreamTransitionInfo | null;
  selectedTwitchChannel: string;
  embedRef: RefObject<HTMLDivElement | null>;
  onAnimationComplete: () => void;
}) {
  if (!streamTransition || !selectedTwitchChannel) return null;
  return (
    <StreamTransitionOverlay
      transitionInfo={streamTransition}
      targetRef={embedRef}
      onAnimationComplete={onAnimationComplete}
    />
  );
}

function OnboardingOverlay({
  show,
  onComplete,
}: {
  show: boolean;
  onComplete: () => void;
}) {
  if (!show) return null;
  return <OnboardingWizard onComplete={onComplete} />;
}

function TwitchDeviceOverlay({
  device,
  onCancel,
}: {
  device: TwitchDeviceState | null;
  onCancel: () => void;
}) {
  return <TwitchDeviceLoginModal device={device} onCancel={onCancel} />;
}

function FirefoxNoticeOverlay({ show }: { show: boolean }) {
  if (!show) return null;
  return <FirefoxTrackingProtectionModal />;
}

export default function AppModals({
  newLiveStreamer,
  clearNewNotification,
  onChannelSelect,
  showWatchlistManager,
  setShowWatchlistManager,
  allTwitchChannels,
  showYoutubeLinker,
  setShowYoutubeLinker,
  showTikTokLinker,
  setShowTikTokLinker,
  showKickLinker,
  setShowKickLinker,
  notifyLinksChanged,
  notifyTikTokLinksChanged,
  notifyKickLinksChanged,
  showFavoriteChannels,
  setShowFavoriteChannels,
  favoriteChannels,
  onToggleFavorite,
  isDragging,
  isLoggingIn,
  streamTransition,
  selectedTwitchChannel,
  embedRef,
  setStreamTransition,
  showOnboarding,
  handleOnboardingComplete,
  twitchDevice,
  cancelTwitchDevice,
  twitchSession,
}: AppModalsProps) {
  return (
    <>
      <LiveNotificationOverlay
        streamer={newLiveStreamer}
        onChannelSelect={onChannelSelect}
        clearNewNotification={clearNewNotification}
      />

      <WatchlistOverlay
        show={showWatchlistManager}
        availableChannels={allTwitchChannels}
        onClose={() => setShowWatchlistManager(false)}
      />

      <LinkerModals
        allTwitchChannels={allTwitchChannels}
        twitchSession={twitchSession}
        showYoutubeLinker={showYoutubeLinker}
        setShowYoutubeLinker={setShowYoutubeLinker}
        showTikTokLinker={showTikTokLinker}
        setShowTikTokLinker={setShowTikTokLinker}
        showKickLinker={showKickLinker}
        setShowKickLinker={setShowKickLinker}
        notifyLinksChanged={notifyLinksChanged}
        notifyTikTokLinksChanged={notifyTikTokLinksChanged}
        notifyKickLinksChanged={notifyKickLinksChanged}
      />

      <FavoriteChannelsOverlay
        show={showFavoriteChannels}
        allChannels={allTwitchChannels}
        favoriteChannels={favoriteChannels}
        onToggleFavorite={onToggleFavorite}
        onChannelSelect={onChannelSelect}
        onClose={() => setShowFavoriteChannels(false)}
      />

      <ResizeOverlay isDragging={isDragging} />
      <LoggingInOverlay isLoggingIn={isLoggingIn} />
      <StreamTransitionOverlayHost
        streamTransition={streamTransition}
        selectedTwitchChannel={selectedTwitchChannel}
        embedRef={embedRef}
        onAnimationComplete={() => setStreamTransition(null)}
      />
      <OnboardingOverlay
        show={showOnboarding}
        onComplete={handleOnboardingComplete}
      />
      <TwitchDeviceOverlay
        device={twitchDevice}
        onCancel={cancelTwitchDevice}
      />
      <FirefoxNoticeOverlay show={Boolean(twitchSession)} />
    </>
  );
}
