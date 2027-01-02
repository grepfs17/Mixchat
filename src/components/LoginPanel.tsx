import React, { memo } from "react";

import {
  FaStar,
  FaRegStar,
  FaUsers,
  FaEye,
  FaYoutube,
  FaTiktok,
  FaCog,
  FaTwitch,
  FaSignOutAlt,
  FaTimes,
} from "react-icons/fa";
import EmbedConfigModal from "./EmbedConfigModal";
import Logo from "./Logo";
import { IS_TWITCH_ONLY } from "../lib/constants";

interface TwitchChannel {
  id: string;
  name: string;
  displayName: string;
  title: string;
  profileImageUrl?: string;
  viewerCount?: number;
  gameName?: string;
  isLive?: boolean;
}

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_CHANNELS: TwitchChannel[] = [];

interface LoginPanelProps {
  twitchConnected: boolean;
  twitchUser?: string;
  twitchProfileImage?: string;
  twitchUserName?: string;
  twitchUserId?: string;
  twitchChannels?: TwitchChannel[];
  /** Full following list (online + offline), used by the settings channel picker. */
  allTwitchChannels?: TwitchChannel[];
  /** Channels where the logged-in user is a moderator, online and offline. */
  moderatedChannels?: TwitchChannel[];
  /** True while the followed-channel fetch for the current account is pending. */
  channelsLoading?: boolean;
  /** User-facing failure for the followed-channel fetch. */
  channelsError?: string | null;
  selectedTwitchChannel?: string;
  favoriteChannels?: string[];
  onChannelChange?: (channelId: string) => void;
  onToggleFavorite?: (channelId: string) => void;
  onTwitchLogin: () => void;
  onTwitchLogout: () => void;
  youtubeConnected?: boolean;
  youtubeUser?: string;
  onYoutubeLogin?: () => void;
  onYoutubeLogout?: () => void;
  onManageWatchlist?: () => void;
  onManageYoutubeLinks?: () => void;
  onManageTikTokLinks?: () => void;
  linkedYoutubeChannelIds?: string[];
  linkedTikTokChannelIds?: string[];
  onGoHome?: () => void;
  onRequestClose?: () => void;
  hasYoutubeSession: boolean;
  hasDriveScope: boolean;
  onReauthYoutube: () => void;
  onYoutubeDriveLogin: () => void;
}

interface ChannelListItemProps {
  channel: TwitchChannel;
  isSelected: boolean;
  isYoutubeLinked: boolean;
  isTikTokLinked: boolean;
  isFavorite: boolean;
  /** Shows a live/offline indicator, including offline channels. */
  showStatus?: boolean;
  onChannelChange?: (channelId: string) => void;
  onToggleFavorite?: (channelId: string) => void;
  onRequestClose?: () => void;
}

function ChannelStatusDot({ isLive }: { isLive: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`channel-status-dot ${isLive ? "is-live" : "is-offline"}`}
      title={isLive ? "Live" : "Offline"}
    />
  );
}

function ChannelStatusLabel({
  channel,
  isLive,
  showStatus,
}: {
  channel: TwitchChannel;
  isLive: boolean;
  showStatus: boolean;
}) {
  if (showStatus && !isLive) {
    return <span className="channel-status-offline">Offline</span>;
  }
  if (channel.viewerCount === undefined || channel.viewerCount === null) {
    return null;
  }
  return (
    <span className="viewer-count">
      <FaUsers size={12} /> {channel.viewerCount.toLocaleString()}
    </span>
  );
}

function ChannelItemAvatar({
  channel,
  isLive,
  showStatus,
  isYoutubeLinked,
  isTikTokLinked,
}: {
  channel: TwitchChannel;
  isLive: boolean;
  showStatus: boolean;
  isYoutubeLinked: boolean;
  isTikTokLinked: boolean;
}) {
  if (!channel.profileImageUrl && !isYoutubeLinked && !isTikTokLinked) {
    return null;
  }
  return (
    <span className="channel-item-avatar-wrap">
      {channel.profileImageUrl ? (
        <img
          src={channel.profileImageUrl}
          alt={channel.displayName}
          className="channel-item-image"
        />
      ) : (
        <span className="channel-item-image channel-item-image--placeholder" />
      )}
      {showStatus && <ChannelStatusDot isLive={isLive} />}
      {isYoutubeLinked && (
        <FaYoutube
          size={13}
          className="channel-item-yt-badge"
          title="YouTube linked"
        />
      )}
      {isTikTokLinked && (
        <FaTiktok
          size={12}
          className="channel-item-tiktok-badge"
          title="TikTok linked"
        />
      )}
    </span>
  );
}

function ChannelListItem({
  channel,
  isSelected,
  isYoutubeLinked,
  isTikTokLinked,
  isFavorite,
  showStatus = false,
  onChannelChange,
  onToggleFavorite,
  onRequestClose,
}: ChannelListItemProps) {
  const isLive = channel.isLive ?? (channel.viewerCount ?? 0) > 0;
  return (
    <div className={`channel-item ${isSelected ? "selected" : ""}`}>
      <button
        type="button"
        className="channel-item-info"
        onClick={() => {
          onChannelChange?.(channel.id);
          onRequestClose?.();
        }}
        title={`${channel.displayName}${channel.gameName ? ` • ${channel.gameName}` : ""}`}
      >
        <ChannelItemAvatar
          channel={channel}
          isLive={isLive}
          showStatus={showStatus}
          isYoutubeLinked={isYoutubeLinked}
          isTikTokLinked={isTikTokLinked}
        />
        <div className="channel-item-details">
          <span className="channel-item-name">{channel.displayName}</span>
          {channel.gameName && (
            <span className="channel-game-name">{channel.gameName}</span>
          )}
        </div>
      </button>
      <ChannelStatusLabel
        channel={channel}
        isLive={isLive}
        showStatus={showStatus}
      />
      <button
        type="button"
        onClick={() => onToggleFavorite?.(channel.id)}
        className={`favorite-button ${isFavorite ? "active" : ""}`}
        title={isFavorite ? "Remove from favorites" : "Add to favorites"}
      >
        {isFavorite ? <FaStar size={16} /> : <FaRegStar size={16} />}
      </button>
    </div>
  );
}

interface ChannelListProps {
  channels: TwitchChannel[];
  selectedTwitchChannel: string;
  linkedYoutubeChannelIds: string[];
  linkedTikTokChannelIds: string[];
  favoriteChannels: string[];
  showStatus?: boolean;
  onChannelChange?: (channelId: string) => void;
  onToggleFavorite?: (channelId: string) => void;
  onRequestClose?: () => void;
}

function ChannelList({
  channels,
  selectedTwitchChannel,
  linkedYoutubeChannelIds,
  linkedTikTokChannelIds,
  favoriteChannels,
  showStatus,
  onChannelChange,
  onToggleFavorite,
  onRequestClose,
}: ChannelListProps) {
  const youtubeLinkedIds = React.useMemo(
    () => new Set(linkedYoutubeChannelIds),
    [linkedYoutubeChannelIds],
  );
  const tiktokLinkedIds = React.useMemo(
    () => new Set(linkedTikTokChannelIds),
    [linkedTikTokChannelIds],
  );
  const favoriteIds = React.useMemo(
    () => new Set(favoriteChannels),
    [favoriteChannels],
  );

  return (
    <div className="channel-list">
      {channels.map((channel) => (
        <ChannelListItem
          key={channel.id}
          channel={channel}
          isSelected={selectedTwitchChannel === channel.id}
          isYoutubeLinked={youtubeLinkedIds.has(channel.id)}
          isTikTokLinked={tiktokLinkedIds.has(channel.id)}
          isFavorite={favoriteIds.has(channel.id)}
          showStatus={showStatus}
          onChannelChange={onChannelChange}
          onToggleFavorite={onToggleFavorite}
          onRequestClose={onRequestClose}
        />
      ))}
    </div>
  );
}

function ChannelListSkeleton() {
  return (
    <div
      className="channel-list channel-list--loading"
      role="status"
      aria-label="Loading followed channels"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          className="channel-item channel-item--skeleton"
          aria-hidden="true"
        >
          <div className="channel-item-info">
            <span className="channel-item-avatar-wrap">
              <span className="channel-item-image skeleton-circle" />
            </span>
            <div className="channel-item-details">
              <div className="skeleton-bar skeleton-bar--name" />
              <div className="skeleton-bar skeleton-bar--game" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

interface ChannelListContentProps extends ChannelListProps {
  loading: boolean;
  error: string | null;
  hasChannels: boolean;
  searchQuery: string;
}

function ChannelListContent({
  loading,
  error,
  hasChannels,
  searchQuery,
  ...listProps
}: ChannelListContentProps) {
  if (loading && !hasChannels) {
    return <ChannelListSkeleton />;
  }

  if (error && listProps.channels.length === 0) {
    return (
      <p className="channel-list-empty" role="alert">
        {error}
      </p>
    );
  }

  if (listProps.channels.length === 0) {
    return (
      <p className="channel-list-empty" role="status">
        {searchQuery.trim()
          ? `No channels match "${searchQuery}"`
          : "No followed channels are live right now"}
      </p>
    );
  }

  return <ChannelList {...listProps} />;
}

interface ManualJoinSectionProps {
  manualChannel: string;
  onManualChannelChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

function ManualJoinSection({
  manualChannel,
  onManualChannelChange,
  onSubmit,
}: ManualJoinSectionProps) {
  return (
    <div className="manual-join-section">
      <label className="section-label" htmlFor="login-manual-join">
        Or join manually
      </label>
      <form onSubmit={onSubmit} className="join-form">
        <input
          id="login-manual-join"
          type="text"
          value={manualChannel}
          onChange={(e) => onManualChannelChange(e.target.value)}
          placeholder="Enter channel name"
          aria-label="Channel name"
          className="join-input"
        />
        <button
          type="submit"
          disabled={!manualChannel.trim()}
          className="join-btn"
        >
          Join
        </button>
      </form>
    </div>
  );
}

interface YoutubeLoginSectionProps {
  youtubeConnected?: boolean;
  youtubeUser?: string;
  onYoutubeLogin?: () => void;
  onYoutubeLogout?: () => void;
}

function YoutubeLoginSection({
  youtubeConnected,
  youtubeUser,
  onYoutubeLogin,
  onYoutubeLogout,
}: YoutubeLoginSectionProps) {
  if (IS_TWITCH_ONLY) return null;
  return (
    <section className="platform-card youtube">
      <div className="platform-card-header">
        <span className="platform-brand">
          <FaYoutube
            size={15}
            className="platform-brand-icon youtube"
            aria-hidden="true"
          />
          <span className="platform-name">YouTube</span>
        </span>
      </div>
      <div className="platform-card-body">
        {youtubeConnected ? (
          <div className="account-row">
            <div className="youtube-user-info">
              <span
                className="account-avatar account-avatar--youtube"
                aria-hidden="true"
              >
                <FaYoutube size={16} />
              </span>
              <span className="youtube-user-name">
                {youtubeUser || "YouTube"}
              </span>
            </div>
            <div className="account-actions">
              <button
                type="button"
                onClick={onYoutubeLogout}
                className="icon-button account-logout"
                title="Log out of YouTube"
                aria-label="Log out of YouTube"
              >
                <FaSignOutAlt size={13} />
              </button>
            </div>
          </div>
        ) : onYoutubeLogin ? (
          <button
            type="button"
            onClick={onYoutubeLogin}
            className="login-btn youtube-btn"
          >
            Login with YouTube
          </button>
        ) : null}
      </div>
    </section>
  );
}

function TwitchPlatformActions({
  twitchConnected,
  twitchUser,
  onManageWatchlist,
  onManageYoutubeLinks,
  onManageTikTokLinks,
  onRequestClose,
  onTwitchLogout,
}: {
  twitchConnected: boolean;
  twitchUser?: string;
  onManageWatchlist?: () => void;
  onManageYoutubeLinks?: () => void;
  onManageTikTokLinks?: () => void;
  onRequestClose?: () => void;
  onTwitchLogout: () => void;
}) {
  if (!twitchConnected || !twitchUser) return null;
  return (
    <div className="platform-actions">
      {onManageWatchlist && (
        <button
          type="button"
          onClick={() => {
            onManageWatchlist();
            onRequestClose?.();
          }}
          className="icon-button"
          title="Manage Notification Streams"
          aria-label="Manage Notification Streams"
        >
          <FaEye size={14} />
        </button>
      )}
      {!IS_TWITCH_ONLY && onManageYoutubeLinks && (
        <button
          type="button"
          onClick={() => {
            onManageYoutubeLinks();
            onRequestClose?.();
          }}
          className="icon-button youtube-icon-btn"
          title="Link YouTube channels"
          aria-label="Link YouTube channels"
        >
          <FaYoutube size={14} />
        </button>
      )}
      {!IS_TWITCH_ONLY && onManageTikTokLinks && (
        <button
          type="button"
          onClick={() => {
            onManageTikTokLinks();
            onRequestClose?.();
          }}
          className="icon-button tiktok-icon-btn"
          title="Link TikTok accounts"
          aria-label="Link TikTok accounts"
        >
          <FaTiktok size={14} />
        </button>
      )}
      <button
        type="button"
        onClick={onTwitchLogout}
        className="icon-button account-logout"
        title="Log out of Twitch"
        aria-label="Log out of Twitch"
      >
        <FaSignOutAlt size={13} />
      </button>
    </div>
  );
}

function TwitchUserProfile({
  twitchProfileImage,
  twitchUser,
  twitchUserId,
  twitchUserName,
  onChannelChange,
  onRequestClose,
}: {
  twitchProfileImage?: string;
  twitchUser: string;
  twitchUserId?: string;
  twitchUserName?: string;
  onChannelChange?: (channelId: string) => void;
  onRequestClose?: () => void;
}) {
  const switchToProfile = () => {
    if (!twitchUserId && !twitchUserName) return;
    onChannelChange?.(twitchUserId || twitchUserName!);
    onRequestClose?.();
  };

  return (
    <div className="account-row">
      <div
        role="button"
        tabIndex={0}
        className="user-profile-link"
        onClick={switchToProfile}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            switchToProfile();
          }
        }}
        title={`Switch to ${twitchUser}'s channel`}
      >
        {twitchProfileImage && (
          <img
            src={twitchProfileImage}
            alt={twitchUser}
            className="profile-image"
            loading="eager"
          />
        )}
        <div className="user-details">
          <p className="user-name">{twitchUser}</p>
        </div>
      </div>
    </div>
  );
}

interface TwitchChannelsSectionProps {
  twitchChannels: TwitchChannel[];
  filteredChannels: TwitchChannel[];
  visibleModeratedChannels: TwitchChannel[];
  channelsLoading: boolean;
  channelsError: string | null;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  selectedTwitchChannel: string;
  linkedYoutubeChannelIds: string[];
  linkedTikTokChannelIds: string[];
  favoriteChannels: string[];
  onChannelChange?: (channelId: string) => void;
  onToggleFavorite?: (channelId: string) => void;
  onRequestClose?: () => void;
  manualChannel: string;
  onManualChannelChange: (value: string) => void;
  onManualJoin: (e: React.FormEvent) => void;
}

function TwitchChannelsSection({
  twitchChannels,
  filteredChannels,
  visibleModeratedChannels,
  channelsLoading,
  channelsError,
  searchQuery,
  onSearchQueryChange,
  selectedTwitchChannel,
  linkedYoutubeChannelIds,
  linkedTikTokChannelIds,
  favoriteChannels,
  onChannelChange,
  onToggleFavorite,
  onRequestClose,
  manualChannel,
  onManualChannelChange,
  onManualJoin,
}: TwitchChannelsSectionProps) {
  return (
    <>
      <div className="channels-section" aria-busy={channelsLoading}>
        <label className="section-label" htmlFor="login-channel-search">
          Channels
          {!channelsLoading || filteredChannels.length > 0
            ? ` (${filteredChannels.length})`
            : ""}
        </label>
        <div className="channel-search-wrapper">
          <input
            id="login-channel-search"
            type="text"
            placeholder="Search channels..."
            aria-label="Search channels"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            className="channel-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              className="channel-search-clear"
              onClick={() => onSearchQueryChange("")}
              title="Clear search"
              aria-label="Clear search"
            >
              <FaTimes size={12} />
            </button>
          )}
        </div>
        <ChannelListContent
          loading={channelsLoading}
          error={channelsError}
          hasChannels={twitchChannels.length > 0}
          searchQuery={searchQuery}
          channels={filteredChannels}
          selectedTwitchChannel={selectedTwitchChannel}
          linkedYoutubeChannelIds={linkedYoutubeChannelIds}
          linkedTikTokChannelIds={linkedTikTokChannelIds}
          favoriteChannels={favoriteChannels}
          onChannelChange={onChannelChange}
          onToggleFavorite={onToggleFavorite}
          onRequestClose={onRequestClose}
        />

        <ManualJoinSection
          manualChannel={manualChannel}
          onManualChannelChange={onManualChannelChange}
          onSubmit={onManualJoin}
        />
      </div>

      {visibleModeratedChannels.length > 0 && (
        <div className="moderated-section">
          <span className="section-label">
            Moderated Channels ({visibleModeratedChannels.length})
          </span>
          <ChannelList
            channels={visibleModeratedChannels}
            selectedTwitchChannel={selectedTwitchChannel}
            linkedYoutubeChannelIds={linkedYoutubeChannelIds}
            linkedTikTokChannelIds={linkedTikTokChannelIds}
            favoriteChannels={favoriteChannels}
            showStatus
            onChannelChange={onChannelChange}
            onToggleFavorite={onToggleFavorite}
            onRequestClose={onRequestClose}
          />
        </div>
      )}
    </>
  );
}

function LoginPanel({
  twitchConnected,
  twitchUser,
  twitchProfileImage,
  twitchUserName,
  twitchUserId,
  twitchChannels = EMPTY_CHANNELS,
  allTwitchChannels = EMPTY_CHANNELS,
  moderatedChannels = EMPTY_CHANNELS,
  channelsLoading = false,
  channelsError = null,
  selectedTwitchChannel = "",
  favoriteChannels = EMPTY_STRING_ARRAY,
  onChannelChange,
  onToggleFavorite,
  onTwitchLogin,
  onTwitchLogout,
  youtubeConnected,
  youtubeUser,
  onYoutubeLogin,
  onYoutubeLogout,
  onManageWatchlist,
  onManageYoutubeLinks,
  onManageTikTokLinks,
  linkedYoutubeChannelIds = EMPTY_STRING_ARRAY,
  linkedTikTokChannelIds = EMPTY_STRING_ARRAY,
  onGoHome,
  onRequestClose,
  hasYoutubeSession,
  hasDriveScope,
  onReauthYoutube,
  onYoutubeDriveLogin,
}: LoginPanelProps) {
  const [manualChannel, setManualChannel] = React.useState("");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [showEmbedConfig, setShowEmbedConfig] = React.useState(false);

  const filteredChannels = React.useMemo(() => {
    if (!searchQuery.trim()) return twitchChannels;
    const query = searchQuery.toLowerCase();
    return twitchChannels.filter(
      (channel) =>
        channel.displayName.toLowerCase().includes(query) ||
        channel.name.toLowerCase().includes(query),
    );
  }, [searchQuery, twitchChannels]);

  // A channel that is both followed and online already appears in the
  // Channels list above, so skip it here. Offline moderated channels always
  // show because they are never part of the online Channels list.
  const visibleModeratedChannels = React.useMemo(() => {
    const shownIds = new Set(twitchChannels.map((channel) => channel.id));
    return moderatedChannels.filter((channel) => !shownIds.has(channel.id));
  }, [moderatedChannels, twitchChannels]);

  const handleManualJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualChannel.trim() && onChannelChange) {
      onChannelChange(manualChannel.trim().toLowerCase());
      setManualChannel("");
      onRequestClose?.();
    }
  };
  return (
    <div className="login-panel">
      <div className="login-panel-header">
        <a
          href="/"
          title="Go to home page"
          onClick={(e) => {
            if (onGoHome) {
              e.preventDefault();
              onGoHome();
            }
          }}
          style={{ lineHeight: 0 }}
        >
          <Logo style={{ height: 24, width: "auto", opacity: 0.9 }} />
        </a>
        <button
          type="button"
          onClick={() => setShowEmbedConfig(true)}
          className="icon-button small"
          title="Configure global settings"
        >
          <FaCog />
        </button>
      </div>

      <div className="login-panel-body">
        <section className="platform-card twitch">
          <div className="platform-card-header">
            <span className="platform-brand">
              <FaTwitch
                size={15}
                className="platform-brand-icon twitch"
                aria-hidden="true"
              />
              <span className="platform-name">Twitch</span>
            </span>
            <TwitchPlatformActions
              twitchConnected={twitchConnected}
              twitchUser={twitchUser}
              onManageWatchlist={onManageWatchlist}
              onManageYoutubeLinks={onManageYoutubeLinks}
              onManageTikTokLinks={onManageTikTokLinks}
              onRequestClose={onRequestClose}
              onTwitchLogout={onTwitchLogout}
            />
          </div>

          <div className="platform-card-body">
            {twitchConnected && twitchUser ? (
              <>
                <TwitchUserProfile
                  twitchProfileImage={twitchProfileImage}
                  twitchUser={twitchUser}
                  twitchUserId={twitchUserId}
                  twitchUserName={twitchUserName}
                  onChannelChange={onChannelChange}
                  onRequestClose={onRequestClose}
                />
                <TwitchChannelsSection
                  twitchChannels={twitchChannels}
                  filteredChannels={filteredChannels}
                  visibleModeratedChannels={visibleModeratedChannels}
                  channelsLoading={channelsLoading}
                  channelsError={channelsError}
                  searchQuery={searchQuery}
                  onSearchQueryChange={setSearchQuery}
                  selectedTwitchChannel={selectedTwitchChannel}
                  linkedYoutubeChannelIds={linkedYoutubeChannelIds}
                  linkedTikTokChannelIds={linkedTikTokChannelIds}
                  favoriteChannels={favoriteChannels}
                  onChannelChange={onChannelChange}
                  onToggleFavorite={onToggleFavorite}
                  onRequestClose={onRequestClose}
                  manualChannel={manualChannel}
                  onManualChannelChange={setManualChannel}
                  onManualJoin={handleManualJoin}
                />
              </>
            ) : (
              <button
                type="button"
                onClick={onTwitchLogin}
                className="login-btn twitch-btn"
              >
                Login with Twitch
              </button>
            )}
          </div>
        </section>

        <YoutubeLoginSection
          youtubeConnected={youtubeConnected}
          youtubeUser={youtubeUser}
          onYoutubeLogin={onYoutubeLogin}
          onYoutubeLogout={onYoutubeLogout}
        />
      </div>

      {showEmbedConfig && (
        <EmbedConfigModal
          onClose={() => setShowEmbedConfig(false)}
          hasYoutubeSession={hasYoutubeSession}
          hasDriveScope={hasDriveScope}
          onReauthYoutube={onReauthYoutube}
          onYoutubeDriveLogin={onYoutubeDriveLogin}
          allTwitchChannels={allTwitchChannels}
        />
      )}
    </div>
  );
}

export default memo(LoginPanel);
