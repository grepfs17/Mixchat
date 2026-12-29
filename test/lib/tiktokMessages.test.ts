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

  it("does not drop an optimistic message when another author posts the same text", () => {
    const optimistic = msg({
      id: "opt",
      author: "You",
      authorChannelId: "someuser",
      optimistic: true,
    });
    const sameTextOtherAuthor = msg({
      id: "real",
      author: "Someone Else",
      authorChannelId: "otheruser",
    });
    expect(
      getUnmatchedTikTokOptimistic([sameTextOtherAuthor], [optimistic]),
    ).toEqual([optimistic]);

    const sameAuthor = msg({
      id: "real",
      author: "Some User",
      authorChannelId: "someuser",
    });
    expect(getUnmatchedTikTokOptimistic([sameAuthor], [optimistic])).toEqual(
      [],
    );
  });
});
