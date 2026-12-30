import { useCallback, useEffect, useState } from "react";
import type { PlatformSession } from "../../../lib/types";
import type { KickChannelInfo } from "../../../lib/kick";
import { kickTimeoutSecondsToMinutes } from "../../../lib/kick";
import type { KickMessage } from "../../../lib/kickTypes";
import type { ModModeTarget } from "../../../contexts/ModerationContext";
import {
  banKickUser,
  deleteKickMessage,
  timeoutKickUser,
  unbanKickUser,
} from "../../../lib/kickClient";

export interface UseKickModerationOptions {
  kickSession?: PlatformSession;
  kickChannel?: KickChannelInfo | null;
  kickMessages?: KickMessage[];
  modModeTarget?: ModModeTarget;
  setNotification: (
    notification: {
      message: string;
      type: "success" | "error" | "info";
      id?: number;
    } | null,
  ) => void;
  notificationIdRef: React.RefObject<number>;
  onLocalDelete: (messageId: string, moderatorName?: string) => void;
  onLocalUserMessagesDeleted: (
    userId: string,
    username?: string,
    moderatorName?: string,
  ) => void;
  onRecordModeration: (input: {
    type: "ban" | "timeout" | "untimeout";
    userId: string;
    username: string;
    durationMinutes?: number;
    moderatorName?: string;
  }) => void;
}

export interface UseKickModerationReturn {
  isKickModerator: boolean;
  isKickBroadcaster: boolean;
  kickModModeActive: boolean;
  handleKickDelete: (messageId: string) => Promise<void>;
  handleKickBan: (userId: string, displayName?: string) => Promise<void>;
  handleKickTimeout: (
    userId: string,
    seconds: number,
    displayName?: string,
  ) => Promise<void>;
  handleKickUntimeout: (userId: string, displayName?: string) => Promise<void>;
}

export function useKickModeration({
  kickSession,
  kickChannel,
  kickMessages = [],
  modModeTarget = "off",
  setNotification,
  notificationIdRef,
  onLocalDelete,
  onLocalUserMessagesDeleted,
  onRecordModeration,
}: UseKickModerationOptions): UseKickModerationReturn {
  const [isKickModerator, setIsKickModerator] = useState(false);
  const [isKickBroadcaster, setIsKickBroadcaster] = useState(false);

  const kickModModeActive =
    isKickModerator && (modModeTarget === "kick" || modModeTarget === "both");

  useEffect(() => {
    setIsKickModerator(false);
    setIsKickBroadcaster(false);
  }, [kickSession?.userId, kickChannel?.slug, kickChannel?.userId]);

  useEffect(() => {
    if (!kickSession || !kickChannel) {
      setIsKickModerator(false);
      setIsKickBroadcaster(false);
      return;
    }
    const username = (
      kickSession.username ||
      kickSession.displayName ||
      ""
    ).toLowerCase();
    const broadcaster =
      kickSession.userId === String(kickChannel.userId) ||
      (username !== "" &&
        (username === kickChannel.slug.toLowerCase() ||
          username === kickChannel.username.toLowerCase()));
    if (broadcaster) {
      setIsKickBroadcaster(true);
      setIsKickModerator(true);
      return;
    }
    const ownModMessage = kickMessages.some(
      (m) =>
        m.authorId &&
        m.authorId === kickSession.userId &&
        (m.authorIsModerator || m.authorIsOwner),
    );
    setIsKickBroadcaster(false);
    setIsKickModerator(ownModMessage);
  }, [kickSession, kickChannel, kickMessages]);

  const notify = useCallback(
    (message: string, type: "success" | "error" | "info") => {
      notificationIdRef.current += 1;
      setNotification({ message, type, id: notificationIdRef.current });
    },
    [notificationIdRef, setNotification],
  );

  const handleKickDelete = useCallback(
    async (messageId: string) => {
      if (!messageId) return;
      try {
        await deleteKickMessage(messageId);
        onLocalDelete(messageId, kickSession?.displayName || "You");
        notify("Message deleted", "success");
      } catch (err) {
        console.error("Failed to delete Kick message:", err);
        notify(
          err instanceof Error ? err.message : "Failed to delete message",
          "error",
        );
      }
    },
    [kickSession?.displayName, notify, onLocalDelete],
  );

  const handleKickBan = useCallback(
    async (userId: string, displayName?: string) => {
      if (!kickChannel) return;
      try {
        await banKickUser(kickChannel.userId, userId);
        const moderatorName = kickSession?.displayName || "You";
        onLocalUserMessagesDeleted(userId, displayName, moderatorName);
        onRecordModeration({
          type: "ban",
          userId,
          username: displayName || userId,
          moderatorName,
        });
        notify(`${displayName || userId} banned`, "success");
      } catch (err) {
        console.error("Failed to ban Kick user:", err);
        notify(
          err instanceof Error ? err.message : "Failed to ban user",
          "error",
        );
      }
    },
    [
      kickChannel,
      kickSession?.displayName,
      notify,
      onLocalUserMessagesDeleted,
      onRecordModeration,
    ],
  );

  const handleKickTimeout = useCallback(
    async (userId: string, seconds: number, displayName?: string) => {
      if (!kickChannel) return;
      const minutes = kickTimeoutSecondsToMinutes(seconds);
      try {
        await timeoutKickUser(kickChannel.userId, userId, minutes);
        const moderatorName = kickSession?.displayName || "You";
        onLocalUserMessagesDeleted(userId, displayName, moderatorName);
        onRecordModeration({
          type: "timeout",
          userId,
          username: displayName || userId,
          durationMinutes: minutes,
          moderatorName,
        });
        notify(
          `${displayName || userId} timed out for ${minutes} minute${minutes === 1 ? "" : "s"}`,
          "success",
        );
      } catch (err) {
        console.error("Failed to timeout Kick user:", err);
        notify(
          err instanceof Error ? err.message : "Failed to timeout user",
          "error",
        );
      }
    },
    [
      kickChannel,
      kickSession?.displayName,
      notify,
      onLocalUserMessagesDeleted,
      onRecordModeration,
    ],
  );

  const handleKickUntimeout = useCallback(
    async (userId: string, displayName?: string) => {
      if (!kickChannel) return;
      try {
        await unbanKickUser(kickChannel.userId, userId);
        onRecordModeration({
          type: "untimeout",
          userId,
          username: displayName || userId,
          moderatorName: kickSession?.displayName || "You",
        });
        notify(`Removed timeout/ban for ${displayName || userId}`, "success");
      } catch (err) {
        console.error("Failed to unban Kick user:", err);
        notify(
          err instanceof Error ? err.message : "Failed to remove timeout",
          "error",
        );
      }
    },
    [kickChannel, kickSession?.displayName, notify, onRecordModeration],
  );

  return {
    isKickModerator,
    isKickBroadcaster,
    kickModModeActive,
    handleKickDelete,
    handleKickBan,
    handleKickTimeout,
    handleKickUntimeout,
  };
}
