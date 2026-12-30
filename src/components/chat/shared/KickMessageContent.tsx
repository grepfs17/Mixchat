import React, { memo, useState } from "react";
import {
  getColorFromName,
  getReadableUsernameColor,
} from "../../../lib/chatColors";
import { kickProfileUrl } from "../../../lib/kickLinks";
import { parseKickMessageContent } from "../../../lib/emotes";
import { stripReplyMention } from "../../../lib/twitchReply";
import { isMobileDevice } from "../../../lib/device";
import { useModerationContext } from "../../../contexts/ModerationContext";
import MessageBadges from "../../MessageBadges";
import TwitchEventIcon, { EVENT_CONFIG } from "../../TwitchEventIcon";
import { MessageModActions } from "./MessageModActions";
import { PlatformTag } from "../unified/PlatformTag";
import type { KickMessage } from "../../../lib/kickTypes";

export interface KickMessageContentProps {
  msg: KickMessage;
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
  onOpenTimeout?: (userId: string, username: string) => void;
  onScrollToMessage?: (id: string) => void;
  showFirstMessage?: boolean;
}

function formatTimestamp(timestamp: Date | string) {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function firstMessageStyle(show: boolean): React.CSSProperties | undefined {
  if (!show) return undefined;
  const cfg = EVENT_CONFIG["first-message-on-stream"];
  return {
    "--event-color": cfg.color,
    "--event-bg": cfg.bg,
  } as React.CSSProperties;
}

function isSystemKickMessage(msg: KickMessage): boolean {
  return (
    msg.author === "System" ||
    Boolean(msg.messageType && msg.messageType !== "chat")
  );
}

interface KickModerationVisibility {
  isUnmoderatable: boolean;
  showModStrip: boolean;
  forceVisible: boolean;
}

function getKickModerationVisibility(
  msg: KickMessage,
  context: {
    isKickModerator?: boolean;
    isKickBroadcaster?: boolean;
    kickModModeActive?: boolean;
    compactActions: boolean;
    keepModActionsVisible?: boolean;
  },
): KickModerationVisibility {
  const isSystemMessage = isSystemKickMessage(msg);
  const isUnmoderatable = Boolean(
    msg.isCurrentUser ||
    msg.authorIsOwner ||
    (msg.authorIsModerator && !context.isKickBroadcaster),
  );
  const isMobile = isMobileDevice();
  const showModeration = Boolean(
    context.isKickModerator &&
    (context.kickModModeActive || context.keepModActionsVisible) &&
    (!context.compactActions ||
      context.keepModActionsVisible ||
      (isMobile && context.kickModModeActive)),
  );
  const showModStrip = Boolean(
    showModeration && (!isSystemMessage || msg.targetUserId),
  );
  return {
    isUnmoderatable,
    showModStrip,
    forceVisible: Boolean(
      isMobile && context.kickModModeActive && showModStrip,
    ),
  };
}

function getKickAuthorColor(msg: KickMessage): string {
  return getReadableUsernameColor(
    msg.authorColor || getColorFromName(msg.author),
  );
}

function KickReplyInfo({
  msg,
  onScrollToMessage,
}: {
  msg: KickMessage;
  onScrollToMessage?: (id: string) => void;
}) {
  if (!msg.replyTo) return null;
  const content = stripReplyMention(msg.replyTo.content, msg.replyTo.author);
  return (
    <button
      type="button"
      className="reply-info reply-info-clickable"
      onClick={() => onScrollToMessage?.(msg.replyTo!.id)}
      title="Jump to original message"
    >
      <span className="reply-info-label">
        <span>
          response to <span>&nbsp;</span>
        </span>
        <span className="reply-author">@{msg.replyTo.author}:</span>
        {content && (
          <span
            className="reply-target-content"
            dangerouslySetInnerHTML={{
              __html: parseKickMessageContent(content),
            }}
          />
        )}
      </span>
    </button>
  );
}

function KickMessageHead({
  msg,
  showPlatformTag,
  authorColor,
  onUsernameClick,
}: {
  msg: KickMessage;
  showPlatformTag: boolean;
  authorColor: string;
  onUsernameClick?: KickMessageContentProps["onUsernameClick"];
}) {
  const isSystem = isSystemKickMessage(msg);
  const authorStyle = {
    "--author-color": authorColor,
  } as React.CSSProperties;

  return (
    <>
      {showPlatformTag && <PlatformTag source="kick" />}
      <MessageBadges badgeDetails={msg.badgeDetails} badges={msg.badges} lazy />
      {isSystem ? (
        <span className="author" style={authorStyle}>
          {msg.author}
        </span>
      ) : (
        <a
          href={kickProfileUrl(msg.authorSlug || msg.author)}
          target="_blank"
          rel="noopener noreferrer"
          className={`author author-link${msg.isCurrentUser ? " self" : ""}`}
          style={authorStyle}
          onClick={(e) => onUsernameClick?.(e, msg.author, msg.authorAvatar)}
        >
          {msg.author}
        </a>
      )}
      <span className="message-separator">:</span>
    </>
  );
}

function KickMessageBody({
  msg,
  deletedRevealed,
  onReveal,
}: {
  msg: KickMessage;
  deletedRevealed: boolean;
  onReveal: () => void;
}) {
  if (msg.isDeleted && !deletedRevealed) {
    return (
      <button
        type="button"
        className="message-text deleted-clickable"
        onClick={onReveal}
      >
        click to see the deleted message
      </button>
    );
  }
  return (
    <span
      className="message-text"
      dangerouslySetInnerHTML={{
        __html: parseKickMessageContent(msg.content),
      }}
    />
  );
}

function KickUndoAction({
  msg,
  forceVisible,
}: {
  msg: KickMessage;
  forceVisible: boolean;
}) {
  const { onUntimeoutKickUser } = useModerationContext();
  if (!msg.targetUserId) return null;
  return (
    <div
      className={`message-actions${forceVisible ? " message-actions--mod-active" : ""}`}
    >
      <button
        type="button"
        onClick={() =>
          onUntimeoutKickUser?.(msg.targetUserId!, msg.targetUsername)
        }
        className="action-button mod-action"
        title="Undo moderation action"
      >
        Undo
      </button>
    </div>
  );
}

function KickModerationActions({
  msg,
  isUnmoderatable,
  forceVisible,
  onDeleteMessage,
  onBanUser,
  onTimeoutUser,
  onOpenTimeout,
}: {
  msg: KickMessage;
  isUnmoderatable: boolean;
  forceVisible: boolean;
  onDeleteMessage?: (messageId: string) => void;
  onBanUser?: (userId: string, displayName?: string) => void;
  onTimeoutUser?: (
    userId: string,
    seconds: number,
    displayName?: string,
  ) => void;
  onOpenTimeout?: (userId: string, username: string) => void;
}) {
  const {
    doubleClickConfirmModActions,
    isKickModerator,
    kickModModeActive,
    keepModActionsVisible,
  } = useModerationContext();

  const isUndoable = Boolean(
    isKickModerator &&
    (kickModModeActive || keepModActionsVisible) &&
    (msg.messageType === "ban" || msg.messageType === "timeout") &&
    msg.targetUserId,
  );
  if (isUndoable) {
    return <KickUndoAction msg={msg} forceVisible={forceVisible} />;
  }

  const userId = msg.userId || msg.authorId || "";
  const handleTimeout = (e: React.MouseEvent) => {
    if (onOpenTimeout && userId) {
      onOpenTimeout(userId, msg.author);
    } else {
      onTimeoutUser?.(userId, 300, msg.author);
    }
    e?.preventDefault?.();
  };

  return (
    <MessageModActions
      onDelete={() => onDeleteMessage?.(msg.id)}
      onTimeout={handleTimeout}
      onBan={() => onBanUser?.(userId, msg.author)}
      showUserActions={!isUnmoderatable}
      doubleClickConfirm={doubleClickConfirmModActions}
      forceVisible={forceVisible}
    />
  );
}

function KickSystemMessageRow({
  msg,
  parityClass,
  modActions,
  modActionsFirst,
  showPlatformTag,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
}: {
  msg: KickMessage;
  parityClass: string;
  modActions: React.ReactNode;
  modActionsFirst?: boolean;
  showPlatformTag: boolean;
  onTouchStart?: () => void;
  onTouchEnd?: () => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      className={`message ${msg.messageType || "notice"} ${parityClass}${msg.optimistic ? " yt-optimistic" : ""}`}
      data-message-id={msg.id}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      onContextMenu={onContextMenu}
    >
      <TwitchEventIcon
        messageType={
          msg.messageType && msg.messageType !== "chat"
            ? msg.messageType
            : undefined
        }
      />
      <div className="message-single-line">
        {modActionsFirst && modActions}
        <span className="timestamp">{formatTimestamp(msg.timestamp)}</span>
        <div className="message-flow">
          {showPlatformTag && <PlatformTag source="kick" />}
          <span className="message-text">{msg.content}</span>
        </div>
        {!modActionsFirst && modActions}
      </div>
    </div>
  );
}

function KickChatMessageRow({
  msg,
  parityClass,
  authorColor,
  showPlatformTag,
  showFirstMessage,
  deletedRevealed,
  onReveal,
  modActions,
  modActionsFirst,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
  onUsernameClick,
  onScrollToMessage,
}: {
  msg: KickMessage;
  parityClass: string;
  authorColor: string;
  showPlatformTag: boolean;
  showFirstMessage: boolean;
  deletedRevealed: boolean;
  onReveal: () => void;
  modActions: React.ReactNode;
  modActionsFirst?: boolean;
  onTouchStart?: () => void;
  onTouchEnd?: () => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onUsernameClick?: KickMessageContentProps["onUsernameClick"];
  onScrollToMessage?: KickMessageContentProps["onScrollToMessage"];
}) {
  const classes = [
    "message",
    msg.optimistic ? "yt-optimistic" : "",
    msg.isDeleted ? "deleted" : "",
    showFirstMessage ? "first-message" : "",
    parityClass,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={classes}
      data-message-id={msg.id}
      style={firstMessageStyle(showFirstMessage)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      onContextMenu={onContextMenu}
    >
      {showFirstMessage && (
        <div
          className="kick-event-label"
          style={{ color: EVENT_CONFIG["first-message-on-stream"].color }}
        >
          {EVENT_CONFIG["first-message-on-stream"].title}
        </div>
      )}
      <KickReplyInfo msg={msg} onScrollToMessage={onScrollToMessage} />
      <div className="message-single-line">
        {modActionsFirst && modActions}
        <span className="timestamp">{formatTimestamp(msg.timestamp)}</span>
        <div className="message-flow">
          <KickMessageHead
            msg={msg}
            showPlatformTag={showPlatformTag}
            authorColor={authorColor}
            onUsernameClick={onUsernameClick}
          />
          <KickMessageBody
            msg={msg}
            deletedRevealed={deletedRevealed}
            onReveal={onReveal}
          />
        </div>
        {!modActionsFirst && modActions}
      </div>
      {msg.isDeleted && (
        <div className="deleted-notice">
          {msg.moderatorName
            ? `Deleted by ${msg.moderatorName}`
            : "Deleted by a moderator"}
        </div>
      )}
    </div>
  );
}

function KickMessageContentBase({
  msg,
  index = 0,
  showPlatformTag = false,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
  onUsernameClick,
  onOpenTimeout,
  onScrollToMessage,
  showFirstMessage = false,
}: KickMessageContentProps) {
  const moderation = useModerationContext();
  const [deletedRevealed, setDeletedRevealed] = useState(false);
  const parityClass = index % 2 === 0 ? "even" : "odd";
  const visibility = getKickModerationVisibility(msg, moderation);

  const handleCtx = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onContextMenu?.(e);
  };

  const modActions = visibility.showModStrip ? (
    <KickModerationActions
      msg={msg}
      isUnmoderatable={visibility.isUnmoderatable}
      forceVisible={visibility.forceVisible}
      onDeleteMessage={moderation.onDeleteKickMessage}
      onBanUser={moderation.onBanKickUser}
      onTimeoutUser={moderation.onTimeoutKickUser}
      onOpenTimeout={onOpenTimeout}
    />
  ) : null;

  if (isSystemKickMessage(msg)) {
    return (
      <KickSystemMessageRow
        msg={msg}
        parityClass={parityClass}
        modActions={modActions}
        modActionsFirst={moderation.modActionsFirst}
        showPlatformTag={showPlatformTag}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchMove={onTouchMove}
        onContextMenu={handleCtx}
      />
    );
  }

  return (
    <KickChatMessageRow
      msg={msg}
      parityClass={parityClass}
      authorColor={getKickAuthorColor(msg)}
      showPlatformTag={showPlatformTag}
      showFirstMessage={showFirstMessage}
      deletedRevealed={deletedRevealed}
      onReveal={() => setDeletedRevealed(true)}
      modActions={modActions}
      modActionsFirst={moderation.modActionsFirst}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      onContextMenu={handleCtx}
      onUsernameClick={onUsernameClick}
      onScrollToMessage={onScrollToMessage}
    />
  );
}

export const KickMessageContent = memo(KickMessageContentBase);
