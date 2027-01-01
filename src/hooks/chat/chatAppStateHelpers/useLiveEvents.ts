import { useCallback, useEffect } from "react";
import { useRaidDetection } from "../eventSubHelpers/useRaidDetection";
import type { RaidOutEvent } from "../eventSubHelpers/useRaidDetection";
import { useChannelPointRedemptionsPubSub } from "../eventSubHelpers/useChannelPointRedemptionsPubSub";
import { isDuplicateRedemption } from "./useChatMessages";
import { useHypeTrainEventSub } from "../eventSubHelpers/useHypeTrainEventSub";
import { useAutomodQueue } from "../eventSubHelpers/useAutomodQueue";
import type {
  HeldMessage,
  ResolvedMessage,
} from "../eventSubHelpers/useAutomodQueue";
import { useChatModerateEventSub } from "../eventSubHelpers/useChatModerateEventSub";
import type { ChatModerateEvent } from "../eventSubHelpers/useChatModerateEventSub";
import { usePollEventSub } from "../eventSubHelpers/usePollEventSub";
import type { PollEvent } from "../eventSubHelpers/usePollEventSub";
import type { PollState } from "../../../components/chat/shared/PollBanner";
import { usePredictionEventSub } from "../eventSubHelpers/usePredictionEventSub";
import type { PredictionEvent } from "../eventSubHelpers/usePredictionEventSub";
import type { PredictionState } from "../../../components/chat/shared/PredictionBanner";
import { useBitsPowerUpEventSub } from "../eventSubHelpers/useBitsPowerUpEventSub";
import type { CelebrationState } from "../../../components/chat/shared/CelebrationBanner";
import type { HypeTrainState } from "../../../components/chat/shared/HypeTrainBanner";
import { useLiveEventHydration } from "./useLiveEventHydration";
import { saveMessage } from "../../../lib/chatHistoryStorage";
import { getMaxDisplayedMessages } from "../../../lib/types";
import type { TwitchMessage } from "../../../lib/types";
import type { SubscribeFn } from "../useEventSub";
import { desktopDebugLog } from "../../../lib/desktopDebugLog";

interface UseLiveEventsOptions {
  subscribe: SubscribeFn;
  channelId: string;
  twitchSession?: {
    accessToken?: string;
    userId?: string;
    broadcasterType?: string;
  };
  badgesReady: boolean;
  isModerator: boolean;
  isOnOwnChannel: boolean;
  selectedTwitchChannelName: string;
  setHypeTrain: React.Dispatch<React.SetStateAction<HypeTrainState | null>>;
  setPoll: React.Dispatch<React.SetStateAction<PollState | null>>;
  setPrediction: React.Dispatch<React.SetStateAction<PredictionState | null>>;
  setCelebration: React.Dispatch<React.SetStateAction<CelebrationState | null>>;
  setPendingRaid: React.Dispatch<React.SetStateAction<RaidOutEvent | null>>;
  setIsRaidInitiator: React.Dispatch<React.SetStateAction<boolean>>;
  setMessages: React.Dispatch<React.SetStateAction<TwitchMessage[]>>;
  onMessageDeleted: (messageId: string, moderatorName?: string) => void;
  setNotification: React.Dispatch<
    React.SetStateAction<{
      message: string;
      type: "success" | "error" | "info";
      id?: number;
    } | null>
  >;
  notificationIdRef: React.MutableRefObject<number>;
  recentRedemptionsRef: React.MutableRefObject<Map<string, number>>;
  currentUserBadgesRef: React.MutableRefObject<{
    badges: Record<string, string>;
    badgeDetails: Record<string, { url: string; title: string }>;
  }>;
}

function allTruthy(...values: unknown[]): boolean {
  return values.every(Boolean);
}

export function useLiveEvents({
  subscribe,
  channelId,
  twitchSession,
  badgesReady,
  isModerator,
  isOnOwnChannel,
  selectedTwitchChannelName,
  setHypeTrain,
  setPoll,
  setPrediction,
  setCelebration,
  setPendingRaid,
  setIsRaidInitiator,
  setMessages,
  onMessageDeleted,
  setNotification,
  notificationIdRef,
  recentRedemptionsRef,
  currentUserBadgesRef,
}: UseLiveEventsOptions) {
  const accessToken = twitchSession?.accessToken;
  const userId = twitchSession?.userId;
  const enabled = allTruthy(accessToken, channelId);

  // --- Automod ---
  useAutomodQueue({
    subscribe,
    channelId,
    moderatorId: userId || "",
    enabled: allTruthy(
      accessToken,
      userId,
      channelId,
      badgesReady,
      isModerator,
    ),
    onHeldMessage: useCallback(
      (heldMsg: HeldMessage) => {
        const chatMsg: TwitchMessage = {
          id: `automod-${heldMsg.id}`,
          platform: "twitch",
          author: heldMsg.userDisplayName || heldMsg.userName,
          content: heldMsg.content,
          timestamp: new Date(heldMsg.holdDate),
          userId: heldMsg.userId,
          messageType: "automod",
          targetUsername: heldMsg.id,
        };
        setMessages((prev) => {
          const updated = [...prev, chatMsg];
          const max = getMaxDisplayedMessages();
          return updated.length > max ? updated.slice(-max) : updated;
        });
      },
      [setMessages],
    ),
    onResolvedMessage: useCallback(
      (resolved: ResolvedMessage) => {
        setMessages((prev) =>
          prev.filter((m) => m.id !== `automod-${resolved.messageId}`),
        );
      },
      [setMessages],
    ),
    onScopeError: useCallback(() => {
      console.info(
        "[useLiveEvents] Automod EventSub subscription rejected: this is expected when not a moderator or missing moderator:manage:automod scope.",
      );
    }, []),
  });

  // --- Moderator actions (delete / ban / timeout names) ---
  const onModerateScopeError = useCallback(() => {
    console.info(
      "[useLiveEvents] channel.moderate subscription rejected: reconnect Twitch to grant the moderator read scopes.",
    );
  }, []);

  const handleModerateEvent = useCallback(
    (event: ChatModerateEvent) => {
      if (event.action === "delete") {
        if (event.messageId) {
          onMessageDeleted(event.messageId, event.moderatorName);
        }
        return;
      }

      const target = event.targetLogin.toLowerCase();
      const targetUserId = event.targetUserId ?? "";
      setMessages((prev) => {
        let next: TwitchMessage[] | null = null;
        for (let i = 0; i < prev.length; i++) {
          const message = prev[i];
          const isSystemMessage =
            message.messageType === event.action &&
            (message.targetUsername ?? "").toLowerCase() === target &&
            Math.abs(Date.now() - message.timestamp.getTime()) <= 30_000;
          const isTargetMessage =
            Boolean(targetUserId) && message.userId === targetUserId;
          if (!isSystemMessage && !(message.isDeleted && isTargetMessage)) {
            continue;
          }
          if (message.moderatorName === event.moderatorName) continue;
          if (!next) next = [...prev];
          next[i] = { ...message, moderatorName: event.moderatorName };
        }
        return next ?? prev;
      });
    },
    [onMessageDeleted, setMessages],
  );

  useChatModerateEventSub({
    subscribe,
    channelId,
    moderatorId: userId || "",
    enabled: allTruthy(
      accessToken,
      userId,
      channelId,
      badgesReady,
      isModerator,
    ),
    onModerate: handleModerateEvent,
    onScopeError: onModerateScopeError,
  });

  // --- Raids ---
  const onRaidScopeError = useCallback(() => {
    notificationIdRef.current += 1;
    setNotification({
      message:
        "Raid detection unavailable: please re-login to refresh your Twitch session",
      type: "info",
      id: notificationIdRef.current,
    });
  }, [setNotification, notificationIdRef]);

  const onInitiatorRaid = useCallback(
    (raid: RaidOutEvent) => {
      setPendingRaid(raid);
      setIsRaidInitiator(isOnOwnChannel);
    },
    [setPendingRaid, setIsRaidInitiator, isOnOwnChannel],
  );

  // Incoming raids are already surfaced as a chat message by the IRC
  // onRaid handler in useEventHandlers, so the popup is intentionally
  // suppressed here. The EventSub subscription is still set up so scope
  // errors are reported consistently.
  useRaidDetection({
    subscribe,
    channelId,
    enabled: allTruthy(accessToken, channelId, channelId !== userId),
    isInitiator: false,
    onRaid: useCallback(() => {}, []),
    onScopeError: onRaidScopeError,
  });

  useRaidDetection({
    subscribe,
    channelId: userId || "",
    enabled: allTruthy(accessToken, userId),
    isInitiator: true,
    onRaid: onInitiatorRaid,
    onScopeError: onRaidScopeError,
  });

  useRaidDetection({
    subscribe,
    channelId,
    enabled: allTruthy(accessToken, channelId, channelId !== userId),
    isInitiator: true,
    onRaid: onInitiatorRaid,
    onScopeError: onRaidScopeError,
  });

  // --- Channel Point Redemptions ---
  const handleRedemptionEvent = useCallback(
    (message: TwitchMessage) => {
      // The same redemption arrives from IRC (USERNOTICE / PRIVMSG),
      // PubSub and, on the broadcaster's own channel, EventSub. Keep
      // only the first copy within the dedup window.
      if (
        message.rewardId &&
        message.userId &&
        isDuplicateRedemption(
          recentRedemptionsRef.current,
          message.rewardId,
          message.userId,
        )
      ) {
        return;
      }

      setMessages((prev) => {
        saveMessage(message, selectedTwitchChannelName);

        const updated = [...prev, message];
        const max = getMaxDisplayedMessages();
        return updated.length > max ? updated.slice(-max) : updated;
      });
    },
    [selectedTwitchChannelName, setMessages, recentRedemptionsRef],
  );

  // Channel point redemptions arrive via the PubSub feed
  // (`community-points-channel-v1`), which works for ANY authenticated
  // user watching ANY channel. Unlike the broadcaster-only EventSub
  // subscriptions topic. Deduped against IRC via the shared
  // recentRedemptionsRef.
  const redemptionPubSubStatus = useChannelPointRedemptionsPubSub({
    channelId,
    accessToken: accessToken || "",
    enabled: allTruthy(accessToken, channelId),
    onRedemption: handleRedemptionEvent,
  });

  // --- Hype Train ---
  const hypeTrainEnabled = allTruthy(
    accessToken,
    channelId,
    badgesReady,
    isOnOwnChannel,
  );
  useEffect(() => {
    desktopDebugLog("hype-train", "gate", {
      hasAccessToken: Boolean(accessToken),
      channelId,
      badgesReady,
      isOnOwnChannel,
      enabled: hypeTrainEnabled,
    });
  }, [accessToken, channelId, badgesReady, isOnOwnChannel, hypeTrainEnabled]);

  const onHypeTrainScopeError = useCallback(() => {
    console.info(
      "[useLiveEvents] EventSub hype train subscription rejected: this is expected when viewing another broadcaster's channel.",
    );
  }, []);

  const handleHypeTrainBegin = useCallback(
    (event: {
      level: number;
      progress: number;
      goal: number;
      total: number;
      topContributions: Array<{ displayName: string; total: number }>;
      expiresAt: string;
    }) => {
      setHypeTrain({
        level: event.level,
        progress: event.progress,
        goal: event.goal,
        totalPoints: event.total,
        topContributors: event.topContributions.slice(0, 3).map((c) => ({
          displayName: c.displayName,
          points: c.total,
        })),
        endsAt: new Date(event.expiresAt),
      });
    },
    [setHypeTrain],
  );

  const handleHypeTrainProgress = useCallback(
    (event: {
      level: number;
      progress: number;
      goal: number;
      total: number;
      topContributions: Array<{ displayName: string; total: number }>;
      expiresAt: string;
    }) => {
      setHypeTrain({
        level: event.level,
        progress: event.progress,
        goal: event.goal,
        totalPoints: event.total,
        topContributors: event.topContributions.slice(0, 3).map((c) => ({
          displayName: c.displayName,
          points: c.total,
        })),
        endsAt: new Date(event.expiresAt),
      });
    },
    [setHypeTrain],
  );

  const handleHypeTrainEnd = useCallback(() => {
    setHypeTrain(null);
  }, [setHypeTrain]);

  useHypeTrainEventSub({
    subscribe,
    channelId,
    enabled: hypeTrainEnabled,
    onHypeTrainBegin: handleHypeTrainBegin,
    onHypeTrainProgress: handleHypeTrainProgress,
    onHypeTrainEnd: handleHypeTrainEnd,
    onScopeError: onHypeTrainScopeError,
  });

  // --- Polls ---
  const onPollScopeError = useCallback(() => {
    console.info(
      "[useLiveEvents] EventSub poll subscription rejected: this is expected when missing channel:read:polls scope.",
    );
  }, []);

  const handlePollBegin = useCallback(
    (event: PollEvent) => {
      setPoll({
        id: event.id,
        title: event.title,
        choices: event.choices.map((c) => ({
          id: c.id,
          title: c.title,
          votes: c.votes,
        })),
        totalVotes: event.choices.reduce((sum, c) => sum + c.votes, 0),
        endsAt: new Date(event.endsAt || event.startedAt),
      });
    },
    [setPoll],
  );

  const handlePollProgress = useCallback(
    (event: PollEvent) => {
      setPoll((prev) => {
        if (prev && prev.id !== event.id) return prev;
        return {
          ...prev,
          id: event.id,
          title: event.title,
          choices: event.choices.map((c) => ({
            id: c.id,
            title: c.title,
            votes: c.votes,
          })),
          totalVotes: event.choices.reduce((sum, c) => sum + c.votes, 0),
          endsAt: prev?.endsAt || new Date(event.endsAt || event.startedAt),
        };
      });
    },
    [setPoll],
  );

  const handlePollEnd = useCallback(
    (event: PollEvent) => {
      setPoll((prev) => {
        if (prev && prev.id !== event.id) return prev;
        return {
          ...prev,
          id: event.id,
          title: event.title,
          choices: event.choices.map((c) => ({
            id: c.id,
            title: c.title,
            votes: c.votes,
          })),
          totalVotes: event.choices.reduce((sum, c) => sum + c.votes, 0),
          status: event.status,
          endsAt: prev?.endsAt || new Date(event.startedAt),
        };
      });
    },
    [setPoll],
  );

  usePollEventSub({
    subscribe,
    channelId,
    enabled: allTruthy(accessToken, channelId, badgesReady, isOnOwnChannel),
    onPollBegin: handlePollBegin,
    onPollProgress: handlePollProgress,
    onPollEnd: handlePollEnd,
    onScopeError: onPollScopeError,
  });

  // --- Predictions ---
  const onPredictionScopeError = useCallback(() => {
    console.info(
      "[useLiveEvents] EventSub prediction subscription rejected: this is expected when missing channel:read:predictions scope.",
    );
  }, []);

  const handlePredictionBegin = useCallback(
    (event: PredictionEvent) => {
      setPrediction({
        id: event.id,
        title: event.title,
        outcomes: event.outcomes.map((o) => ({
          id: o.id,
          title: o.title,
          color: o.color,
          users: o.users ?? 0,
          channelPoints: o.channelPoints ?? 0,
        })),
        totalPoints: event.outcomes.reduce(
          (sum, o) => sum + (o.channelPoints ?? 0),
          0,
        ),
        totalUsers: event.outcomes.reduce((sum, o) => sum + (o.users ?? 0), 0),
        status: "active",
        endsAt: event.locksAt ? new Date(event.locksAt) : undefined,
      });
    },
    [setPrediction],
  );

  const handlePredictionProgress = useCallback(
    (event: PredictionEvent) => {
      setPrediction((prev) => {
        if (prev && prev.id !== event.id) return prev;
        return {
          ...prev,
          id: event.id,
          title: event.title,
          outcomes: event.outcomes.map((o) => ({
            id: o.id,
            title: o.title,
            color: o.color,
            users: o.users ?? 0,
            channelPoints: o.channelPoints ?? 0,
          })),
          totalPoints: event.outcomes.reduce(
            (sum, o) => sum + (o.channelPoints ?? 0),
            0,
          ),
          totalUsers: event.outcomes.reduce(
            (sum, o) => sum + (o.users ?? 0),
            0,
          ),
          status: prev?.status === "locked" ? "locked" : "active",
          endsAt:
            prev?.endsAt ||
            (event.locksAt ? new Date(event.locksAt) : undefined),
        };
      });
    },
    [setPrediction],
  );

  const handlePredictionLock = useCallback(
    (event: PredictionEvent) => {
      setPrediction((prev) => {
        if (prev && prev.id !== event.id) return prev;
        return {
          ...prev,
          id: event.id,
          title: event.title,
          outcomes: event.outcomes.map((o) => ({
            id: o.id,
            title: o.title,
            color: o.color,
            users: o.users ?? 0,
            channelPoints: o.channelPoints ?? 0,
          })),
          totalPoints: event.outcomes.reduce(
            (sum, o) => sum + (o.channelPoints ?? 0),
            0,
          ),
          totalUsers: event.outcomes.reduce(
            (sum, o) => sum + (o.users ?? 0),
            0,
          ),
          status: "locked",
          lockedAt: event.lockedAt ? new Date(event.lockedAt) : undefined,
          endsAt: prev?.endsAt,
        };
      });
    },
    [setPrediction],
  );

  const handlePredictionEnd = useCallback(
    (event: PredictionEvent) => {
      setPrediction((prev) => {
        if (prev && prev.id !== event.id) return prev;
        return {
          ...prev,
          id: event.id,
          title: event.title,
          outcomes: event.outcomes.map((o) => ({
            id: o.id,
            title: o.title,
            color: o.color,
            users: o.users ?? 0,
            channelPoints: o.channelPoints ?? 0,
          })),
          totalPoints: event.outcomes.reduce(
            (sum, o) => sum + (o.channelPoints ?? 0),
            0,
          ),
          totalUsers: event.outcomes.reduce(
            (sum, o) => sum + (o.users ?? 0),
            0,
          ),
          status: event.status === "canceled" ? "canceled" : "resolved",
          winningOutcomeId: event.winningOutcomeId,
          endsAt: prev?.endsAt,
        };
      });
    },
    [setPrediction],
  );

  usePredictionEventSub({
    subscribe,
    channelId,
    enabled: allTruthy(accessToken, channelId, badgesReady, isOnOwnChannel),
    onPredictionBegin: handlePredictionBegin,
    onPredictionProgress: handlePredictionProgress,
    onPredictionLock: handlePredictionLock,
    onPredictionEnd: handlePredictionEnd,
    onScopeError: onPredictionScopeError,
  });

  // --- Live event hydration ---
  // EventSub stops at the join boundary, so an active poll, prediction, or
  // Hype Train that began before the broadcaster opened Mixchat would
  // otherwise stay invisible until the next event.
  useLiveEventHydration({
    enabled: allTruthy(accessToken, channelId, isOnOwnChannel),
    channelId,
    setPoll,
    setPrediction,
    setHypeTrain,
  });

  // --- Celebration (Bits Power-Up) ---
  const onCelebrationScopeError = useCallback(() => {
    console.info(
      "[useLiveEvents] EventSub bits power-up subscription rejected: this is expected when missing bits:read scope.",
    );
  }, []);

  const handleCelebration = useCallback(
    (event: CelebrationState) => {
      setCelebration(event);
    },
    [setCelebration],
  );

  useBitsPowerUpEventSub({
    subscribe,
    channelId,
    enabled: allTruthy(accessToken, channelId, badgesReady, isOnOwnChannel),
    onCelebration: handleCelebration,
    onScopeError: onCelebrationScopeError,
  });

  return { redemptionPubSubStatus };
}
