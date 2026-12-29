import { describe, it, expect, afterEach } from "vitest";
import { WebcastEvent } from "tiktok-live-connector";
import {
  extractProtoText,
  parseTikTokAuthor,
  parseTikTokChatMessage,
  parseTikTokGiftMessage,
  parseTikTokSuperFanMessage,
  parseTikTokSubNotifyMessage,
  parseTikTokEvent,
  tiktokSendConfigured,
  getTikTokOwnerTwitch,
} from "../../src/lib/tiktokLive";

const now = Date.now();

describe("TikTok live parsers", () => {
  it("extracts text from protobuf pieces and default patterns", () => {
    expect(
      extractProtoText({
        pieces: [{ stringValue: "hello" }, { stringValue: " world" }],
      }),
    ).toBe("hello world");
    expect(extractProtoText({ pieces: ["hello", " world"] })).toBe(
      "hello world",
    );
    expect(extractProtoText({ defaultPattern: "joined Super Fan" })).toBe(
      "joined Super Fan",
    );
    expect(extractProtoText({ defaultPattern: "{0} subscribed" })).toBe("");
  });

  it("joins badge text pieces as string values", () => {
    const parsed = parseTikTokAuthor({
      id: "1",
      nickname: "User",
      badgeList: [
        {
          text: {
            pieces: [{ stringValue: "Top " }, { stringValue: "Gifter" }],
          },
        },
        {
          combine: {
            text: { pieces: [{ stringValue: "Loyal" }] },
          },
        },
      ],
    });
    expect(parsed.badges).toEqual(["Top Gifter", "Loyal"]);
    expect(parsed.badges).not.toContain("[object Object]");
  });

  it("parses chat messages with author and badges", () => {
    const msg = parseTikTokChatMessage({
      common: { msgId: "m1", createTime: String(now) },
      content: "hello tiktok",
      user: {
        id: "100",
        displayId: "someuser",
        nickname: "Some User",
        fansClub: { data: { level: 3, clubName: "Club" } },
        badgeList: [
          { combine: { text: { defaultPattern: "Top Gifter" } } },
          { str: { str: "ttlive_internal_badge" } },
        ],
      },
      userIdentity: {
        isModeratorOfAnchor: true,
        isSubscriberOfAnchor: true,
      },
    });
    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("m1");
    expect(msg!.author).toBe("Some User");
    expect(msg!.parts).toEqual([{ type: "text", text: "hello tiktok" }]);
    expect(msg!.authorIsModerator).toBe(true);
    expect(msg!.authorIsMember).toBe(true);
    expect(msg!.badges).toEqual(["Subscriber", "Club Lv. 3", "Top Gifter"]);
    expect(msg!.messageType).toBeUndefined();
  });

  it("ignores empty chat messages", () => {
    expect(
      parseTikTokChatMessage({ common: { msgId: "m1" }, content: "   " }),
    ).toBeNull();
  });

  it("parses gift messages with count and diamonds", () => {
    const msg = parseTikTokGiftMessage({
      common: { msgId: "g1", createTime: String(now / 1000) },
      user: { id: "5", displayId: "gifter", nickname: "Gifter" },
      gift: { id: "5655", name: "Rose", diamondCount: 1 },
      repeatCount: 5,
    });
    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("gift:g1");
    expect(msg!.messageType).toBe("gift");
    expect(msg!.giftName).toBe("Rose");
    expect(msg!.giftCount).toBe(5);
    expect(msg!.diamondCount).toBe(1);
    expect(msg!.diamondTotal).toBe(5);
    expect(msg!.parts).toEqual([{ type: "text", text: "Rose × 5" }]);
  });

  it("keys gift combo updates by group, sender, and gift instead of per-tick msgId", () => {
    const first = parseTikTokGiftMessage({
      common: { msgId: "g1", createTime: String(now) },
      groupId: "group-1",
      user: { id: "5", displayId: "gifter", nickname: "Gifter" },
      gift: { id: "5655", name: "Rose", diamondCount: 1 },
      repeatCount: 1,
    });
    const second = parseTikTokGiftMessage({
      common: { msgId: "g2", createTime: String(now + 1000) },
      groupId: "group-1",
      user: { id: "5", displayId: "gifter", nickname: "Gifter" },
      gift: { id: "5655", name: "Rose", diamondCount: 1 },
      repeatCount: 2,
    });
    const otherSender = parseTikTokGiftMessage({
      common: { msgId: "g3", createTime: String(now) },
      groupId: "group-1",
      user: { id: "6", displayId: "other", nickname: "Other" },
      gift: { id: "5655", name: "Rose", diamondCount: 1 },
      repeatCount: 1,
    });
    expect(first!.id).toBe(second!.id);
    expect(first!.id).toBe("gift:group-1:5:5655");
    expect(otherSender!.id).not.toBe(first!.id);
    expect(second!.giftCount).toBe(2);
    expect(second!.diamondTotal).toBe(2);

    const noGroup = parseTikTokGiftMessage({
      common: { msgId: "g4" },
      user: { id: "5", displayId: "gifter" },
      gift: { id: "5655", name: "Rose", diamondCount: 1 },
      repeatCount: 1,
    });
    expect(noGroup!.id).toBe("gift:g4");
  });

  it("falls back to extended gift info when the gift payload lacks metadata", () => {
    const msg = parseTikTokGiftMessage({
      common: { msgId: "g2" },
      user: { id: "5", nickname: "Gifter" },
      giftId: "1",
      extendedGiftInfo: { name: "TikTok", diamond_count: 10 },
    });
    expect(msg!.giftName).toBe("TikTok");
    expect(msg!.diamondTotal).toBe(10);
  });

  it("parses super fan and subscription events", () => {
    const superFan = parseTikTokSuperFanMessage(
      {
        common: { msgId: "s1" },
        user: { id: "7", nickname: "Fan" },
        content: { pieces: [{ stringValue: "Fan joined Super Fan" }] },
      },
      "superfanJoin",
    );
    expect(superFan!.messageType).toBe("superfan");
    expect(superFan!.parts[0].text).toBe("Fan joined Super Fan");

    const sub = parseTikTokSubNotifyMessage({
      common: { msgId: "sub1", displayText: { defaultPattern: "" } },
      messageType: 0,
      subMonth: "4",
      user: { id: "8", nickname: "Sub" },
    });
    expect(sub!.messageType).toBe("subscription");
    expect(sub!.parts[0].text).toBe("subscribed for 4 months");

    expect(
      parseTikTokSubNotifyMessage({
        common: { msgId: "sub2" },
        messageType: 13,
        user: { id: "8", nickname: "Sub" },
      }),
    ).toBeNull();
  });

  it("dispatches supported event names", () => {
    const data = {
      common: { msgId: "c1" },
      content: "hi",
      user: { id: "1", nickname: "A" },
    };
    expect(parseTikTokEvent(WebcastEvent.CHAT, data)?.parts[0].text).toBe("hi");
    expect(parseTikTokEvent(WebcastEvent.LIKE, data)).toBeNull();
    expect(parseTikTokEvent(WebcastEvent.FOLLOW, data)).toBeNull();
  });

  it("parses authors without badges safely", () => {
    expect(parseTikTokAuthor(undefined)).toEqual({
      author: "Unknown",
      authorChannelId: undefined,
    });
  });

  afterEach(() => {
    delete process.env.TIKTOK_API_KEY;
    delete process.env.TIKTOK_SESSION_ID;
    delete process.env.TIKTOK_OWNER_TWITCH;
  });

  it("reports send configuration only when key, session, and owner are set", () => {
    expect(tiktokSendConfigured()).toBe(false);
    process.env.TIKTOK_API_KEY = "key";
    expect(tiktokSendConfigured()).toBe(false);
    process.env.TIKTOK_SESSION_ID = "session";
    expect(tiktokSendConfigured()).toBe(false);
    process.env.TIKTOK_OWNER_TWITCH = "Streamer";
    expect(getTikTokOwnerTwitch()).toBe("streamer");
    expect(tiktokSendConfigured()).toBe(true);
  });
});
