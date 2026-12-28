export interface TikTokMessagePart {
  type: "text";
  text: string;
}

export interface TikTokMessage {
  id: string;
  author: string;
  authorChannelId?: string;
  /** Text labels for TikTok badges (moderator/subscriber/fan club/etc.). */
  badges?: string[];
  parts: TikTokMessagePart[];
  timestamp: Date;
  /** "gift", "superfan", or "subscription" for highlighted event rows. */
  messageType?: string;
  giftName?: string;
  giftCount?: number;
  diamondCount?: number;
  diamondTotal?: number;
  isDeleted?: boolean;
  authorIsModerator?: boolean;
  authorIsOwner?: boolean;
  authorIsMember?: boolean;
  targetUsername?: string;
  optimistic?: boolean;
}
