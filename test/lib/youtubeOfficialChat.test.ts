import { describe, expect, it } from "vitest";
import {
  isOfficialChatEnded,
  parseOfficialBan,
  parseOfficialChatMessage,
  parseOfficialDeletion,
  parseOfficialTombstone,
} from "../../src/lib/youtubeOfficialChat";

const author = {
  channelId: "UC-alice",
  displayName: "Alice",
  profileImageUrl: "https://example.com/alice.png",
  isChatOwner: false,
  isChatModerator: true,
  isChatSponsor: true,
};

describe("parseOfficialChatMessage", () => {
  it("maps a text message", () => {
    const message = parseOfficialChatMessage({
      id: "msg-1",
      snippet: {
        type: "textMessageEvent",
        publishedAt: "2026-12-01T12:00:00.000Z",
        displayMessage: "hello chat",
        textMessageDetails: { messageText: "hello chat" },
      },
      authorDetails: author,
    });

    expect(message).toMatchObject({
      id: "msg-1",
      author: "Alice",
      authorChannelId: "UC-alice",
      authorIsModerator: true,
      authorIsOwner: undefined,
      authorIsMember: true,
      parts: [{ type: "text", text: "hello chat" }],
    });
    expect(message?.timestamp.toISOString()).toBe("2026-12-01T12:00:00.000Z");
  });

  it("maps a Super Chat", () => {
    const message = parseOfficialChatMessage({
      id: "msg-2",
      snippet: {
        type: "superChatEvent",
        publishedAt: "2026-12-01T12:00:00.000Z",
        displayMessage: "great stream",
        superChatDetails: {
          amountDisplayString: "$5.00",
          userComment: "great stream",
          tier: 3,
        },
      },
      authorDetails: author,
    });

    expect(message?.superchat?.amount).toBe("$5.00");
    expect(message?.superchat?.color).toBe("#00bfa5");
    expect(message?.parts).toEqual([{ type: "text", text: "great stream" }]);
  });

  it("maps a membership milestone", () => {
    const message = parseOfficialChatMessage({
      id: "msg-3",
      snippet: {
        type: "memberMilestoneChatEvent",
        publishedAt: "2026-12-01T12:00:00.000Z",
        displayMessage: "6 months!",
        memberMilestoneChatDetails: {
          memberLevelName: "Member",
          memberMonth: 6,
          userComment: "6 months!",
        },
      },
      authorDetails: author,
    });

    expect(message?.messageType).toBe("membership");
    expect(message?.superchat?.amount).toBe("Member");
    expect(message?.parts).toEqual([{ type: "text", text: "6 months!" }]);
  });

  it("maps a membership gift purchase", () => {
    const message = parseOfficialChatMessage({
      id: "msg-4",
      snippet: {
        type: "membershipGiftingEvent",
        publishedAt: "2026-12-01T12:00:00.000Z",
        displayMessage: "gifted 5 memberships",
        membershipGiftingDetails: {
          giftMembershipsCount: 5,
          giftMembershipsLevelName: "Member",
        },
      },
      authorDetails: author,
    });

    expect(message?.messageType).toBe("gift-purchase");
    expect(message?.giftCount).toBe(5);
    expect(message?.superchat?.amount).toBe("5 gifts");
  });

  it("maps a poll to readable text", () => {
    const message = parseOfficialChatMessage({
      id: "msg-5",
      snippet: {
        type: "pollEvent",
        publishedAt: "2026-12-01T12:00:00.000Z",
        displayMessage: "best map?",
        pollDetails: {
          metadata: {
            questionText: "best map?",
            options: [
              { optionText: "Dust", tally: 3 },
              { optionText: "Mirage", tally: 1 },
            ],
          },
        },
      },
      authorDetails: author,
    });

    expect(message?.messageType).toBe("poll");
    expect(message?.parts).toEqual([
      { type: "text", text: "best map? - Dust: 3 | Mirage: 1" },
    ]);
  });

  it("ignores events handled separately", () => {
    expect(
      parseOfficialChatMessage({
        id: "msg-6",
        snippet: { type: "messageDeletedEvent" },
      }),
    ).toBeNull();
    expect(
      parseOfficialChatMessage({
        id: "msg-7",
        snippet: { type: "userBannedEvent" },
      }),
    ).toBeNull();
  });
});

describe("parseOfficialDeletion", () => {
  it("maps a deleted message", () => {
    expect(
      parseOfficialDeletion({
        snippet: {
          type: "messageDeletedEvent",
          messageDeletedDetails: { deletedMessageId: "msg-1" },
        },
      }),
    ).toEqual({
      messageId: "msg-1",
      deletedByText: "Message deleted by a moderator",
    });
  });

  it("maps a retracted message", () => {
    expect(
      parseOfficialDeletion({
        snippet: {
          type: "messageRetractedEvent",
          messageRetractedDetails: { retractedMessageId: "msg-2" },
        },
      }),
    ).toEqual({
      messageId: "msg-2",
      deletedByText: "Message retracted",
    });
  });
});

describe("parseOfficialTombstone", () => {
  it("returns the removed message id", () => {
    expect(
      parseOfficialTombstone({
        id: "msg-8",
        snippet: { type: "tombstone" },
      }),
    ).toBe("msg-8");
    expect(
      parseOfficialTombstone({
        id: "msg-9",
        snippet: { type: "textMessageEvent" },
      }),
    ).toBeNull();
  });
});

describe("parseOfficialBan", () => {
  it("returns the banned viewer", () => {
    expect(
      parseOfficialBan({
        snippet: {
          type: "userBannedEvent",
          userBannedDetails: {
            bannedUserDetails: {
              channelId: "UC-bob",
              displayName: "Bob",
            },
            banType: "temporary",
            banDurationSeconds: 300,
          },
        },
      }),
    ).toEqual({
      channelId: "UC-bob",
      author: "Bob",
      banType: "temporary",
      durationSeconds: 300,
    });
  });
});

describe("isOfficialChatEnded", () => {
  it("detects the end event", () => {
    expect(
      isOfficialChatEnded({ snippet: { type: "chatEndedEvent" } }),
    ).toBe(true);
    expect(
      isOfficialChatEnded({ snippet: { type: "textMessageEvent" } }),
    ).toBe(false);
  });
});
