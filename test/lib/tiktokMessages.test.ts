import { describe, it, expect } from "vitest";
import {
  getTikTokMessageKey,
  getTikTokMessageText,
  getUnmatchedTikTokOptimistic,
} from "../../src/lib/tiktokMessages";
import type { TikTokMessage } from "../../src/lib/tiktokTypes";

function msg(overrides: Partial<TikTokMessage> = {}): TikTokMessage {
  return {
    id: "1",
    author: "User",
    parts: [{ type: "text", text: "hello" }],
    timestamp: new Date(),
    ...overrides,
  };
}

describe("tiktokMessages helpers", () => {
  it("extracts message text from parts", () => {
    expect(
      getTikTokMessageText(msg({ parts: [{ type: "text", text: "hi" }] })),
    ).toBe("hi");
  });

  it("keys messages by author identity, text, and message type", () => {
    const self = msg({
      author: "You",
      authorChannelId: "someuser",
    });
    const real = msg({
      author: "Some User",
      authorChannelId: "SomeUser",
    });
    const other = msg({
      author: "Other",
      authorChannelId: "otheruser",
    });
    expect(getTikTokMessageKey(self)).toBe(getTikTokMessageKey(real));
    expect(getTikTokMessageKey(self)).not.toBe(getTikTokMessageKey(other));
  });

  it("does not drop an optimistic message when another author posted the same text earlier", () => {
    const now = Date.now();
    const optimistic = msg({
      id: "opt",
      author: "You",
      authorChannelId: "someuser",
      timestamp: new Date(now),
      optimistic: true,
    });
    const sameTextOtherAuthor = msg({
      id: "real",
      author: "Someone Else",
      authorChannelId: "otheruser",
      timestamp: new Date(now - 5 * 60_000),
    });
    expect(
      getUnmatchedTikTokOptimistic([sameTextOtherAuthor], [optimistic]),
    ).toEqual([optimistic]);

    const sameAuthor = msg({
      id: "real",
      author: "Some User",
      authorChannelId: "someuser",
      timestamp: new Date(now - 5 * 60_000),
    });
    expect(getUnmatchedTikTokOptimistic([sameAuthor], [optimistic])).toEqual(
      [],
    );
  });

  it("reconciles an optimistic message when the sending account differs from the linked handle", () => {
    const now = Date.now();
    const optimistic = msg({
      id: "opt",
      author: "You",
      authorChannelId: "linkedcreator",
      timestamp: new Date(now),
      optimistic: true,
    });
    const echo = msg({
      id: "real",
      author: "Session Account",
      authorChannelId: "sessionaccount",
      timestamp: new Date(now + 3000),
    });
    expect(getUnmatchedTikTokOptimistic([echo], [optimistic])).toEqual([]);
  });

  it("expires unmatched optimistic messages after the TTL", () => {
    const optimistic = msg({
      id: "opt",
      author: "You",
      authorChannelId: "linkedcreator",
      timestamp: new Date(Date.now() - 61_000),
      optimistic: true,
    });
    expect(getUnmatchedTikTokOptimistic([], [optimistic])).toEqual([]);
  });
});
