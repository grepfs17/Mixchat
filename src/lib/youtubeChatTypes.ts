/** A text or emoji run inside a YouTube chat message. */
export interface MessagePart {
  type: "text" | "emoji";
  text?: string;
  url?: string;
  alt?: string;
  emojiText?: string;
  isCustomEmoji?: boolean;
}

/** Client-facing shape shared by the Innertube and official chat feeds. */
export interface ChatMessage {
  id: string;
  author: string;
  authorChannelId?: string;
  authorAvatar?: string;
  badges?: Record<string, string>;
  parts: MessagePart[];
  timestamp: Date;
  messageType?: string;
  giftCount?: number;
  recipientName?: string;
  isDeleted?: boolean;
  deletedByText?: string;
  authorIsModerator?: boolean;
  authorIsOwner?: boolean;
  authorIsMember?: boolean;
  /** True when the message id came from the official Data API feed. */
  official?: boolean;
  /** Username of the target when this message is a synthetic system note
   *  about a moderator-driven removal (e.g. "X was removed from the chat"). */
  targetUsername?: string;
  /** Approve/deny buttons shown for a moderator-only AutoMod hold. */
  automodButtons?: { text: string; is_disabled: boolean }[];
  superchat?: {
    amount: string;
    color: string;
    sticker?: {
      url?: string;
      alt?: string;
    };
  };
}
