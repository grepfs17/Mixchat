import { useState, useCallback, useRef } from "react";
import type { TikTokMessage } from "../../../components/chat/unified/types";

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
  setTtMessages: (v: TikTokMessage[]) => void;
  handleTtMessages: (msgs: TikTokMessage[]) => void;
  handleTtOptimisticMessage: (id: string, text: string) => void;
  handleTtOptimisticFailed: (id: string) => void;
  removeTtMessage: (id: string) => void;
  getTtMessageText: (m: TikTokMessage) => string;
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
  }

  const [prevChannel, setPrevChannel] = useState(selectedTwitchChannelName);
  if (prevChannel !== selectedTwitchChannelName) {
    setPrevChannel(selectedTwitchChannelName);
    setTtMessages([]);
    setTtOptimisticMessages([]);
  }

  const getTtMessageText = useCallback(
    (m: TikTokMessage) => m.parts.map((p) => p.text || "").join(""),
    [],
  );

  const handleTtMessages = useCallback(
    (msgs: TikTokMessage[]) => {
      setTtOptimisticMessages((prev) => {
        if (!prev.length) return prev;
        const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase();
        const realKeys = new Set(
          msgs.map(
            (m) =>
              `${norm(getTtMessageText(m))}|${m.messageType || ""}`,
          ),
        );
        const remaining = prev.filter(
          (opt) =>
            !realKeys.has(
              `${norm(getTtMessageText(opt))}|${opt.messageType || ""}`,
            ),
        );
        return remaining.length === prev.length ? prev : remaining;
      });
      setTtMessages(msgs);
    },
    [getTtMessageText],
  );

  const handleTtOptimisticMessage = useCallback(
    (id: string, text: string) => {
      const optimistic: TikTokMessage = {
        id,
        author: "You",
        parts: [{ type: "text", text }],
        timestamp: new Date(),
        optimistic: true,
      };
      setTtOptimisticMessages((prev) => [...prev, optimistic]);
      if (unifyChatEnabled) {
        unifiedChatRef?.current?.scrollToBottom();
      }
    },
    [unifyChatEnabled, unifiedChatRef],
  );

  const handleTtOptimisticFailed = useCallback((id: string) => {
    setTtOptimisticMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const removeTtMessage = useCallback((id: string) => {
    setTtMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  return {
    tiktokUsername: linkedTikTokUsername,
    showTikTokSection,
    ttMessages,
    ttOptimisticMessages,
    setShowTikTokSection,
    setTtMessages,
    handleTtMessages,
    handleTtOptimisticMessage,
    handleTtOptimisticFailed,
    removeTtMessage,
    getTtMessageText,
  };
}
