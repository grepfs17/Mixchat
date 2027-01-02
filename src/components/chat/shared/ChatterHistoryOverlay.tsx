import React, { useEffect, useState, useRef } from "react";
import {
  MdClose,
  MdHistory,
  MdOpenInNew,
  MdBlock,
  MdWarning,
} from "react-icons/md";
import { FaTiktok, FaYoutube, FaTwitch } from "react-icons/fa";
import {
  getChannelFollowInfo,
  resolveBroadcasterId,
} from "../../../lib/twitch";
import type { TwitchMessage, Platform } from "../../../lib/types";
import { CHAT_HISTORY_MAX_AGE_HOURS } from "../../../lib/types";
import { getUserHistory } from "../../../lib/chatHistoryStorage";
import { parseMessageWithEmotes } from "../../../lib/emotes";
import { useModerationContext } from "../../../contexts/ModerationContext";
import MessageBadges from "../../MessageBadges";
import { useMemo } from "react";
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

function pluralizeCount(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function formatFollowAge(
  followedAt: Date,
  now: Date = new Date(),
): string {
  const diffMs = now.getTime() - followedAt.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) {
    return "less than a minute";
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) return pluralizeCount(totalMinutes, "minute");
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) return pluralizeCount(totalHours, "hour");
  const totalDays = Math.floor(totalHours / 24);
  if (totalDays < 30) return pluralizeCount(totalDays, "day");
  if (totalDays < 365) {
    return pluralizeCount(Math.floor(totalDays / 30), "month");
  }
  const years = Math.floor(totalDays / 365);
  const months = Math.floor((totalDays % 365) / 30);
  if (months === 0) return pluralizeCount(years, "year");
  return `${pluralizeCount(years, "year")}, ${pluralizeCount(months, "month")}`;
}

type FollowInfoState =
  | { status: "loading" }
  | { status: "owner" }
  | { status: "following"; followedAt: Date }
  | { status: "not_following" }
  | { status: "unavailable"; reason: string };

interface ChatterHistoryOverlayProps {
  author: string;
  channel: string;
  platform: Platform;
  authorAvatar?: string;
  onClose: () => void;
}

export default function ChatterHistoryOverlay({
  author,
  channel,
  platform,
  authorAvatar,
  onClose,
}: ChatterHistoryOverlayProps) {
  const {
    isModerator,
    isBroadcaster,
    isYouTubeModerator,
    onTimeoutUser,
    onBanUser,
    onWarnUser,
    onTimeoutYouTubeUser,
    onBanYouTubeUser,
  } = useModerationContext();
  const [history, setHistory] = useState<TwitchMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [followInfo, setFollowInfo] = useState<FollowInfoState>({
    status: "loading",
  });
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
    let mounted = true;
    setLoading(true);

    getUserHistory(author, channel, CHAT_HISTORY_MAX_AGE_HOURS, platform)
      .then((data) => {
        if (mounted) {
          setHistory(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error("Failed to load history:", err);
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [author, channel, platform]);

  useEffect(() => {
    if (!loading && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [loading, history]);

  // Find a valid user ID from history
  const [resolvedUserId, setResolvedUserId] = useState<string | undefined>(
    undefined,
  );

  useEffect(() => {
    if (loading) return;

    const idFromHistory = history.find(
      (m) => m.userId && m.userId !== "system",
    )?.userId;
    if (idFromHistory) {
      console.log(
        `[ChatterHistory] Found userId in history for ${author}: ${idFromHistory}`,
      );
      setResolvedUserId(idFromHistory);
      return;
    }

    if (platform === "twitch") {
      console.log(`[ChatterHistory] Resolving userId via API for ${author}...`);
      resolveBroadcasterId(author).then((id) => {
        if (id && (id !== author || /^\d+$/.test(id))) {
          console.log(
            `[ChatterHistory] Resolved userId via API for ${author}: ${id}`,
          );
          setResolvedUserId(id);
        } else {
          console.warn(
            `[ChatterHistory] Failed to resolve userId for ${author}`,
          );
        }
      });
    }
  }, [loading, history, author, platform]);

  const [channelOwnerId, setChannelOwnerId] = useState<string | undefined>(
    undefined,
  );

  useEffect(() => {
    if (platform !== "twitch" || !channel) {
      setChannelOwnerId(undefined);
      return;
    }
    let cancelled = false;
    setChannelOwnerId(undefined);
    resolveBroadcasterId(channel).then((id) => {
      if (cancelled) return;
      setChannelOwnerId(
        id && (id !== channel || /^\d+$/.test(id)) ? id : undefined,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [platform, channel]);

  const isChannelOwner =
    platform === "twitch" &&
    Boolean(
      resolvedUserId && channelOwnerId && resolvedUserId === channelOwnerId,
    );

  useEffect(() => {
    if (platform !== "twitch") return;
    if (isChannelOwner) {
      setFollowInfo({ status: "owner" });
      return;
    }
    if (!isModerator && !isBroadcaster) {
      setFollowInfo({
        status: "unavailable",
        reason:
          "Follow age requires broadcaster or moderator permission on this channel",
      });
      return;
    }
    if (loading) {
      setFollowInfo({ status: "loading" });
      return;
    }
    if (!channel) {
      setFollowInfo({
        status: "unavailable",
        reason: "No channel selected",
      });
      return;
    }
    if (!resolvedUserId) {
      setFollowInfo({
        status: "unavailable",
        reason: "Could not resolve user ID",
      });
      return;
    }
    let cancelled = false;
    setFollowInfo({ status: "loading" });
    getChannelFollowInfo(channel, resolvedUserId)
      .then((result) => {
        if (cancelled) return;
        if (result.status === "following") {
          setFollowInfo({ status: "following", followedAt: result.followedAt });
        } else if (result.status === "not_following") {
          setFollowInfo({ status: "not_following" });
        } else {
          setFollowInfo({ status: "unavailable", reason: result.reason });
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setFollowInfo({
          status: "unavailable",
          reason:
            error instanceof Error ? error.message : "Follow lookup failed",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [
    platform,
    channel,
    resolvedUserId,
    isChannelOwner,
    isModerator,
    isBroadcaster,
    loading,
  ]);

  const firstSeen = useMemo(() => {
    if (history.length === 0) return null;
    return history.reduce(
      (earliest, msg) =>
        msg.timestamp.getTime() < earliest.getTime() ? msg.timestamp : earliest,
      history[0].timestamp,
    );
  }, [history]);

  // For YouTube, prefer the channelId (UC...) from history, since we already
  // have it on every recorded message.
  const youtubeChannelId = useMemo(() => {
    if (platform !== "youtube") return undefined;
    for (let i = history.length - 1; i >= 0; i--) {
      const ch = (history[i] as any).authorChannelId;
      if (ch) return ch as string;
    }
    return undefined;
  }, [history, platform]);

  const isYouTube = platform === "youtube";
  const isTikTok = platform === "tiktok";
  const canModerate =
    !isTikTok && (isYouTube ? isYouTubeModerator : isModerator);
  const userId = isTikTok
    ? undefined
    : isYouTube
      ? youtubeChannelId
      : resolvedUserId;

  const mostRecentBadges = useMemo(() => {
    if (platform === "tiktok") return null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].badgeDetails || history[i].badges) {
        return {
          badgeDetails: history[i].badgeDetails,
          badges: history[i].badges,
        };
      }
    }
    return null;
  }, [history, platform]);

  const handleTimeout = (sec: number) => {
    console.log(
      `[ChatterHistory] Internal Timeout click: userId=${userId}, author=${author}, sec=${sec}`,
    );
    if (!userId) {
      console.error("[ChatterHistory] Cannot timeout: userId is missing");
      return;
    }
    if (isYouTube) {
      if (!onTimeoutYouTubeUser) {
        console.error(
          "[ChatterHistory] onTimeoutYouTubeUser handler is missing",
        );
        return;
      }
      onTimeoutYouTubeUser(userId, sec, author);
    } else {
      if (!onTimeoutUser) {
        console.error("[ChatterHistory] onTimeoutUser handler is missing");
        return;
      }
      onTimeoutUser(userId, sec, author);
    }
  };

  const handleBan = () => {
    console.log(
      `[ChatterHistory] Internal Ban click: userId=${userId}, author=${author}`,
    );
    if (!userId) {
      console.error("[ChatterHistory] Cannot ban: userId is missing");
      return;
    }
    if (isYouTube) {
      if (!onBanYouTubeUser) {
        console.error("[ChatterHistory] onBanYouTubeUser handler is missing");
        return;
      }
      onBanYouTubeUser(userId, author);
    } else {
      if (!onBanUser) {
        console.error("[ChatterHistory] onBanUser handler is missing");
        return;
      }
      onBanUser(userId, author);
    }
  };

  const handleWarn = () => {
    console.log(`[ChatterHistory] Internal Warn click: author=${author}`);
    if (isYouTube) return; // YouTube has no warn action
    if (!onWarnUser) {
      console.error("[ChatterHistory] onWarnUser handler is missing");
      return;
    }
    onWarnUser(author);
  };

  return (
    <div ref={overlayRef} className="chatter-history-overlay">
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
              <MessageBadges {...mostRecentBadges} />
              <span className="history-header-username">
                @{author.replace(/^@+/, "")}
              </span>
              {platform === "youtube" && (
                <FaYoutube
                  size={14}
                  className="history-platform-icon history-platform-icon--youtube"
                />
              )}
              {platform === "twitch" && (
                <FaTwitch
                  size={14}
                  className="history-platform-icon history-platform-icon--twitch"
                />
              )}
              {platform === "tiktok" && (
                <FaTiktok
                  size={13}
                  className="history-platform-icon history-platform-icon--tiktok"
                />
              )}
            </h2>
            <span className="history-header-subtitle">
              {platform === "twitch"
                ? "Twitch Chatter"
                : platform === "youtube"
                  ? "YouTube Chatter"
                  : "TikTok Chatter"}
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

      {(platform === "twitch" || firstSeen) && (
        <div className="history-user-info">
          {platform === "twitch" && followInfo.status === "loading" && (
            <span className="history-info-chip history-info-chip--muted">
              Checking follow age...
            </span>
          )}
          {platform === "twitch" && followInfo.status === "owner" && (
            <span className="history-info-chip">Channel owner</span>
          )}
          {platform === "twitch" && followInfo.status === "following" && (
            <>
              <span
                className="history-info-chip"
                title={`Followed since ${followInfo.followedAt.toLocaleString()}`}
              >
                <span className="history-info-label">Following for</span>{" "}
                {formatFollowAge(followInfo.followedAt)}
              </span>
              <span className="history-info-chip">
                <span className="history-info-label">Since</span>{" "}
                {followInfo.followedAt.toLocaleDateString([], {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </>
          )}
          {platform === "twitch" && followInfo.status === "not_following" && (
            <span className="history-info-chip">
              Not following this channel
            </span>
          )}
          {platform === "twitch" && followInfo.status === "unavailable" && (
            <span
              className="history-info-chip history-info-chip--muted"
              title={followInfo.reason}
            >
              Follow age unavailable
            </span>
          )}
          {firstSeen && (
            <span
              className="history-info-chip"
              title={`Earliest message in locally retained chat history (up to ${CHAT_HISTORY_MAX_AGE_HOURS} hours)`}
            >
              <span className="history-info-label">
                First seen (recent history)
              </span>{" "}
              {firstSeen.toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
      )}

      {canModerate && (platform === "twitch" || platform === "youtube") && (
        <div className="moderation-toolbar">
          <span className="mod-label">MOD:</span>

          <div className="mod-buttons-group">
            {isYouTube
              ? [
                  { label: "1m", sec: 60 },
                  { label: "5m", sec: 300 },
                  { label: "10m", sec: 600 },
                  { label: "1h", sec: 3600 },
                ].map((t) => (
                  <button
                    type="button"
                    key={t.label}
                    onClick={() => handleTimeout(t.sec)}
                    disabled={!userId}
                    className="mod-btn"
                  >
                    {t.label}
                  </button>
                ))
              : [
                  { label: "10m", sec: 600 },
                  { label: "1h", sec: 3600 },
                  { label: "24h", sec: 86400 },
                ].map((t) => (
                  <button
                    type="button"
                    key={t.label}
                    onClick={() => handleTimeout(t.sec)}
                    disabled={!userId}
                    className="mod-btn"
                  >
                    {t.label}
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

          {!isYouTube && (
            <button
              type="button"
              onClick={handleWarn}
              className="mod-btn mod-btn-warn"
            >
              <MdWarning size={14} /> Warn
            </button>
          )}
        </div>
      )}

      <div ref={scrollRef} className="history-list custom-scrollbar">
        {loading ? (
          <div className="history-empty-state">Loading session log...</div>
        ) : history.length === 0 ? (
          <div className="history-empty-state">
            No messages captured in this session.
          </div>
        ) : (
          history.map((msg, idx) => {
            const prev = idx > 0 ? history[idx - 1] : null;
            const showDay = !prev || !isSameDay(prev.timestamp, msg.timestamp);
            return (
              <React.Fragment key={msg.id}>
                {showDay && (
                  <div className="history-day-divider">
                    <span>{formatDayLabel(msg.timestamp)}</span>
                  </div>
                )}
                <div
                  className={`history-item ${idx % 2 !== 0 ? "history-item-alt" : ""} ${msg.isDeleted ? "history-item-deleted" : ""}`}
                >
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
                          __html: parseMessageWithEmotes(
                            msg.content,
                            msg.emotes,
                            {
                              gigantified: msg.isGigantifiedEmote,
                            },
                          ),
                        }}
                      />
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
      </div>

      <div className="history-footer">
        <span>Session logs (48h)</span>
        <span>{history.length} messages</span>
      </div>
    </div>
  );
}
