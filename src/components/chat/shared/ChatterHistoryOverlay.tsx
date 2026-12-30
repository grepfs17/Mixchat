import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  MdClose,
  MdHistory,
  MdOpenInNew,
  MdBlock,
  MdWarning,
} from "react-icons/md";
import { FaTiktok, FaYoutube, FaTwitch } from "react-icons/fa";
import { SiKick } from "react-icons/si";
import { resolveBroadcasterId } from "../../../lib/twitch";
import type { TwitchMessage, Platform } from "../../../lib/types";
import { CHAT_HISTORY_MAX_AGE_HOURS } from "../../../lib/types";
import { getUserHistory } from "../../../lib/chatHistoryStorage";
import {
  parseKickMessageContent,
  parseMessageWithEmotes,
} from "../../../lib/emotes";
import { useModerationContext } from "../../../contexts/ModerationContext";
import MessageBadges from "../../MessageBadges";
import "../../../styles/chat/ChatterHistoryOverlay.css";

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDayLabel(date: Date): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today.getTime() - day.getTime()) / 86400000);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear()
      ? { year: "numeric" as const }
      : {}),
  });
}

interface ChatterHistoryOverlayProps {
  author: string;
  channel: string;
  platform: Platform;
  authorAvatar?: string;
  onClose: () => void;
}

function useChatterHistory(
  author: string,
  channel: string,
  platform: Platform,
) {
  const [history, setHistory] = useState<TwitchMessage[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    getUserHistory(author, channel, CHAT_HISTORY_MAX_AGE_HOURS, platform)
      .then((data) => {
        if (!mounted) return;
        setHistory(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load history:", err);
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [author, channel, platform]);

  return { history, loading };
}

function findYoutubeChannelId(
  history: TwitchMessage[],
  platform: Platform,
): string | undefined {
  if (platform !== "youtube") return undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    const channelId = (history[i] as unknown as { authorChannelId?: string })
      .authorChannelId;
    if (channelId) return channelId;
  }
  return undefined;
}

function findResolvedUserId(history: TwitchMessage[]): string | undefined {
  return history.find((m) => m.userId && m.userId !== "system")?.userId;
}

function useResolvedHistoryUserId(
  history: TwitchMessage[],
  loading: boolean,
  author: string,
  platform: Platform,
): string | undefined {
  const [resolvedUserId, setResolvedUserId] = useState<string | undefined>(
    undefined,
  );

  useEffect(() => {
    if (loading) return;
    const idFromHistory = findResolvedUserId(history);
    if (idFromHistory) {
      setResolvedUserId(idFromHistory);
      return;
    }
    if (platform !== "twitch") return;
    resolveBroadcasterId(author).then((id) => {
      if (id && (id !== author || /^\d+$/.test(id))) {
        setResolvedUserId(id);
      }
    });
  }, [loading, history, author, platform]);

  return resolvedUserId;
}

function findMostRecentBadges(
  history: TwitchMessage[],
  platform: Platform,
): {
  badgeDetails?: Record<string, { url: string; title: string }>;
  badges?: Record<string, string>;
} | null {
  if (platform === "tiktok" || platform === "kick") return null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].badgeDetails || history[i].badges) {
      return {
        badgeDetails: history[i].badgeDetails,
        badges: history[i].badges,
      };
    }
  }
  return null;
}

function getPlatformSubtitle(platform: Platform): string {
  if (platform === "twitch") return "Twitch Chatter";
  if (platform === "youtube") return "YouTube Chatter";
  if (platform === "kick") return "Kick Chatter";
  return "TikTok Chatter";
}

function PlatformIcon({ platform }: { platform: Platform }) {
  if (platform === "youtube") {
    return (
      <FaYoutube
        size={14}
        className="history-platform-icon history-platform-icon--youtube"
      />
    );
  }
  if (platform === "twitch") {
    return (
      <FaTwitch
        size={14}
        className="history-platform-icon history-platform-icon--twitch"
      />
    );
  }
  if (platform === "tiktok") {
    return (
      <FaTiktok
        size={13}
        className="history-platform-icon history-platform-icon--tiktok"
      />
    );
  }
  return (
    <SiKick
      size={13}
      className="history-platform-icon history-platform-icon--kick"
    />
  );
}

function HistoryHeader({
  author,
  authorAvatar,
  platform,
  mostRecentBadges,
  onClose,
}: {
  author: string;
  authorAvatar?: string;
  platform: Platform;
  mostRecentBadges: ReturnType<typeof findMostRecentBadges>;
  onClose: () => void;
}) {
  return (
    <div className="history-header">
      <div className="history-header-info">
        {authorAvatar ? (
          <img
            src={authorAvatar}
            alt={author}
            className="history-header-avatar"
          />
        ) : (
          <MdHistory size={20} color="#9146ff" />
        )}
        <div className="history-header-text">
          <h2 className="history-header-title">
            <MessageBadges
              badgeDetails={mostRecentBadges?.badgeDetails}
              badges={mostRecentBadges?.badges}
            />
            <span className="history-header-username">
              @{author.replace(/^@+/, "")}
            </span>
            <PlatformIcon platform={platform} />
          </h2>
          <span className="history-header-subtitle">
            {getPlatformSubtitle(platform)}
          </span>
        </div>
      </div>
      <div className="history-header-actions">
        {platform === "twitch" && (
          <a
            href={`https://twitch.tv/${author}`}
            target="_blank"
            rel="noopener noreferrer"
            className="overlay-btn-icon"
            title="View Channel"
          >
            <MdOpenInNew size={20} />
          </a>
        )}
        <button
          type="button"
          onClick={onClose}
          className="overlay-btn-icon"
          aria-label="Close chatter history overlay"
        >
          <MdClose size={24} />
        </button>
      </div>
    </div>
  );
}

function getModerationUserId(
  platform: Platform,
  youtubeChannelId: string | undefined,
  resolvedUserId: string | undefined,
): string | undefined {
  if (platform === "tiktok") return undefined;
  if (platform === "youtube") return youtubeChannelId;
  if (platform === "kick") return resolvedUserId ?? youtubeChannelId;
  return resolvedUserId;
}

function canModeratePlatform(
  platform: Platform,
  permissions: {
    isModerator: boolean;
    isYouTubeModerator?: boolean;
    isKickModerator?: boolean;
  },
): boolean {
  if (platform === "kick") return Boolean(permissions.isKickModerator);
  if (platform === "tiktok") return false;
  if (platform === "youtube") return Boolean(permissions.isYouTubeModerator);
  return permissions.isModerator;
}

interface HistoryModerationHandlers {
  handleTimeout: (seconds: number) => void;
  handleBan: () => void;
  handleWarn: () => void;
}

function useHistoryModerationHandlers(
  author: string,
  platform: Platform,
  userId: string | undefined,
): HistoryModerationHandlers {
  const {
    onTimeoutUser,
    onBanUser,
    onWarnUser,
    onTimeoutYouTubeUser,
    onBanYouTubeUser,
    onTimeoutKickUser,
    onBanKickUser,
  } = useModerationContext();
  const isYouTube = platform === "youtube";
  const isKick = platform === "kick";

  const handleTimeout = useCallback(
    (sec: number) => {
      if (!userId) return;
      if (isYouTube) onTimeoutYouTubeUser?.(userId, sec, author);
      else if (isKick) onTimeoutKickUser?.(userId, sec, author);
      else onTimeoutUser?.(userId, sec, author);
    },
    [
      author,
      isKick,
      isYouTube,
      onTimeoutKickUser,
      onTimeoutUser,
      onTimeoutYouTubeUser,
      userId,
    ],
  );

  const handleBan = useCallback(() => {
    if (!userId) return;
    if (isYouTube) onBanYouTubeUser?.(userId, author);
    else if (isKick) onBanKickUser?.(userId, author);
    else onBanUser?.(userId, author);
  }, [
    author,
    isKick,
    isYouTube,
    onBanKickUser,
    onBanUser,
    onBanYouTubeUser,
    userId,
  ]);

  const handleWarn = useCallback(() => {
    if (isYouTube || isKick) return;
    onWarnUser?.(author);
  }, [author, isKick, isYouTube, onWarnUser]);

  return { handleTimeout, handleBan, handleWarn };
}

const YOUTUBE_TIMEOUT_PRESETS = [
  { label: "1m", sec: 60 },
  { label: "5m", sec: 300 },
  { label: "10m", sec: 600 },
  { label: "1h", sec: 3600 },
] as const;

const DEFAULT_TIMEOUT_PRESETS = [
  { label: "10m", sec: 600 },
  { label: "1h", sec: 3600 },
  { label: "24h", sec: 86400 },
] as const;

function HistoryModerationToolbar({
  platform,
  author,
  userId,
}: {
  platform: Platform;
  author: string;
  userId: string | undefined;
}) {
  const { isModerator, isYouTubeModerator, isKickModerator } =
    useModerationContext();
  const { handleTimeout, handleBan, handleWarn } = useHistoryModerationHandlers(
    author,
    platform,
    userId,
  );
  const canModerate = canModeratePlatform(platform, {
    isModerator,
    isYouTubeModerator,
    isKickModerator,
  });
  if (
    !canModerate ||
    (platform !== "twitch" && platform !== "youtube" && platform !== "kick")
  ) {
    return null;
  }
  const isYouTube = platform === "youtube";
  const isKick = platform === "kick";
  const presets = isYouTube ? YOUTUBE_TIMEOUT_PRESETS : DEFAULT_TIMEOUT_PRESETS;
  return (
    <div className="moderation-toolbar">
      <span className="mod-label">MOD:</span>
      <div className="mod-buttons-group">
        {presets.map((preset) => (
          <button
            type="button"
            key={preset.label}
            onClick={() => handleTimeout(preset.sec)}
            disabled={!userId}
            className="mod-btn"
          >
            {preset.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={handleBan}
        disabled={!userId}
        className="mod-btn mod-btn-ban"
      >
        <MdBlock size={14} /> Ban
      </button>
      {!isYouTube && !isKick && (
        <button
          type="button"
          onClick={handleWarn}
          className="mod-btn mod-btn-warn"
        >
          <MdWarning size={14} /> Warn
        </button>
      )}
    </div>
  );
}

function getHistoryItemContent(msg: TwitchMessage, platform: Platform): string {
  if (platform === "kick") return parseKickMessageContent(msg.content);
  return parseMessageWithEmotes(msg.content, msg.emotes, {
    gigantified: msg.isGigantifiedEmote,
  });
}

function HistoryList({
  history,
  loading,
  platform,
  scrollRef,
}: {
  history: TwitchMessage[];
  loading: boolean;
  platform: Platform;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  if (loading) {
    return (
      <div ref={scrollRef} className="history-list custom-scrollbar">
        <div className="history-empty-state">Loading session log...</div>
      </div>
    );
  }
  if (history.length === 0) {
    return (
      <div ref={scrollRef} className="history-list custom-scrollbar">
        <div className="history-empty-state">
          No messages captured in this session.
        </div>
      </div>
    );
  }
  return (
    <div ref={scrollRef} className="history-list custom-scrollbar">
      {history.map((msg, idx) => {
        const prev = idx > 0 ? history[idx - 1] : null;
        const showDay = !prev || !isSameDay(prev.timestamp, msg.timestamp);
        const itemClass = [
          "history-item",
          idx % 2 !== 0 ? "history-item-alt" : "",
          msg.isDeleted ? "history-item-deleted" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <React.Fragment key={msg.id}>
            {showDay && (
              <div className="history-day-divider">
                <span>{formatDayLabel(msg.timestamp)}</span>
              </div>
            )}
            <div className={itemClass}>
              <div className="history-item-content">
                <span className="history-item-timestamp">
                  {msg.timestamp.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <div className="history-item-text-container">
                  {platform !== "tiktok" &&
                    (msg.badgeDetails || msg.badges) && (
                      <div className="history-item-badges">
                        <MessageBadges
                          badgeDetails={msg.badgeDetails}
                          badges={msg.badges}
                        />
                      </div>
                    )}
                  <div
                    className={`history-item-text ${msg.isDeleted ? "deleted" : ""}`}
                    dangerouslySetInnerHTML={{
                      __html: getHistoryItemContent(msg, platform),
                    }}
                  />
                </div>
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default function ChatterHistoryOverlay({
  author,
  channel,
  platform,
  authorAvatar,
  onClose,
}: ChatterHistoryOverlayProps) {
  const { history, loading } = useChatterHistory(author, channel, platform);
  const resolvedUserId = useResolvedHistoryUserId(
    history,
    loading,
    author,
    platform,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        overlayRef.current &&
        !overlayRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  useEffect(() => {
    if (!loading && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [loading, history]);

  const youtubeChannelId = findYoutubeChannelId(history, platform);
  const userId = getModerationUserId(
    platform,
    youtubeChannelId,
    resolvedUserId,
  );
  const mostRecentBadges = findMostRecentBadges(history, platform);

  return (
    <div ref={overlayRef} className="chatter-history-overlay">
      <HistoryHeader
        author={author}
        authorAvatar={authorAvatar}
        platform={platform}
        mostRecentBadges={mostRecentBadges}
        onClose={onClose}
      />
      <HistoryModerationToolbar
        platform={platform}
        author={author}
        userId={userId}
      />
      <HistoryList
        history={history}
        loading={loading}
        platform={platform}
        scrollRef={scrollRef}
      />
      <div className="history-footer">
        <span>Session logs (48h)</span>
        <span>{history.length} messages</span>
      </div>
    </div>
  );
}
