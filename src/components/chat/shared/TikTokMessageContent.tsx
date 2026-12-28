import { FaShieldAlt } from "react-icons/fa";
import {
  getColorFromName,
  getReadableUsernameColor,
} from "../../../lib/chatColors";
import YTMessageParts from "../../YTMessageParts";
import { PlatformTag } from "../unified/PlatformTag";
import { EVENT_CONFIG } from "../../TwitchEventIcon";
import type { TikTokMessage } from "../unified/types";

export interface TikTokMessageContentProps {
  msg: TikTokMessage;
  index?: number;
  showPlatformTag?: boolean;
  variant?: "unified" | "standalone";
  onTouchStart?: () => void;
  onTouchEnd?: () => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  showFirstMessage?: boolean;
}

type TikTokEventConfig = { label: string; color: string; bg: string };

const TT_EVENT_CONFIG: Record<string, TikTokEventConfig> = {
  gift: {
    label: "TIKTOK GIFT",
    color: "#fe2c55",
    bg: "rgba(254, 44, 85, 0.15)",
  },
  superfan: {
    label: "SUPER FAN",
    color: "#fbbf24",
    bg: "rgba(251, 191, 36, 0.15)",
  },
  subscription: {
    label: "SUBSCRIPTION",
    color: "#0f9d58",
    bg: "rgba(15, 157, 88, 0.15)",
  },
};

const STREAM_FIRST = EVENT_CONFIG["first-message-on-stream"];

function firstMessageMarkProps(show: boolean): {
  className: string;
  style?: React.CSSProperties;
} {
  if (!show) return { className: "" };
  return {
    className: " first-message",
    style: {
      "--event-color": STREAM_FIRST.color,
      "--event-bg": STREAM_FIRST.bg,
    } as React.CSSProperties,
  };
}

function formatTimestamp(timestamp: Date | string) {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function TikTokBadges({
  msg,
  isMod,
}: {
  msg: TikTokMessage;
  isMod: boolean;
}) {
  if (!isMod && (!msg.badges || msg.badges.length === 0)) return null;
  return (
    <span className="tt-badges">
      {isMod && (
        <FaShieldAlt className="yt-mod-shield" title="Moderator" />
      )}
      {msg.badges?.map((badge) => (
        <span key={badge} className="tt-badge" title={badge}>
          {badge}
        </span>
      ))}
    </span>
  );
}

function TikTokMessageHead({
  msg,
  showPlatformTag,
  isMod,
  authorColor,
  onUsernameClick,
}: {
  msg: TikTokMessage;
  showPlatformTag: boolean;
  isMod: boolean;
  authorColor: string;
  onUsernameClick?: TikTokMessageContentProps["onUsernameClick"];
}) {
  return (
    <>
      {showPlatformTag && <PlatformTag source="tiktok" />}
      <TikTokBadges msg={msg} isMod={isMod} />
      <button
        type="button"
        className="author"
        style={{ "--author-color": authorColor } as React.CSSProperties}
        onClick={(e) => {
          e.stopPropagation();
          onUsernameClick?.(e, msg.author);
        }}
      >
        {msg.author}
      </button>
      <span className="message-separator">:</span>
    </>
  );
}

function TikTokEventBody({
  msg,
  variant,
}: {
  msg: TikTokMessage;
  variant: "unified" | "standalone";
}) {
  const diamondTotal = msg.diamondTotal ?? 0;
  return (
    <>
      {msg.messageType === "gift" && diamondTotal > 0 && (
        <span className="tt-event-amount">[{diamondTotal} diamonds]</span>
      )}
      <YTMessageParts parts={msg.parts} variant={variant} />
    </>
  );
}

export function TikTokMessageContent({
  msg,
  index = 0,
  showPlatformTag = false,
  variant = "unified",
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
  onUsernameClick,
  showFirstMessage = false,
}: TikTokMessageContentProps) {
  const config = msg.messageType
    ? TT_EVENT_CONFIG[msg.messageType] ?? null
    : null;
  const parityClass = index % 2 === 0 ? "even" : "odd";
  const isMod = Boolean(msg.authorIsModerator);

  if (config) {
    return (
      <div
        className={`message tt-event ${parityClass}`}
        style={
          {
            "--event-color": config.color,
            "--event-bg": config.bg,
          } as React.CSSProperties
        }
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchMove={onTouchMove}
        onContextMenu={onContextMenu}
      >
        <div className="tt-event-label" style={{ color: config.color }}>
          {config.label}
        </div>
        <div className="message-single-line">
          <span className="timestamp">{formatTimestamp(msg.timestamp)}</span>
          <div className="message-flow">
            <TikTokMessageHead
              msg={msg}
              showPlatformTag={showPlatformTag}
              isMod={isMod}
              authorColor={config.color}
              onUsernameClick={onUsernameClick}
            />
            <span className="message-text">
              <TikTokEventBody msg={msg} variant={variant} />
            </span>
          </div>
        </div>
      </div>
    );
  }

  const firstMark = firstMessageMarkProps(showFirstMessage);
  return (
    <div
      className={`message${msg.optimistic ? " yt-optimistic" : ""}${msg.isDeleted ? " deleted" : ""}${firstMark.className} ${parityClass}`}
      style={firstMark.style}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      onContextMenu={onContextMenu}
    >
      {showFirstMessage && (
        <div className="tt-event-label" style={{ color: STREAM_FIRST.color }}>
          {STREAM_FIRST.title}
        </div>
      )}
      <div className="message-single-line">
        <span className="timestamp">{formatTimestamp(msg.timestamp)}</span>
        <div className="message-flow">
          <TikTokMessageHead
            msg={msg}
            showPlatformTag={showPlatformTag}
            isMod={isMod}
            authorColor={getReadableUsernameColor(getColorFromName(msg.author))}
            onUsernameClick={onUsernameClick}
          />
          <span className="message-text">
            <YTMessageParts parts={msg.parts} variant={variant} />
          </span>
        </div>
      </div>
    </div>
  );
}
