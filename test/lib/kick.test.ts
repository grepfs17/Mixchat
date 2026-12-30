import { describe, it, expect, beforeEach } from "vitest";
import {
  bumpEmoteMapVersion,
  parseKickMessageContent,
  setEmotes7tv,
} from "../../src/lib/emotes";
import {
  kickTimeoutSecondsToMinutes,
  normalizeKickChannelResponse,
  normalizeKickEmotesResponse,
  normalizeKickMessage,
  parseKickChatEvent,
} from "../../src/lib/kick";
import { getUnmatchedKickOptimistic } from "../../src/lib/kickTypes";
import {
  addKickLink,
  getKickLinkForChannel,
  getKickLinks,
  normalizeKickSlug,
  removeKickLink,
  toggleKickLinkActive,
} from "../../src/lib/kickLinks";

describe("kick links", () => {
  it("normalizes slugs from handles and URLs", () => {
    expect(normalizeKickSlug("xqc")).toBe("xqc");
    expect(normalizeKickSlug("@xQc")).toBe("xQc");
    expect(normalizeKickSlug("https://kick.com/xqc")).toBe("xqc");
    expect(normalizeKickSlug("kick.com/xqc/videos")).toBe("xqc");
    expect(normalizeKickSlug("https://www.kick.com/xqc?ref=1")).toBe("xqc");
    expect(normalizeKickSlug("login")).toBeNull();
    expect(normalizeKickSlug("bad slug")).toBeNull();
    expect(normalizeKickSlug("")).toBeNull();
  });

  it("stores, toggles, and removes channel links", () => {
    localStorage.clear();
    addKickLink({
      twitchChannelId: "1",
      twitchDisplayName: "Alice",
      kickSlug: "alice",
    });
    expect(getKickLinks()).toHaveLength(1);
    expect(getKickLinkForChannel("1")).toBe("alice");

    toggleKickLinkActive("1");
    expect(getKickLinkForChannel("1")).toBeNull();
    toggleKickLinkActive("1");
    expect(getKickLinkForChannel("1")).toBe("alice");

    removeKickLink("1");
    expect(getKickLinks()).toHaveLength(0);
  });
});

describe("kick message parsing", () => {
  it("normalizes a chat message with badges, reply metadata, and emote tokens", () => {
    const msg = normalizeKickMessage({
      id: "m1",
      content: "hello [emote:37226:KEKW]",
      type: "reply",
      created_at: "2026-12-30T00:27:14+00:00",
      sender: {
        id: 42,
        username: "ModUser",
        slug: "moduser",
        identity: {
          color: "#FF9D00",
          badges_v2: [
            {
              name: "moderator",
              badge_type: "chat",
              image_url: "https://ext.cdn.kick.com/badge.png",
              selected: true,
              sort_order: 1,
            },
          ],
        },
      },
      metadata: {
        original_message: { id: "parent-1", content: "original text" },
        original_sender: { id: 7, username: "ParentUser" },
      },
    });
    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("m1");
    expect(msg!.author).toBe("ModUser");
    expect(msg!.userId).toBe("42");
    expect(msg!.authorColor).toBe("#FF9D00");
    expect(msg!.authorIsModerator).toBe(true);
    expect(msg!.authorIsOwner).toBe(false);
    expect(msg!.badges?.moderator).toBe("https://ext.cdn.kick.com/badge.png");
    expect(msg!.replyTo).toEqual({
      id: "parent-1",
      author: "ParentUser",
      content: "original text",
    });
  });

  it("parses Pusher chat, delete, and ban events", () => {
    const chat = parseKickChatEvent("App\\Events\\ChatMessageEvent", {
      id: "abc",
      content: "hi",
      created_at: "2026-12-30T00:00:00Z",
      sender: { id: 1, username: "Viewer", slug: "viewer" },
    });
    expect(chat?.type).toBe("message");

    const del = parseKickChatEvent("App\\Events\\MessageDeletedEvent", {
      message: { id: "abc" },
    });
    expect(del).toEqual({ type: "delete", messageId: "abc" });

    const ban = parseKickChatEvent("App\\Events\\UserBannedEvent", {
      id: "ban-1",
      user: { id: 99, username: "Troll", slug: "troll" },
      banned_by: { id: 1, username: "ModUser" },
      permanent: false,
      duration: 5,
    });
    expect(ban).toMatchObject({
      type: "ban",
      user: { id: "99", username: "Troll" },
      permanent: false,
      durationMinutes: 5,
      moderatorName: "ModUser",
    });
  });

  it("matches optimistic messages after stripping native emote tokens", () => {
    const optimistic = {
      id: "optimistic_kick_1",
      platform: "kick" as const,
      author: "Me",
      authorId: "5",
      content: "hello KEKW",
      timestamp: new Date(),
      optimistic: true as const,
    };
    const real = {
      id: "real-1",
      platform: "kick" as const,
      author: "Me",
      authorId: "5",
      content: "hello [emote:37226:KEKW]",
      timestamp: new Date(),
    };
    expect(getUnmatchedKickOptimistic([real], [optimistic])).toHaveLength(0);
  });
});

describe("kick emote rendering", () => {
  beforeEach(() => {
    localStorage.clear();
    setEmotes7tv({});
    bumpEmoteMapVersion();
  });

  it("renders native Kick emote tokens and third-party emotes", () => {
    setEmotes7tv({ Pog: "https://cdn.7tv.app/emote/pog/2x.webp" });
    bumpEmoteMapVersion();
    const html = parseKickMessageContent(
      "hello [emote:37226:KEKW] Pog <script>alert(1)</script>",
    );
    expect(html).toContain("https://files.kick.com/emotes/37226/fullsize");
    expect(html).toContain('alt="KEKW"');
    expect(html).toContain("https://cdn.7tv.app/emote/pog/2x.webp");
    expect(html).not.toContain("<script>");
  });
});

describe("kick normalization helpers", () => {
  it("normalizes channel metadata", () => {
    const channel = normalizeKickChannelResponse({
      id: 668,
      user_id: 676,
      slug: "xqc",
      user: { username: "xQc", profile_pic: "https://files.kick.com/a.webp" },
      chatroom: { id: 668 },
      livestream: {
        is_live: true,
        session_title: "Live title",
        viewer_count: 1234,
        categories: [{ name: "Just Chatting" }],
      },
    });
    expect(channel).toMatchObject({
      id: 668,
      userId: 676,
      slug: "xqc",
      username: "xQc",
      chatroomId: 668,
      isLive: true,
      streamTitle: "Live title",
      categoryName: "Just Chatting",
      viewerCount: 1234,
    });
  });

  it("normalizes Kick emote sets into a name -> url map", () => {
    const { emoteMap } = normalizeKickEmotesResponse([
      {
        id: 668,
        name: "xqc",
        emotes: [{ id: 37226, name: "KEKW", subscribers_only: false }],
      },
    ]);
    expect(emoteMap.KEKW).toBe("https://files.kick.com/emotes/37226/fullsize");
  });

  it("converts timeout seconds into Kick minute durations", () => {
    expect(kickTimeoutSecondsToMinutes(10)).toBe(1);
    expect(kickTimeoutSecondsToMinutes(60)).toBe(1);
    expect(kickTimeoutSecondsToMinutes(90)).toBe(2);
    expect(kickTimeoutSecondsToMinutes(7 * 24 * 60 * 60)).toBe(10080);
    expect(kickTimeoutSecondsToMinutes(999999999)).toBe(10080);
  });
});
