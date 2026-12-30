import type { Dispatch, SetStateAction } from "react";
import { FaTimes } from "react-icons/fa";
import LoginPanel from "../LoginPanel";
import { IS_TWITCH_ONLY } from "../../lib/constants";
import type { TwitchChannel } from "../AppContainer";
import type { AuthSessions } from "../../hooks/app/useAuthSessions";

interface AppSidebarProps {
  leftColumnVisible: boolean | undefined;
  setLeftColumnVisible: Dispatch<SetStateAction<boolean | undefined>>;
  sessions: AuthSessions;
  sortedChannels: TwitchChannel[];
  allTwitchChannels: TwitchChannel[];
  moderatedChannels: TwitchChannel[];
  channelsLoading: boolean;
  channelsError: string | null;
  selectedTwitchChannel: string;
  favoriteChannels: string[];
  linkedYoutubeChannelIds: string[];
  linkedTikTokChannelIds: string[];
  linkedKickChannelIds: string[];
  onToggleFavorite: (channelId: string) => void;
  onChannelSelect: (channelId: string) => void;
  onTwitchLogin: () => void;
  onTwitchLogout: () => void;
  onYoutubeLogin: () => void;
  onYoutubeLogout: () => void;
  onKickLogin: () => void;
  onKickLogout: () => void;
  onYoutubeDriveLogin: () => void;
  onManageWatchlist: () => void;
  onManageYoutubeLinks: () => void;
  onManageTikTokLinks: () => void;
  onManageKickLinks: () => void;
  onGoHome: () => void;
}

interface PlatformSidebarProps {
  youtubeConnected: boolean;
  youtubeUser?: string;
  onYoutubeLogin?: () => void;
  onYoutubeLogout?: () => void;
  onYoutubeDriveLogin: () => void;
  onReauthYoutube: () => void;
  kickConnected: boolean;
  kickUser?: string;
  onKickLogin?: () => void;
  onKickLogout?: () => void;
  onManageYoutubeLinks?: () => void;
  onManageTikTokLinks?: () => void;
  onManageKickLinks?: () => void;
  hasYoutubeSession: boolean;
  hasDriveScope: boolean;
}

function getPlatformSidebarProps(
  sessions: AuthSessions,
  handlers: {
    onYoutubeLogin: () => void;
    onYoutubeLogout: () => void;
    onYoutubeDriveLogin: () => void;
    onKickLogin: () => void;
    onKickLogout: () => void;
    onManageYoutubeLinks: () => void;
    onManageTikTokLinks: () => void;
    onManageKickLinks: () => void;
  },
): PlatformSidebarProps {
  const disabled = IS_TWITCH_ONLY;
  const youtube = disabled ? undefined : sessions.youtube;
  const kick = disabled ? undefined : sessions.kick;
  const noop = () => {};
  return {
    youtubeConnected: Boolean(youtube),
    youtubeUser: youtube?.displayName,
    onYoutubeLogin: disabled ? undefined : handlers.onYoutubeLogin,
    onYoutubeLogout: disabled ? undefined : handlers.onYoutubeLogout,
    onYoutubeDriveLogin: disabled ? noop : handlers.onYoutubeDriveLogin,
    onReauthYoutube: disabled ? noop : handlers.onYoutubeLogin,
    kickConnected: Boolean(kick),
    kickUser: kick?.displayName,
    onKickLogin: disabled ? undefined : handlers.onKickLogin,
    onKickLogout: disabled ? undefined : handlers.onKickLogout,
    onManageYoutubeLinks: disabled ? undefined : handlers.onManageYoutubeLinks,
    onManageTikTokLinks: disabled ? undefined : handlers.onManageTikTokLinks,
    onManageKickLinks: disabled ? undefined : handlers.onManageKickLinks,
    hasYoutubeSession: Boolean(youtube),
    hasDriveScope: Boolean(youtube?.hasDriveScope),
  };
}

export default function AppSidebar({
  leftColumnVisible,
  setLeftColumnVisible,
  sessions,
  sortedChannels,
  allTwitchChannels,
  moderatedChannels,
  channelsLoading,
  channelsError,
  selectedTwitchChannel,
  favoriteChannels,
  linkedYoutubeChannelIds,
  linkedTikTokChannelIds,
  linkedKickChannelIds,
  onToggleFavorite,
  onChannelSelect,
  onTwitchLogin,
  onTwitchLogout,
  onYoutubeLogin,
  onYoutubeLogout,
  onKickLogin,
  onKickLogout,
  onYoutubeDriveLogin,
  onManageWatchlist,
  onManageYoutubeLinks,
  onManageTikTokLinks,
  onManageKickLinks,
  onGoHome,
}: AppSidebarProps) {
  const platformProps = getPlatformSidebarProps(sessions, {
    onYoutubeLogin,
    onYoutubeLogout,
    onYoutubeDriveLogin,
    onKickLogin,
    onKickLogout,
    onManageYoutubeLinks,
    onManageTikTokLinks,
    onManageKickLinks,
  });

  return (
    <div
      data-sidebar-section
      className={leftColumnVisible ? "" : "sidebar-collapsed"}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0",
        overflow: "hidden",
        overflowY: leftColumnVisible ? "auto" : undefined,
        padding: "0",
        borderRight: "1px solid #1c1c1c",
        background: "linear-gradient(160deg, #131313 0%, #0d0d0d 100%)",
      }}
    >
      <div
        style={{
          display: "none",
          justifyContent: "flex-end",
          padding: "8px",
          backgroundColor: "transparent",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}
        className="sidebar-close-btn-container"
      >
        <button
          type="button"
          onClick={() => setLeftColumnVisible(false)}
          style={{
            background: "none",
            border: "none",
            color: "#999",
            cursor: "pointer",
            padding: "4px 8px",
            fontSize: "20px",
            lineHeight: "1",
            display: "flex",
            alignItems: "center",
          }}
          title="Close sidebar"
        >
          <FaTimes size={18} />
        </button>
      </div>
      <LoginPanel
        twitchConnected={!!sessions.twitch}
        twitchUser={sessions.twitch?.displayName}
        twitchProfileImage={sessions.twitch?.profileImageUrl}
        twitchUserName={sessions.twitch?.username}
        twitchUserId={sessions.twitch?.userId}
        twitchChannels={sortedChannels}
        allTwitchChannels={allTwitchChannels}
        moderatedChannels={moderatedChannels}
        channelsLoading={channelsLoading}
        channelsError={channelsError}
        selectedTwitchChannel={selectedTwitchChannel}
        favoriteChannels={favoriteChannels}
        onToggleFavorite={onToggleFavorite}
        onChannelChange={(channelId) => onChannelSelect(channelId)}
        onRequestClose={() => {
          if (window.innerWidth < 1366) setLeftColumnVisible(false);
        }}
        onTwitchLogin={onTwitchLogin}
        onTwitchLogout={onTwitchLogout}
        onManageWatchlist={onManageWatchlist}
        linkedYoutubeChannelIds={linkedYoutubeChannelIds}
        linkedTikTokChannelIds={linkedTikTokChannelIds}
        linkedKickChannelIds={linkedKickChannelIds}
        onGoHome={onGoHome}
        {...platformProps}
      />
    </div>
  );
}
