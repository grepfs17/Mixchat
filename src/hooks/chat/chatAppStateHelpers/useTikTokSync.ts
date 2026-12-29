import { useState, useCallback } from "react";
import type { TikTokMessage } from "../../../components/chat/unified/types";
import { getUnmatchedTikTokOptimistic } from "../../../lib/tiktokMessages";

export interface UseTikTokSyncOptions {
  linkedTikTokUsername?: string | null;
  selectedTwitchChannelName?: string;
  unifyChatEnabled?: boolean;
  unifiedChatRef?: React.RefObject<{ scrollToBottom: () => void } | null>;
}

export interface UseTikTokSyncReturn {
  tiktokUsername: string | null;
  showTikTokSection: boolean;
  ttMessages: TikTokMessage[];
  ttOptimisticMessages: TikTokMessage[];
  setShowTikTokSection: (v: boolean) => void;
  handleTtMessages: (msgs: TikTokMessage[]) => void;
  handleTtOptimisticMessage: (id: string, text: string) => void;
  handleTtOptimisticFailed: (id: string) => void;
}

export function useTikTokSync({
  linkedTikTokUsername = null,
  selectedTwitchChannelName = "",
  unifyChatEnabled = false,
  unifiedChatRef,
}: UseTikTokSyncOptions): UseTikTokSyncReturn {
  const [ttMessages, setTtMessages] = useState<TikTokMessage[]>([]);
  const [ttOptimisticMessages, setTtOptimisticMessages] = useState<
    TikTokMessage[]
  >([]);
  const [showTikTokSection, setShowTikTokSection] = useState(true);

  // A different TikTok account or Twitch channel is a different chat session.
  const [lastUsername, setLastUsername] = useState<string | null>(
    linkedTikTokUsername,
  );
  if (lastUsername !== linkedTikTokUsername) {
    setLastUsername(linkedTikTokUsername);
    setTtMessages([]);
    setTtOptimisticMessages([]);
    setShowTikTokSection(true);
  }

  const [prevChannel, setPrevChannel] = useState(selectedTwitchChannelName);
  if (prevChannel !== selectedTwitchChannelName) {
    setPrevChannel(selectedTwitchChannelName);
    setTtMessages([]);
    setTtOptimisticMessages([]);
    setShowTikTokSection(true);
  }

  const handleTtMessages = useCallback((msgs: TikTokMessage[]) => {
    setTtOptimisticMessages((prev) => {
      const remaining = getUnmatchedTikTokOptimistic(msgs, prev);
      return remaining.length === prev.length ? prev : remaining;
    });
    setTtMessages(msgs);
  }, []);

  const handleTtOptimisticMessage = useCallback(
    (id: string, text: string) => {
      const optimistic: TikTokMessage = {
        id,
        author: "You",
        authorChannelId: linkedTikTokUsername ?? undefined,
        parts: [{ type: "text", text }],
        timestamp: new Date(),
        optimistic: true,
      };
      setTtOptimisticMessages((prev) => [...prev, optimistic]);
      if (unifyChatEnabled) {
        unifiedChatRef?.current?.scrollToBottom();
      }
    },
    [linkedTikTokUsername, unifyChatEnabled, unifiedChatRef],
  );

  const handleTtOptimisticFailed = useCallback((id: string) => {
    setTtOptimisticMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  return {
    tiktokUsername: linkedTikTokUsername,
    showTikTokSection,
    ttMessages,
    ttOptimisticMessages,
    setShowTikTokSection,
    handleTtMessages,
    handleTtOptimisticMessage,
    handleTtOptimisticFailed,
  };
}
