export interface KickMessage {
  id: string;
  platform: "kick";
  author: string;
  /** Kick user ID (matches the `userId` field used by stored chat history). */
  userId?: string;
  authorId?: string;
  authorSlug?: string;
  authorColor?: string;
  authorAvatar?: string;
  content: string;
  timestamp: Date;
  badges?: Record<string, string>;
  badgeDetails?: Record<string, { url: string; title: string }>;
  replyTo?: {
    id: string;
    author: string;
    content: string;
  };
  optimistic?: boolean;
  isCurrentUser?: boolean;
  isDeleted?: boolean;
  isPreloaded?: boolean;
  moderatorName?: string;
  targetUsername?: string;
  targetUserId?: string;
  messageType?: "chat" | "ban" | "timeout" | "untimeout" | "notice";
  authorIsModerator?: boolean;
  authorIsOwner?: boolean;
  mentionsUser?: boolean;
}

export interface KickOptimisticMessage extends KickMessage {
  optimistic: true;
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

const KICK_TOKEN_RE = /\[emote:(\d+):([^\]]+)\]/g;

function plainKickContent(content: string): string {
  return content.replace(KICK_TOKEN_RE, "$2");
}

/**
 * Returns optimistic messages that have not been matched by a real Kick
 * message yet. Matching mirrors the other platforms: same author + same text,
 * after stripping Kick's native `[emote:id:name]` tokens from the real message.
 */
export function getUnmatchedKickOptimistic(
  messages: KickMessage[],
  optimistic: KickOptimisticMessage[] | KickMessage[],
): KickMessage[] {
  if (optimistic.length === 0) return [];
  return optimistic.filter((opt) => {
    const optAuthor = normalizeText(opt.author);
    const optText = normalizeText(opt.content);
    return !messages.some((msg) => {
      if (msg.optimistic) return false;
      if (msg.id === opt.id || msg.id === opt.id.replace(/^optimistic_/, "")) {
        return true;
      }
      const msgText = normalizeText(plainKickContent(msg.content));
      if (opt.authorId && msg.authorId) {
        return msg.authorId === opt.authorId && msgText === optText;
      }
      return normalizeText(msg.author) === optAuthor && msgText === optText;
    });
  });
}

export function createKickSystemMessage(input: {
  id?: string;
  type: "ban" | "timeout" | "untimeout";
  author: string;
  targetUserId?: string;
  moderatorName?: string;
  content?: string;
}): KickMessage {
  const label =
    input.type === "ban"
      ? "banned"
      : input.type === "timeout"
        ? "timed out"
        : "timeout/ban was removed";
  return {
    id:
      input.id ??
      `kick-${input.type}-${input.targetUserId ?? input.author}-${Date.now()}`,
    platform: "kick",
    author: "System",
    content: input.content ?? `${input.author} was ${label}.`,
    timestamp: new Date(),
    userId: "system",
    messageType: input.type,
    targetUsername: input.author,
    targetUserId: input.targetUserId,
    moderatorName: input.moderatorName,
  };
}
