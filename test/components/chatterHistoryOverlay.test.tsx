import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ChatterHistoryOverlay, {
  formatFollowAge,
} from "../../src/components/chat/shared/ChatterHistoryOverlay";
import { ModerationContext } from "../../src/contexts/ModerationContext";
import {
  getChannelFollowInfo,
  resolveBroadcasterId,
} from "../../src/lib/twitch";
import { getUserHistory } from "../../src/lib/chatHistoryStorage";
import type { TwitchMessage } from "../../src/lib/types";

vi.mock("../../src/lib/twitch", () => ({
  resolveBroadcasterId: vi.fn(),
  getChannelFollowInfo: vi.fn(),
}));

vi.mock("../../src/lib/chatHistoryStorage", () => ({
  getUserHistory: vi.fn(),
}));

vi.mock("../../src/lib/emotes", () => ({
  parseMessageWithEmotes: (text: string) => text,
}));

vi.mock("../../src/components/MessageBadges", () => ({
  default: () => null,
}));

const historyMessage = (overrides?: Partial<TwitchMessage>): TwitchMessage => ({
  id: "msg-1",
  platform: "twitch",
  author: "viewer",
  content: "hello",
  timestamp: new Date("2027-01-01T12:00:00Z"),
  userId: "user-1",
  authorColor: "#ffffff",
  mentionsUser: false,
  emotes: {},
  isBot: false,
  badges: {},
  badgeDetails: {},
  ...overrides,
});

describe("formatFollowAge", () => {
  it("formats minutes, hours, days, months, and years", () => {
    const now = new Date("2027-04-02T00:00:00Z");
    expect(formatFollowAge(new Date("2027-04-01T23:59:30Z"), now)).toBe(
      "less than a minute",
    );
    expect(formatFollowAge(new Date("2027-04-01T23:30:00Z"), now)).toBe(
      "30 minutes",
    );
    expect(formatFollowAge(new Date("2027-04-01T22:00:00Z"), now)).toBe(
      "2 hours",
    );
    expect(formatFollowAge(new Date("2027-03-30T00:00:00Z"), now)).toBe(
      "3 days",
    );
    expect(formatFollowAge(new Date("2027-01-02T00:00:00Z"), now)).toBe(
      "3 months",
    );
    expect(formatFollowAge(new Date("2025-01-02T00:00:00Z"), now)).toBe(
      "2 years, 3 months",
    );
  });
});

describe("ChatterHistoryOverlay follow info", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveBroadcasterId).mockImplementation(
      async (value: string) => {
        if (value === "channel" || value === "jose") return "owner-1";
        if (value === "viewer") return "user-1";
        return value;
      },
    );
    vi.mocked(getUserHistory).mockResolvedValue([historyMessage()]);
  });

  it("shows how long a Twitch viewer has followed the channel", async () => {
    vi.mocked(getChannelFollowInfo).mockResolvedValue({
      status: "following",
      followedAt: new Date(Date.now() - 3 * 86400000 - 2 * 3600000),
      userLogin: "viewer",
      userName: "Viewer",
    });

    render(
      <ModerationContext.Provider
        value={{
          isModerator: true,
          modModeActive: false,
          compactActions: false,
        }}
      >
        <ChatterHistoryOverlay
          author="viewer"
          channel="channel"
          platform="twitch"
          onClose={vi.fn()}
        />
      </ModerationContext.Provider>,
    );

    expect(await screen.findByText(/Following for/)).toBeInTheDocument();
    expect(screen.getByText(/3 days/)).toBeInTheDocument();
    expect(screen.getByText("Since")).toBeInTheDocument();
    expect(screen.getByText("First seen (recent history)")).toBeInTheDocument();
    expect(getChannelFollowInfo).toHaveBeenCalledWith("channel", "user-1");
  });

  it("shows not following when the viewer does not follow the channel", async () => {
    vi.mocked(getChannelFollowInfo).mockResolvedValue({
      status: "not_following",
    });

    render(
      <ModerationContext.Provider
        value={{
          isModerator: true,
          modModeActive: false,
          compactActions: false,
        }}
      >
        <ChatterHistoryOverlay
          author="viewer"
          channel="channel"
          platform="twitch"
          onClose={vi.fn()}
        />
      </ModerationContext.Provider>,
    );

    expect(
      await screen.findByText("Not following this channel"),
    ).toBeInTheDocument();
  });

  it("skips the follow lookup when the viewer is not a broadcaster or moderator", async () => {
    render(
      <ChatterHistoryOverlay
        author="viewer"
        channel="channel"
        platform="twitch"
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("Follow age unavailable"),
    ).toBeInTheDocument();
    expect(getChannelFollowInfo).not.toHaveBeenCalled();
  });

  it("clears the previous chatter id when re-targeted to another author", async () => {
    const onBanUser = vi.fn();
    vi.mocked(getUserHistory)
      .mockResolvedValueOnce([historyMessage({ author: "viewer" })])
      .mockReturnValueOnce(new Promise(() => {}));

    const { rerender } = render(
      <ModerationContext.Provider
        value={{
          isModerator: true,
          modModeActive: false,
          compactActions: false,
          onBanUser,
        }}
      >
        <ChatterHistoryOverlay
          author="viewer"
          channel="channel"
          platform="twitch"
          onClose={vi.fn()}
        />
      </ModerationContext.Provider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Ban/ })).not.toBeDisabled(),
    );

    rerender(
      <ModerationContext.Provider
        value={{
          isModerator: true,
          modModeActive: false,
          compactActions: false,
          onBanUser,
        }}
      >
        <ChatterHistoryOverlay
          author="other"
          channel="channel"
          platform="twitch"
          onClose={vi.fn()}
        />
      </ModerationContext.Provider>,
    );

    expect(screen.getByRole("button", { name: /Ban/ })).toBeDisabled();
  });

  it("waits for owner detection before the follow lookup", async () => {
    let resolveChannel!: (id: string) => void;
    vi.mocked(resolveBroadcasterId).mockImplementation((value: string) => {
      if (value === "viewer") return Promise.resolve("user-1");
      if (value === "channel") {
        return new Promise((resolve) => {
          resolveChannel = resolve;
        });
      }
      return Promise.resolve(value);
    });
    vi.mocked(getChannelFollowInfo).mockResolvedValue({
      status: "not_following",
    });

    render(
      <ModerationContext.Provider
        value={{
          isModerator: true,
          modModeActive: false,
          compactActions: false,
        }}
      >
        <ChatterHistoryOverlay
          author="viewer"
          channel="channel"
          platform="twitch"
          onClose={vi.fn()}
        />
      </ModerationContext.Provider>,
    );

    expect(
      await screen.findByText("Checking follow age..."),
    ).toBeInTheDocument();
    await act(async () => {
      await Promise.resolve();
    });
    expect(getChannelFollowInfo).not.toHaveBeenCalled();

    await act(async () => {
      resolveChannel("owner-1");
    });

    expect(
      await screen.findByText("Not following this channel"),
    ).toBeInTheDocument();
    expect(getChannelFollowInfo).toHaveBeenCalledWith("channel", "user-1");
  });

  it("shows channel owner by resolved id even when display name differs from login", async () => {
    vi.mocked(getUserHistory).mockResolvedValue([
      historyMessage({ author: "José", userId: "owner-1" }),
    ]);

    render(
      <ChatterHistoryOverlay
        author="José"
        channel="jose"
        platform="twitch"
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByText("Channel owner")).toBeInTheDocument();
    expect(getChannelFollowInfo).not.toHaveBeenCalled();
  });
});
