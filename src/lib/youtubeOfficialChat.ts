import type { ChatMessage } from "./youtubeChatTypes";

/**
 * Parser for the official YouTube Data API live chat feed.
 *
 * The official `displayMessage` is plain text, so custom emoji runs and
 * AutoMod buttons are not available here. Do not re-add InnerTube reads to
 * recover them: the undocumented API restriction and the Google Limited Use
 * requirements are why this feed exists.
 */

/** YouTube's Super Chat tier colors. */
const SUPER_CHAT_COLORS: Record<number, string> = {
  1: "#1565c0",
  2: "#00b8d4",
  3: "#00bfa5",
  4: "#ffb300",
  5: "#ff6d00",
  6: "#e62117",
  7: "#d00000",
};

function superChatColor(tier: number | undefined): string {
  return SUPER_CHAT_COLORS[tier ?? 0] ?? SUPER_CHAT_COLORS[7];
}

function baseMessage(item: any): ChatMessage {
  const snippet = item?.snippet ?? {};
  const author = item?.authorDetails ?? {};
  return {
    id: item?.id ?? "",
    author: author.displayName || "Unknown",
    authorChannelId: author.channelId,
    authorAvatar: author.profileImageUrl,
    badges: {},
    parts: [{ type: "text", text: snippet.displayMessage || "" }],
    timestamp: snippet.publishedAt
      ? new Date(snippet.publishedAt)
      : new Date(),
    authorIsModerator: author.isChatModerator || undefined,
    authorIsOwner: author.isChatOwner || undefined,
    authorIsMember: author.isChatSponsor || undefined,
    official: true,
  };
}

/**
 * Maps a `liveChatMessages.list` item to the app's chat message shape.
 * Returns null for events that are handled separately (deletions, bans)
 * or have no display content.
 */
export function parseOfficialChatMessage(item: any): ChatMessage | null {
  const snippet = item?.snippet;
  if (!snippet?.type) return null;

  switch (snippet.type) {
    case "textMessageEvent":
      return baseMessage(item);

    case "superChatEvent": {
      const details = snippet.superChatDetails ?? {};
      return {
        ...baseMessage(item),
        parts: [
          {
            type: "text",
            text: details.userComment || snippet.displayMessage || "",
          },
        ],
        superchat: {
          amount: details.amountDisplayString || "Super Chat",
          color: superChatColor(details.tier),
        },
      };
    }

    case "superStickerEvent": {
      const details = snippet.superStickerDetails ?? {};
      const alt = details.superStickerMetadata?.altText;
      return {
        ...baseMessage(item),
        parts: alt ? [{ type: "text", text: alt }] : [],
        superchat: {
          amount: details.amountDisplayString || "Super Sticker",
          color: superChatColor(details.tier),
        },
      };
    }

    case "newSponsorEvent":
      return {
        ...baseMessage(item),
        messageType: "membership",
        superchat: {
          amount: snippet.newSponsorDetails?.memberLevelName || "Member",
          color: "#0f9d58",
        },
      };

    case "memberMilestoneChatEvent": {
      const details = snippet.memberMilestoneChatDetails ?? {};
      return {
        ...baseMessage(item),
        messageType: "membership",
        superchat: {
          amount:
            details.memberLevelName ||
            `${details.memberMonth ?? 1} month membership`,
          color: "#0f9d58",
        },
      };
    }

    case "membershipGiftingEvent": {
      const details = snippet.membershipGiftingDetails ?? {};
      const count = details.giftMembershipsCount ?? 1;
      return {
        ...baseMessage(item),
        messageType: "gift-purchase",
        giftCount: count,
        superchat: {
          amount: `${count} gift${count === 1 ? "" : "s"}`,
          color: "#9c27b0",
        },
      };
    }

    case "giftMembershipReceivedEvent":
      return {
        ...baseMessage(item),
        messageType: "gift-redemption",
        recipientName: item?.authorDetails?.displayName || "",
        superchat: {
          amount: "Gift received",
          color: "#9c27b0",
        },
      };

    case "pollEvent": {
      const metadata = snippet.pollDetails?.metadata;
      if (!metadata) return null;
      const options = (metadata.options ?? [])
        .map((o: any) => `${o.optionText ?? ""}: ${o.tally ?? 0}`)
        .join(" | ");
      return {
        ...baseMessage(item),
        messageType: "poll",
        parts: [
          {
            type: "text",
            text: `${metadata.questionText ?? "Poll"} - ${options}`,
          },
        ],
      };
    }

    case "sponsorOnlyModeStartedEvent":
      return {
        ...baseMessage(item),
        messageType: "system",
        parts: [{ type: "text", text: "Sponsor-only mode started." }],
      };

    case "sponsorOnlyModeEndedEvent":
      return {
        ...baseMessage(item),
        messageType: "system",
        parts: [{ type: "text", text: "Sponsor-only mode ended." }],
      };

    default:
      return null;
  }
}

export interface OfficialDeletion {
  messageId: string;
  deletedByText: string;
}

/** Maps a deletion or retraction event to the target message id. */
export function parseOfficialDeletion(item: any): OfficialDeletion | null {
  const snippet = item?.snippet;
  if (!snippet) return null;

  if (snippet.type === "messageDeletedEvent") {
    const id = snippet.messageDeletedDetails?.deletedMessageId;
    return id
      ? {
          messageId: id,
          deletedByText: "Message deleted by a moderator",
        }
      : null;
  }

  if (snippet.type === "messageRetractedEvent") {
    const id = snippet.messageRetractedDetails?.retractedMessageId;
    return id ? { messageId: id, deletedByText: "Message retracted" } : null;
  }

  return null;
}

/**
 * gRPC StreamList represents a removed message as a tombstone. Its id is the
 * id of the removed message, so the feed can tombstone it in place.
 */
export function parseOfficialTombstone(item: any): string | null {
  if (item?.snippet?.type !== "tombstone") return null;
  return item?.id || null;
}

export interface OfficialBan {
  channelId?: string;
  author: string;
  banType?: string;
  durationSeconds?: number;
}

/** Maps a `userBannedEvent` to the banned viewer's details. */
export function parseOfficialBan(item: any): OfficialBan | null {
  const details = item?.snippet?.userBannedDetails;
  if (!details) return null;
  const user = details.bannedUserDetails ?? {};
  return {
    channelId: user.channelId,
    author: user.displayName || "A user",
    banType: details.banType,
    durationSeconds: details.banDurationSeconds,
  };
}

export function isOfficialChatEnded(item: any): boolean {
  return item?.snippet?.type === "chatEndedEvent";
}
