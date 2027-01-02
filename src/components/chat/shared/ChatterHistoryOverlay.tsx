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

const TWITCH_TIMEOUT_OPTIONS = [
  { label: "10m", sec: 600 },
  { label: "1h", sec: 3600 },
  { label: "24h", sec: 86400 },
];

const YOUTUBE_TIMEOUT_OPTIONS = [
  { label: "1m", sec: 60 },
  { label: "5m", sec: 300 },
  { label: "10m", sec: 600 },
  { label: "1h", sec: 3600 },
];

function getFollowPrecondition({
  isChannelOwner,
  ownerResolved,
  canLookup,
  loading,
  channel,
  resolvedUserId,
}: {
  isChannelOwner: boolean;
  ownerResolved: boolean;
  canLookup: boolean;
  loading: boolean;
  channel: string;
  resolvedUserId?: string;
}): FollowInfoState | null {
  if (isChannelOwner) return { status: "owner" };
  if (!ownerResolved) return { status: "loading" };
  if (!canLookup) {
    return {
      status: "unavailable",
      reason:
        "Follow age requires broadcaster or moderator permission on this channel",
    };
  }
  if (loading) return { status: "loading" };
  if (!channel) {
    return { status: "unavailable", reason: "No channel selected" };
  }
  if (!resolvedUserId) {
    return { status: "unavailable", reason: "Could not resolve user ID" };
  }
  return null;
}

function toFollowInfoState(
  result: Awaited<ReturnType<typeof getChannelFollowInfo>>,
): FollowInfoState {
  if (result.status === "following") {
    return { status: "following", followedAt: result.followedAt };
  }
  if (result.status === "not_following") return { status: "not_following" };
  return { status: "unavailable", reason: result.reason };
}

function getFirstSeen(history: TwitchMessage[]): Date | null {
  if (history.length === 0) return null;
  return history.reduce(
    (earliest, msg) =>
      msg.timestamp.getTime() < earliest.getTime() ? msg.timestamp : earliest,
    history[0].timestamp,
  );
}

function getYoutubeChannelId(
  history: TwitchMessage[],
  platform: Platform,
): string | undefined {
  if (platform !== "youtube") return undefined;
  // History is oldest-first, so scan backwards for the most recent message.
  for (let i = history.length - 1; i >= 0; i--) {
    const ch = (history[i] as { authorChannelId?: string }).authorChannelId;
    if (ch) return ch;
  }
  return undefined;
}

function getMostRecentBadges(history: TwitchMessage[], platform: Platform) {
  if (platform === "tiktok") return null;
  // History is oldest-first, so scan backwards for the most recent badges.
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

function resolveChatterUserId({
  isTikTok,
  isYouTube,
  youtubeChannelId,
  resolvedUserId,
}: {
  isTikTok: boolean;
  isYouTube: boolean;
  youtubeChannelId?: string;
  resolvedUserId?: string;
}): string | undefined {
  if (isTikTok) return undefined;
  return isYouTube ? youtubeChannelId : resolvedUserId;
}

const EMPTY_HISTORY: TwitchMessage[] = [];

function timeoutChatter({
  sec,
  userId,
  author,
  isYouTube,
  onTimeoutUser,
  onTimeoutYouTubeUser,
}: {
  sec: number;
  userId?: string;
  author: string;
  isYouTube: boolean;
  onTimeoutUser?: (userId: string, seconds: number, author: string) => void;
  onTimeoutYouTubeUser?: (
    userId: string,
    seconds: number,
    author: string,
  ) => void;
}): void {
  if (!userId) {
    console.error("[ChatterHistory] Cannot timeout: userId is missing");
    return;
  }
  if (isYouTube) {
    if (!onTimeoutYouTubeUser) {
      console.error("[ChatterHistory] onTimeoutYouTubeUser handler is missing");
      return;
    }
    onTimeoutYouTubeUser(userId, sec, author);
    return;
  }
  if (!onTimeoutUser) {
    console.error("[ChatterHistory] onTimeoutUser handler is missing");
    return;
  }
  onTimeoutUser(userId, sec, author);
}

function banChatter({
  userId,
  author,
  isYouTube,
  onBanUser,
  onBanYouTubeUser,
}: {
  userId?: string;
  author: string;
  isYouTube: boolean;
  onBanUser?: (userId: string, author: string) => void;
  onBanYouTubeUser?: (userId: string, author: string) => void;
}): void {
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
    return;
  }
  if (!onBanUser) {
    console.error("[ChatterHistory] onBanUser handler is missing");
    return;
  }
  onBanUser(userId, author);
}

function warnChatter({
  author,
  isYouTube,
  onWarnUser,
}: {
  author: string;
  isYouTube: boolean;
  onWarnUser?: (author: string) => void;
}): void {
  if (isYouTube) return;
  if (!onWarnUser) {
    console.error("[ChatterHistory] onWarnUser handler is missing");
    return;
  }
  onWarnUser(author);
}

function useChatterHistory(
  author: string,
  channel: string,
  platform: Platform,
) {
  const key = `${platform}:${channel}:${author}`;
  const [snapshot, setSnapshot] = useState<{
    key: string;
    history: TwitchMessage[];
    loading: boolean;
  }>({ key, history: EMPTY_HISTORY, loading: true });

  useEffect(() => {
    let mounted = true;
    setSnapshot({ key, history: EMPTY_HISTORY, loading: true });

    getUserHistory(author, channel, CHAT_HISTORY_MAX_AGE_HOURS, platform)
      .then((data) => {
        if (mounted) setSnapshot({ key, history: data, loading: false });
      })
      .catch((err) => {
        console.error("Failed to load history:", err);
        if (mounted) {
          setSnapshot({ key, history: EMPTY_HISTORY, loading: false });
        }
      });

    return () => {
      mounted = false;
    };
  }, [key, author, channel, platform]);

  if (snapshot.key !== key) {
    return { history: EMPTY_HISTORY, loading: true };
  }
  return { history: snapshot.history, loading: snapshot.loading };
}

function useResolvedChatterUserId({
  history,
  loading,
  author,
  platform,
}: {
  history: TwitchMessage[];
  loading: boolean;
  author: string;
  platform: Platform;
}): string | undefined {
  const key = `${platform}:${author}`;
  const [snapshot, setSnapshot] = useState<{
    key: string;
    userId?: string;
  }>({ key, userId: undefined });

  useEffect(() => {
    if (loading) return;
    let cancelled = false;

    const resolve = async () => {
      const idFromHistory = history.find(
        (m) => m.userId && m.userId !== "system",
      )?.userId;
      if (idFromHistory) {
        if (!cancelled) setSnapshot({ key, userId: idFromHistory });
        return;
      }
      if (platform !== "twitch") {
        if (!cancelled) setSnapshot({ key, userId: undefined });
        return;
      }
      const id = await resolveBroadcasterId(author);
      if (cancelled) return;
      setSnapshot({
        key,
        userId: id && (id !== author || /^\d+$/.test(id)) ? id : undefined,
      });
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [key, loading, history, author, platform]);

  return snapshot.key === key ? snapshot.userId : undefined;
}

function useChannelOwner(
  platform: Platform,
  channel: string,
): { ownerId?: string; loading: boolean } {
  const key = `${platform}:${channel}`;
  const needsLookup = platform === "twitch" && Boolean(channel);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    ownerId?: string;
    loading: boolean;
  }>({ key, ownerId: undefined, loading: needsLookup });

  useEffect(() => {
    if (platform !== "twitch" || !channel) {
      setSnapshot({ key, ownerId: undefined, loading: false });
      return;
    }
    let cancelled = false;
    setSnapshot({ key, ownerId: undefined, loading: true });
    resolveBroadcasterId(channel).then((id) => {
      if (cancelled) return;
      setSnapshot({
        key,
        ownerId: id && (id !== channel || /^\d+$/.test(id)) ? id : undefined,
        loading: false,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [key, platform, channel]);

  if (snapshot.key !== key) {
    return { ownerId: undefined, loading: needsLookup };
  }
  return { ownerId: snapshot.ownerId, loading: snapshot.loading };
}

function useChatterFollowInfo({
  platform,
  channel,
  resolvedUserId,
  isChannelOwner,
  ownerResolved,
  canLookup,
  loading,
}: {
  platform: Platform;
  channel: string;
  resolvedUserId?: string;
  isChannelOwner: boolean;
  ownerResolved: boolean;
  canLookup: boolean;
  loading: boolean;
}): FollowInfoState {
  const [followInfo, setFollowInfo] = useState<FollowInfoState>({
    status: "loading",
  });

  useEffect(() => {
    if (platform !== "twitch") return;
    const immediate = getFollowPrecondition({
      isChannelOwner,
      ownerResolved,
      canLookup,
      loading,
      channel,
      resolvedUserId,
    });
    if (immediate) {
      setFollowInfo(immediate);
      return;
    }
    if (!channel || !resolvedUserId) return;
    let cancelled = false;
    setFollowInfo({ status: "loading" });
    getChannelFollowInfo(channel, resolvedUserId)
      .then((result) => {
        if (!cancelled) setFollowInfo(toFollowInfoState(result));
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
    ownerResolved,
    canLookup,
    loading,
  ]);

  return followInfo;
}

function useHistoryScroll(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  loading: boolean,
  history: TwitchMessage[],
) {
  useEffect(() => {
    if (!loading && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [loading, history, scrollRef]);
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
  mostRecentBadges: ReturnType<typeof getMostRecentBadges>;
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
  );
}

function HistoryInfoChips({
  platform,
  followInfo,
  firstSeen,
}: {
  platform: Platform;
  followInfo: FollowInfoState;
  firstSeen: Date | null;
}) {
  if (platform !== "twitch" && !firstSeen) return null;
  return (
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
        <span className="history-info-chip">Not following this channel</span>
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
  );
}

function ModerationToolbar({
  isYouTube,
  userId,
  onTimeout,
  onBan,
  onWarn,
}: {
  isYouTube: boolean;
  userId?: string;
  onTimeout: (sec: number) => void;
  onBan: () => void;
  onWarn: () => void;
}) {
  const timeoutOptions = isYouTube
    ? YOUTUBE_TIMEOUT_OPTIONS
    : TWITCH_TIMEOUT_OPTIONS;
  return (
    <div className="moderation-toolbar">
      <span className="mod-label">MOD:</span>

      <div className="mod-buttons-group">
        {timeoutOptions.map((t) => (
          <button
            type="button"
            key={t.label}
            onClick={() => onTimeout(t.sec)}
            disabled={!userId}
            className="mod-btn"
          >
            {t.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onBan}
        disabled={!userId}
        className="mod-btn mod-btn-ban"
      >
        <MdBlock size={14} /> Ban
      </button>

      {!isYouTube && (
        <button type="button" onClick={onWarn} className="mod-btn mod-btn-warn">
          <MdWarning size={14} /> Warn
        </button>
      )}
    </div>
  );
}

function HistoryMessageItem({
  msg,
  index,
  platform,
  showDay,
}: {
  msg: TwitchMessage;
  index: number;
  platform: Platform;
  showDay: boolean;
}) {
  return (
    <React.Fragment>
      {showDay && (
        <div className="history-day-divider">
          <span>{formatDayLabel(msg.timestamp)}</span>
        </div>
      )}
      <div
        className={`history-item ${index % 2 !== 0 ? "history-item-alt" : ""} ${msg.isDeleted ? "history-item-deleted" : ""}`}
      >
        <div className="history-item-content">
          <span className="history-item-timestamp">
            {msg.timestamp.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <div className="history-item-text-container">
            {platform !== "tiktok" && (msg.badgeDetails || msg.badges) && (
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
                __html: parseMessageWithEmotes(msg.content, msg.emotes, {
                  gigantified: msg.isGigantifiedEmote,
                }),
              }}
            />
          </div>
        </div>
      </div>
    </React.Fragment>
  );
}

function HistoryMessageList({
  loading,
  history,
  platform,
  scrollRef,
}: {
  loading: boolean;
  history: TwitchMessage[];
  platform: Platform;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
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
            <HistoryMessageItem
              key={msg.id}
              msg={msg}
              index={idx}
              platform={platform}
              showDay={showDay}
            />
          );
        })
      )}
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
  const { history, loading } = useChatterHistory(author, channel, platform);
  const resolvedUserId = useResolvedChatterUserId({
    history,
    loading,
    author,
    platform,
  });
  const { ownerId: channelOwnerId, loading: ownerLoading } = useChannelOwner(
    platform,
    channel,
  );
  const isChannelOwner =
    platform === "twitch" &&
    Boolean(
      resolvedUserId && channelOwnerId && resolvedUserId === channelOwnerId,
    );
  const isYouTube = platform === "youtube";
  const isTikTok = platform === "tiktok";
  const canModerate =
    !isTikTok && (isYouTube ? isYouTubeModerator : isModerator);
  const followInfo = useChatterFollowInfo({
    platform,
    channel,
    resolvedUserId,
    isChannelOwner,
    ownerResolved: !ownerLoading,
    canLookup: Boolean(isModerator || isBroadcaster),
    loading,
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

  useHistoryScroll(scrollRef, loading, history);

  const firstSeen = useMemo(() => getFirstSeen(history), [history]);

  // For YouTube, prefer the channelId (UC...) from history, since we already
  // have it on every recorded message.
  const youtubeChannelId = useMemo(
    () => getYoutubeChannelId(history, platform),
    [history, platform],
  );
  const userId = resolveChatterUserId({
    isTikTok,
    isYouTube,
    youtubeChannelId,
    resolvedUserId,
  });
  const mostRecentBadges = useMemo(
    () => getMostRecentBadges(history, platform),
    [history, platform],
  );

  const handleTimeout = (sec: number) =>
    timeoutChatter({
      sec,
      userId,
      author,
      isYouTube,
      onTimeoutUser,
      onTimeoutYouTubeUser,
    });
  const handleBan = () =>
    banChatter({ userId, author, isYouTube, onBanUser, onBanYouTubeUser });
  const handleWarn = () => warnChatter({ author, isYouTube, onWarnUser });

  return (
    <div ref={overlayRef} className="chatter-history-overlay">
      <HistoryHeader
        author={author}
        authorAvatar={authorAvatar}
        platform={platform}
        mostRecentBadges={mostRecentBadges}
        onClose={onClose}
      />
      <HistoryInfoChips
        platform={platform}
        followInfo={followInfo}
        firstSeen={firstSeen}
      />
      {canModerate && (platform === "twitch" || platform === "youtube") && (
        <ModerationToolbar
          isYouTube={isYouTube}
          userId={userId}
          onTimeout={handleTimeout}
          onBan={handleBan}
          onWarn={handleWarn}
        />
      )}
      <HistoryMessageList
        loading={loading}
        history={history}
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
