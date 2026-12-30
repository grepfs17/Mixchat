import { useCallback, useRef, useState } from "react";
import type {
  KickMessage,
  KickOptimisticMessage,
} from "../../../lib/kickTypes";
import {
  createKickSystemMessage,
  getUnmatchedKickOptimistic,
} from "../../../lib/kickTypes";
import type { KickModerationEvent } from "../../../lib/kick";
import type { PlatformSession, TwitchMessage } from "../../../lib/types";
import { getMaxDisplayedMessages } from "../../../lib/types";
import { saveMessage } from "../../../lib/chatHistoryStorage";

export interface UseKickSyncOptions {
  linkedKickSlug?: string | null;
  selectedTwitchChannelName?: string;
  kickSession?: PlatformSession;
  unifyChatEnabled?: boolean;
  unifiedChatRef?: React.RefObject<{ scrollToBottom: () => void } | null>;
  showDeletedMessages?: boolean;
}

export interface UseKickSyncReturn {
  kickSlug: string | null;
  showKickSection: boolean;
  kickMessages: KickMessage[];
  kickOptimisticMessages: KickOptimisticMessage[];
  setShowKickSection: (v: boolean) => void;
  handleKickHistory: (msgs: KickMessage[]) => void;
  handleKickMessage: (msg: KickMessage) => void;
  handleKickMessageDeleted: (id: string, moderatorName?: string) => void;
  handleKickUserBanned: (event: KickModerationEvent) => void;
  handleKickOptimisticMessage: (id: string, text: string) => void;
  handleKickOptimisticFailed: (id: string) => void;
  recordKickModeration: (input: {
    type: "ban" | "timeout" | "untimeout";
    userId: string;
    username: string;
    durationMinutes?: number;
    moderatorName?: string;
  }) => void;
  markKickMessageDeleted: (id: string, moderatorName?: string) => void;
  markKickUserMessagesDeleted: (
    userId: string,
    username?: string,
    moderatorName?: string,
  ) => void;
}

function persist(msg: KickMessage, channel: string | undefined): void {
  if (!channel) return;
  saveMessage(
    {
      ...msg,
      platform: "kick",
      content: msg.content,
      timestamp: msg.timestamp,
    } as unknown as TwitchMessage,
    channel,
  );
}

function sortAndCap(messages: KickMessage[]): KickMessage[] {
  const sorted = [...messages].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
  );
  const max = getMaxDisplayedMessages();
  return sorted.length > max ? sorted.slice(-max) : sorted;
}

export function useKickSync({
  linkedKickSlug = null,
  selectedTwitchChannelName = "",
  kickSession,
  unifyChatEnabled = false,
  unifiedChatRef,
  showDeletedMessages = true,
}: UseKickSyncOptions): UseKickSyncReturn {
  const [kickMessages, setKickMessages] = useState<KickMessage[]>([]);
  const [kickOptimisticMessages, setKickOptimisticMessages] = useState<
    KickOptimisticMessage[]
  >([]);
  const [showKickSection, setShowKickSection] = useState(true);
  const showDeletedRef = useRef(showDeletedMessages);
  showDeletedRef.current = showDeletedMessages;
  const moderationSystemRef = useRef<Map<string, number>>(new Map());

  // A different Kick channel or Twitch channel is a different chat session.
  const [lastSlug, setLastSlug] = useState<string | null>(linkedKickSlug);
  if (lastSlug !== linkedKickSlug) {
    setLastSlug(linkedKickSlug);
    setKickMessages([]);
    setKickOptimisticMessages([]);
    setShowKickSection(true);
  }

  const [prevChannel, setPrevChannel] = useState(selectedTwitchChannelName);
  if (prevChannel !== selectedTwitchChannelName) {
    setPrevChannel(selectedTwitchChannelName);
    setKickMessages([]);
    setKickOptimisticMessages([]);
    setShowKickSection(true);
  }

  const clearMatchedOptimistic = useCallback(
    (real: KickMessage[], current: KickOptimisticMessage[]) => {
      const remaining = getUnmatchedKickOptimistic(real, current);
      return remaining.length === current.length
        ? current
        : (remaining as KickOptimisticMessage[]);
    },
    [],
  );

  const handleKickHistory = useCallback(
    (msgs: KickMessage[]) => {
      if (msgs.length === 0) return;
      for (const m of msgs) persist(m, selectedTwitchChannelName);
      setKickMessages((prev) => {
        const byId = new Map<string, KickMessage>();
        for (const m of prev) byId.set(m.id, m);
        for (const m of msgs) {
          if (!byId.has(m.id)) byId.set(m.id, m);
        }
        return sortAndCap(Array.from(byId.values()));
      });
    },
    [selectedTwitchChannelName],
  );

  const handleKickMessage = useCallback(
    (msg: KickMessage) => {
      persist(msg, selectedTwitchChannelName);
      setKickMessages((prev) => {
        const existingIdx = prev.findIndex((m) => m.id === msg.id);
        if (existingIdx !== -1) {
          const next = [...prev];
          next[existingIdx] = msg;
          return next;
        }
        const updated = [...prev, msg];
        const max = getMaxDisplayedMessages();
        return updated.length > max ? updated.slice(-max) : updated;
      });
      setKickOptimisticMessages((prev) => clearMatchedOptimistic([msg], prev));
    },
    [selectedTwitchChannelName, clearMatchedOptimistic],
  );

  const markKickMessageDeleted = useCallback(
    (messageId: string, moderatorName?: string) => {
      setKickMessages((prev) => {
        if (!showDeletedRef.current) {
          return prev.filter((m) => m.id !== messageId);
        }
        return prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                isDeleted: true,
                ...(moderatorName ? { moderatorName } : {}),
              }
            : m,
        );
      });
    },
    [],
  );

  const handleKickMessageDeleted = useCallback(
    (messageId: string, moderatorName?: string) => {
      markKickMessageDeleted(messageId, moderatorName);
    },
    [markKickMessageDeleted],
  );

  const markKickUserMessagesDeleted = useCallback(
    (userId: string, username?: string, moderatorName?: string) => {
      const normalized = username?.toLowerCase();
      const matchesUser = (m: KickMessage) => {
        if (m.messageType === "ban" || m.messageType === "timeout") {
          return false;
        }
        return userId
          ? m.authorId === userId || m.userId === userId
          : normalized !== undefined && m.author.toLowerCase() === normalized;
      };
      setKickMessages((prev) => {
        if (!showDeletedRef.current) {
          return prev.filter((m) => !matchesUser(m));
        }
        return prev.map((m) =>
          matchesUser(m)
            ? {
                ...m,
                isDeleted: true,
                ...(moderatorName ? { moderatorName } : {}),
              }
            : m,
        );
      });
    },
    [],
  );

  const recordKickModeration = useCallback(
    (input: {
      type: "ban" | "timeout" | "untimeout";
      userId: string;
      username: string;
      durationMinutes?: number;
      moderatorName?: string;
    }) => {
      // A pushed UserBannedEvent and the local moderation action can race.
      // Keep only one system line for the same target + action within 15s.
      const dedupeKey = `${input.type}:${input.userId}`;
      const now = Date.now();
      const seenAt = moderationSystemRef.current.get(dedupeKey) ?? 0;
      if (now - seenAt < 15_000) return;
      moderationSystemRef.current.set(dedupeKey, now);

      const content =
        input.type === "ban"
          ? `${input.username} was banned.`
          : input.type === "timeout"
            ? `${input.username} was timed out${
                input.durationMinutes
                  ? ` for ${input.durationMinutes} minute${input.durationMinutes === 1 ? "" : "s"}`
                  : ""
              }.`
            : `${input.username} timeout/ban was removed.`;
      const systemMessage = createKickSystemMessage({
        type: input.type,
        author: input.username,
        targetUserId: input.userId,
        moderatorName: input.moderatorName,
        content,
      });
      setKickMessages((prev) => {
        const updated = [...prev, systemMessage];
        const max = getMaxDisplayedMessages();
        return updated.length > max ? updated.slice(-max) : updated;
      });
      persist(systemMessage, selectedTwitchChannelName);
    },
    [selectedTwitchChannelName],
  );

  const handleKickUserBanned = useCallback(
    (event: KickModerationEvent) => {
      const moderatorName = event.moderatorName;
      markKickUserMessagesDeleted(
        event.user.id,
        event.user.username,
        moderatorName,
      );
      recordKickModeration({
        type: event.permanent ? "ban" : "timeout",
        userId: event.user.id,
        username: event.user.username,
        durationMinutes: event.permanent ? undefined : event.durationMinutes,
        moderatorName,
      });
    },
    [markKickUserMessagesDeleted, recordKickModeration],
  );

  const handleKickOptimisticMessage = useCallback(
    (id: string, text: string) => {
      const optimistic: KickOptimisticMessage = {
        id,
        platform: "kick",
        author: kickSession?.displayName || "You",
        userId: kickSession?.userId,
        authorId: kickSession?.userId,
        authorSlug: kickSession?.username,
        authorAvatar: kickSession?.profileImageUrl,
        content: text,
        timestamp: new Date(),
        isCurrentUser: true,
        optimistic: true,
      };
      setKickOptimisticMessages((prev) => [...prev, optimistic]);
      if (unifyChatEnabled) {
        unifiedChatRef?.current?.scrollToBottom();
      }
    },
    [kickSession, unifyChatEnabled, unifiedChatRef],
  );

  const handleKickOptimisticFailed = useCallback((id: string) => {
    setKickOptimisticMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  return {
    kickSlug: linkedKickSlug,
    showKickSection,
    kickMessages,
    kickOptimisticMessages,
    setShowKickSection,
    handleKickHistory,
    handleKickMessage,
    handleKickMessageDeleted,
    handleKickUserBanned,
    handleKickOptimisticMessage,
    handleKickOptimisticFailed,
    recordKickModeration,
    markKickMessageDeleted,
    markKickUserMessagesDeleted,
  };
}
