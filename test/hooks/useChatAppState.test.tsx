import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useChatAppState } from "../../src/hooks/chat/useChatAppState";
import { useModeration } from "../../src/hooks/chat/chatAppStateHelpers/useModeration";
import { sendTwitchIrcAction } from "../../src/lib/twitchIrcAction";
import type { PlatformSession } from "../../src/lib/types";
import {
  sendHelixMessage,
  sendAnnouncement,
  resolveBroadcasterId,
  updateChannelInfo,
  searchCategories,
  addChannelModerator,
  removeChannelModerator,
  addChannelVip,
  removeChannelVip,
  updateChatSettings,
  startTwitchCommercial,
} from "../../src/lib/twitch";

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
  sendAnnouncement: vi.fn(),
  addChannelModerator: vi.fn(),
  removeChannelModerator: vi.fn(),
  addChannelVip: vi.fn(),
  removeChannelVip: vi.fn(),
  updateChatSettings: vi.fn(),
  startTwitchCommercial: vi.fn(),
}));

vi.mock("../../src/lib/twitchIrcAction", () => ({
  sendTwitchIrcAction: vi.fn(),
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

describe("useChatAppState - send failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("surfaces the Twitch rejection reason in the notification", async () => {
    vi.mocked(sendHelixMessage).mockRejectedValueOnce(
      new Error("Message not sent: Blocked term"),
    );
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "broadcaster-123",
        selectedTwitchChannelName: "streamer",
        selectedTwitchChannelDisplayName: "Streamer",
        twitchSession: createTwitchSession(),
      }),
    );

    await act(async () => {
      await result.current.handleSendMessage("bad word", ["twitch"]);
    });

    expect(result.current.notification?.message).toBe(
      "Message not sent: Blocked term",
    );
  });

  it("passes reply context through when sending /me", async () => {
    const { result } = renderHook(() =>
      useChatAppState({
        twitchConnected: true,
        selectedTwitchChannel: "broadcaster-123",
        selectedTwitchChannelName: "streamer",
        selectedTwitchChannelDisplayName: "Streamer",
        twitchSession: createTwitchSession(),
      }),
    );

    act(() => {
      result.current.setReplyingTo({
        id: "parent-1",
        platform: "twitch",
        author: "someone",
        content: "earlier message",
        timestamp: new Date(),
        userId: "other-user",
        mentionsUser: false,
        emotes: {},
        isBot: false,
        badges: {},
        badgeDetails: {},
      });
    });

    await act(async () => {
      await result.current.handleSendMessage("/me waves", ["twitch"]);
    });

    expect(sendTwitchIrcAction).toHaveBeenCalledWith({
      channelName: "streamer",
      username: "testuser",
      accessToken: "test-token",
      message: "waves",
      replyParentMessageId: "parent-1",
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

describe("useModeration - chat slash commands", () => {
  function options() {
    return {
      twitchSession: createTwitchSession(),
      selectedTwitchChannel: "broadcaster-123",
      selectedTwitchChannelName: "testuser",
      setMessages: vi.fn(),
      setNotification: vi.fn(),
      notificationIdRef: { current: 0 },
      setPendingRaid: vi.fn(),
      setIsRaidInitiator: vi.fn(),
      setStreamTitle: vi.fn(),
      setStreamGameName: vi.fn(),
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveBroadcasterId).mockResolvedValue("target-1");
    vi.mocked(updateChannelInfo).mockResolvedValue(true);
    vi.mocked(searchCategories).mockResolvedValue([
      { id: "game-1", name: "Hades" },
    ]);
    vi.mocked(startTwitchCommercial).mockResolvedValue({
      length: 90,
      message: "Commercial started",
      retry_after: 180,
    });
  });

  it("sends /me as a Twitch IRC action message", async () => {
    const { result } = renderHook(() => useModeration(options()));

    const res = await result.current.handleModCommand("/me dances");

    expect(res).toEqual({ handled: true });
    expect(sendTwitchIrcAction).toHaveBeenCalledWith({
      channelName: "testuser",
      username: "testuser",
      accessToken: "test-token",
      message: "dances",
      replyParentMessageId: undefined,
    });
  });

  it("forwards reply context when sending /me", async () => {
    const { result } = renderHook(() => useModeration(options()));

    const res = await result.current.handleModCommand("/me dances", "parent-1");

    expect(res).toEqual({ handled: true });
    expect(sendTwitchIrcAction).toHaveBeenCalledWith({
      channelName: "testuser",
      username: "testuser",
      accessToken: "test-token",
      message: "dances",
      replyParentMessageId: "parent-1",
    });
  });

  it("rejects /me when the session has no Twitch login", async () => {
    const opts = {
      ...options(),
      twitchSession: createTwitchSession({
        username: undefined,
        displayName: "Display Name",
      }),
    };
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/me waves");

    expect(res).toEqual({
      handled: true,
      error: "Twitch username unavailable. Reconnect Twitch to send /me.",
    });
    expect(sendTwitchIrcAction).not.toHaveBeenCalled();
  });

  it("updates the stream title with /title", async () => {
    const opts = options();
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/title New title");

    expect(res).toEqual({ handled: true });
    expect(updateChannelInfo).toHaveBeenCalledWith(
      "test-token",
      import.meta.env.PUBLIC_TWITCH_CLIENT_ID,
      "broadcaster-123",
      { title: "New title" },
    );
    expect(opts.setStreamTitle).toHaveBeenCalledWith("New title");
  });

  it("resolves and updates the stream category with /game", async () => {
    const opts = options();
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/game Hades");

    expect(res).toEqual({ handled: true });
    expect(searchCategories).toHaveBeenCalledWith(
      "test-token",
      import.meta.env.PUBLIC_TWITCH_CLIENT_ID,
      "Hades",
    );
    expect(updateChannelInfo).toHaveBeenCalledWith(
      "test-token",
      import.meta.env.PUBLIC_TWITCH_CLIENT_ID,
      "broadcaster-123",
      { gameId: "game-1" },
    );
    expect(opts.setStreamGameName).toHaveBeenCalledWith("Hades");
  });

  it("surfaces category search failures instead of reporting not found", async () => {
    vi.mocked(searchCategories).mockRejectedValueOnce(
      new Error("Failed to search categories: 502 Bad Gateway"),
    );
    const { result } = renderHook(() => useModeration(options()));

    const res = await result.current.handleModCommand("/game Hades");

    expect(res).toEqual({
      handled: true,
      error: "Failed to search categories: 502 Bad Gateway",
    });
    expect(updateChannelInfo).not.toHaveBeenCalled();
  });

  it("rejects /game when no category name matches exactly", async () => {
    vi.mocked(searchCategories).mockResolvedValue([
      { id: "game-1", name: "Hades" },
    ]);
    const opts = options();
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/game Hades II");

    expect(res).toEqual({
      handled: true,
      error: "Category not found: Hades II",
    });
    expect(updateChannelInfo).not.toHaveBeenCalled();
    expect(opts.setStreamGameName).not.toHaveBeenCalled();
  });

  it("surfaces /me send failures as handled errors", async () => {
    vi.mocked(sendTwitchIrcAction).mockRejectedValueOnce(
      new Error("Twitch IRC authentication failed"),
    );
    const { result } = renderHook(() => useModeration(options()));

    const res = await result.current.handleModCommand("/me bad word");

    expect(res).toEqual({
      handled: true,
      error: "Twitch IRC authentication failed",
    });
  });

  it("adds and removes moderators with /mod and /unmod", async () => {
    const { result } = renderHook(() => useModeration(options()));

    await result.current.handleModCommand("/mod target");
    await result.current.handleModCommand("/unmod target");

    expect(addChannelModerator).toHaveBeenCalledWith(
      "broadcaster-123",
      "target-1",
    );
    expect(removeChannelModerator).toHaveBeenCalledWith(
      "broadcaster-123",
      "target-1",
    );
  });

  it("adds and removes VIPs with /vip and /unvip", async () => {
    const { result } = renderHook(() => useModeration(options()));

    await result.current.handleModCommand("/vip target");
    await result.current.handleModCommand("/unvip target");

    expect(addChannelVip).toHaveBeenCalledWith("broadcaster-123", "target-1");
    expect(removeChannelVip).toHaveBeenCalledWith(
      "broadcaster-123",
      "target-1",
    );
  });

  it("switches slow mode and subscribers-only mode", async () => {
    const { result } = renderHook(() => useModeration(options()));

    await result.current.handleModCommand("/slow 45");
    expect(updateChatSettings).toHaveBeenLastCalledWith(
      "broadcaster-123",
      "user-123",
      { slow_mode: true, slow_mode_wait_time: 45 },
    );

    await result.current.handleModCommand("/slowoff");
    expect(updateChatSettings).toHaveBeenLastCalledWith(
      "broadcaster-123",
      "user-123",
      { slow_mode: false },
    );

    await result.current.handleModCommand("/subscribers");
    expect(updateChatSettings).toHaveBeenLastCalledWith(
      "broadcaster-123",
      "user-123",
      { subscriber_mode: true },
    );

    await result.current.handleModCommand("/subscribersoff");
    expect(updateChatSettings).toHaveBeenLastCalledWith(
      "broadcaster-123",
      "user-123",
      { subscriber_mode: false },
    );
  });

  it("runs a commercial with /commercial", async () => {
    const { result } = renderHook(() => useModeration(options()));

    const res = await result.current.handleModCommand("/commercial 90");

    expect(res).toEqual({ handled: true });
    expect(startTwitchCommercial).toHaveBeenCalledWith("broadcaster-123", 90);
  });

  it("parses an optional color for /announce", async () => {
    const { result } = renderHook(() => useModeration(options()));

    await result.current.handleModCommand("/announce purple hello chat");

    expect(sendAnnouncement).toHaveBeenCalledWith(
      "broadcaster-123",
      "user-123",
      "hello chat",
      "purple",
    );
  });

  it("sends moderator chat commands to Twitch without a client-side badge gate", async () => {
    const opts = {
      ...options(),
      twitchSession: createTwitchSession({
        username: "viewer",
        displayName: "Viewer",
      }),
      selectedTwitchChannelName: "someoneelse",
    };
    const { result } = renderHook(() => useModeration(opts));

    for (const command of [
      "/slow 45",
      "/slowoff",
      "/subscribers",
      "/subscribersoff",
    ]) {
      const res = await result.current.handleModCommand(command);
      expect(res).toEqual({ handled: true });
    }
    await result.current.handleModCommand("/announce hello");

    expect(updateChatSettings).toHaveBeenCalledTimes(4);
    expect(sendAnnouncement).toHaveBeenCalledWith(
      "broadcaster-123",
      "user-123",
      "hello",
      undefined,
    );
  });

  it("surfaces Twitch permission errors from moderator chat commands", async () => {
    vi.mocked(updateChatSettings).mockRejectedValueOnce(
      new Error("Failed to update chat settings: 403 Forbidden"),
    );
    const opts = {
      ...options(),
      twitchSession: createTwitchSession({
        username: "viewer",
        displayName: "Viewer",
      }),
      selectedTwitchChannelName: "someoneelse",
    };
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/slow 45");

    expect(res).toEqual({
      handled: true,
      error: "Failed to update chat settings: 403 Forbidden",
    });
  });

  it("allows moderators to change chat settings", async () => {
    const opts = {
      ...options(),
      twitchSession: createTwitchSession({
        username: "viewer",
        displayName: "Viewer",
      }),
      selectedTwitchChannelName: "someoneelse",
    };
    const { result } = renderHook(() => useModeration(opts));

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

    const res = await result.current.handleModCommand("/slow 30");

    expect(res).toEqual({ handled: true });
    expect(updateChatSettings).toHaveBeenCalledWith(
      "broadcaster-123",
      "user-123",
      { slow_mode: true, slow_mode_wait_time: 30 },
    );
  });

  it("allows regular viewers to send /me action messages", async () => {
    const opts = {
      ...options(),
      twitchSession: createTwitchSession({
        username: "viewer",
        displayName: "Viewer",
      }),
      selectedTwitchChannelName: "someoneelse",
    };
    const { result } = renderHook(() => useModeration(opts));

    const res = await result.current.handleModCommand("/me waves");

    expect(res).toEqual({ handled: true });
    expect(sendTwitchIrcAction).toHaveBeenCalledWith({
      channelName: "someoneelse",
      username: "viewer",
      accessToken: "test-token",
      message: "waves",
      replyParentMessageId: undefined,
    });
  });
});
