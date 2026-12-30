import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useChatAppState } from "../../src/hooks/chat/useChatAppState";
import { useModeration } from "../../src/hooks/chat/chatAppStateHelpers/useModeration";
import type { PlatformSession } from "../../src/lib/types";

vi.mock("../../src/hooks/chat/useTwitchChat", () => ({
  useTwitchChat: () => ({
    sendMessage: vi.fn(),
    slowModeWaitTime: null,
    followerModeMinutes: null,
  }),
}));

vi.mock("../../src/hooks/chat/eventSubHelpers/useRaidDetection", () => ({
  useRaidDetection: vi.fn(),
}));

vi.mock("../../src/lib/emotes", async () => {
  const actual = await vi.importActual<typeof import("../../src/lib/emotes")>(
    "../../src/lib/emotes",
  );
  return {
    ...actual,
    initializeEmotes: vi.fn().mockResolvedValue(undefined),
    clearEmoteCacheStorage: vi.fn(),
    subscribeTo7TVUpdates: vi.fn().mockReturnValue(vi.fn()),
  };
});

vi.mock("../../src/lib/badges", () => ({
  initializeBadges: vi.fn().mockResolvedValue(undefined),
  clearBadgeCache: vi.fn(),
}));

vi.mock("../../src/lib/twitch", () => ({
  getStreamStatus: vi.fn().mockResolvedValue(null),
  getRecentMessages: vi.fn().mockResolvedValue([]),
  deleteTwitchMessage: vi.fn(),
  createBan: vi.fn(),
  checkUserModStatus: vi.fn().mockResolvedValue(false),
  sendHelixMessage: vi.fn(),
  resolveBroadcasterId: vi.fn(),
  removeBan: vi.fn(),
  clearChat: vi.fn(),
  getChannelInfo: vi.fn().mockResolvedValue(null),
  updateChannelInfo: vi.fn(),
  searchCategories: vi.fn().mockResolvedValue([]),
  isFollowingChannel: vi.fn().mockResolvedValue(false),
  getAllFollowedChannels: vi.fn().mockResolvedValue([]),
  getActiveTwitchPoll: vi.fn().mockResolvedValue(null),
  getActiveTwitchPrediction: vi.fn().mockResolvedValue(null),
  getActiveTwitchHypeTrain: vi.fn().mockResolvedValue(null),
}));

const createTwitchSession = (
  overrides?: Partial<PlatformSession>,
): PlatformSession => ({
  platform: "twitch",
  accessToken: "test-token",
  userId: "user-123",
  displayName: "TestUser",
  username: "testuser",
  profileImageUrl: "https://example.com/avatar.png",
  ...overrides,
});

describe("useChatAppState - auto moderator mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("activates mod mode when modModeTarget is twitch on own channel", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "broadcaster-123",
        selectedTwitchChannelName: "testuser",
        selectedTwitchChannelDisplayName: "TestUser",
        twitchSession: createTwitchSession(),
        modModeTarget: "twitch",
      }),
    );

    await waitFor(() => {
      expect(result.current.isModerator).toBe(true);
      expect(result.current.modModeActive).toBe(true);
    });
  });

  it("activates mod mode when modModeTarget is both on own channel", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "user-123",
        selectedTwitchChannelName: "someothername",
        selectedTwitchChannelDisplayName: "SomeOtherName",
        twitchSession: createTwitchSession(),
        modModeTarget: "both",
      }),
    );

    await waitFor(() => {
      expect(result.current.isModerator).toBe(true);
      expect(result.current.modModeActive).toBe(true);
    });
  });

  it("does not activate mod mode when modModeTarget is off on own channel", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "broadcaster-123",
        selectedTwitchChannelName: "testuser",
        selectedTwitchChannelDisplayName: "TestUser",
        twitchSession: createTwitchSession(),
        modModeTarget: "off",
      }),
    );

    await waitFor(() => {
      expect(result.current.isModerator).toBe(true);
      expect(result.current.modModeActive).toBe(false);
    });
  });

  it("does not auto-activate mod mode for another channel", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "broadcaster-456",
        selectedTwitchChannelName: "anotheruser",
        selectedTwitchChannelDisplayName: "AnotherUser",
        twitchSession: createTwitchSession(),
      }),
    );

    await waitFor(() => {
      expect(result.current.modModeActive).toBe(false);
    });
  });

  it("does not auto-activate mod mode when not logged in", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: false,
        selectedTwitchChannel: "broadcaster-123",
        selectedTwitchChannelName: "testuser",
        selectedTwitchChannelDisplayName: "TestUser",
        twitchSession: undefined,
      }),
    );

    await waitFor(() => {
      expect(result.current.modModeActive).toBe(false);
    });
  });
});

describe("useModeration - own badge moderation status", () => {
  function moderationOptions() {
    return {
      twitchSession: createTwitchSession(),
      selectedTwitchChannel: "broadcaster-123",
      selectedTwitchChannelName: "somechannel",
      setMessages: vi.fn(),
      setNotification: vi.fn(),
      notificationIdRef: { current: 0 },
      setPendingRaid: vi.fn(),
      setIsRaidInitiator: vi.fn(),
    };
  }

  it("keeps moderator status when the own badge is lead_moderator", () => {
    const { result } = renderHook(() => useModeration(moderationOptions()));

    act(() => {
      result.current.handleOwnBadgesLoaded(
        { lead_moderator: "https://example.com/lead.png" },
        {
          lead_moderator: {
            url: "https://example.com/lead.png",
            title: "Lead Moderator",
          },
        },
      );
    });

    expect(result.current.isModerator).toBe(true);
    expect(result.current.isLeadModerator).toBe(true);
  });

  it("keeps moderator status when the own badge is moderator", () => {
    const { result } = renderHook(() => useModeration(moderationOptions()));

    act(() => {
      result.current.handleOwnBadgesLoaded(
        { moderator: "https://example.com/mod.png" },
        {
          moderator: {
            url: "https://example.com/mod.png",
            title: "Moderator",
          },
        },
      );
    });

    expect(result.current.isModerator).toBe(true);
    expect(result.current.isLeadModerator).toBe(false);
  });
});
