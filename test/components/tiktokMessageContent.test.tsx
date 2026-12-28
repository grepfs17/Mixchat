import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TikTokMessageContent } from "../../src/components/chat/shared/TikTokMessageContent";
import type { TikTokMessage } from "../../src/components/chat/unified/types";

function makeMessage(overrides: Partial<TikTokMessage> = {}): TikTokMessage {
  return {
    id: "m1",
    author: "Some User",
    parts: [{ type: "text", text: "hello" }],
    timestamp: new Date("2026-01-01T12:00:00Z"),
    ...overrides,
  };
}

describe("TikTokMessageContent", () => {
  it("renders author, text, and badge labels without an avatar image", () => {
    const { container } = render(
      <TikTokMessageContent
        msg={makeMessage({
          badges: ["Subscriber", "Fan Club Lv. 2"],
        })}
        showPlatformTag
      />,
    );
    expect(screen.getByText("Some User")).toBeInTheDocument();
    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(screen.getByText("Subscriber")).toBeInTheDocument();
    expect(screen.getByText("Fan Club Lv. 2")).toBeInTheDocument();
    expect(container.querySelector("img.avatar")).toBeNull();
    expect(container.querySelector(".platform-tag.tiktok")).not.toBeNull();
  });

  it("renders gift events with count and diamond total", () => {
    render(
      <TikTokMessageContent
        msg={makeMessage({
          messageType: "gift",
          giftName: "Rose",
          giftCount: 3,
          diamondCount: 1,
          diamondTotal: 3,
          parts: [{ type: "text", text: "Rose × 3" }],
        })}
      />,
    );
    expect(screen.getByText("TIKTOK GIFT")).toBeInTheDocument();
    expect(screen.getByText("[3 diamonds]")).toBeInTheDocument();
    expect(screen.getByText("Rose × 3")).toBeInTheDocument();
  });

  it("renders super fan events", () => {
    render(
      <TikTokMessageContent
        msg={makeMessage({
          messageType: "superfan",
          parts: [{ type: "text", text: "joined Super Fan" }],
        })}
      />,
    );
    expect(screen.getByText("SUPER FAN")).toBeInTheDocument();
    expect(screen.getByText("joined Super Fan")).toBeInTheDocument();
  });
});
