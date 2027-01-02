import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getStreamStatuses,
  getRecentMessages,
  pinTwitchMessage,
  unpinTwitchMessage,
  getPinnedTwitchMessageId,
  createTwitchPoll,
  endTwitchPoll,
  getActiveTwitchPoll,
  createTwitchPrediction,
  updateTwitchPrediction,
  getActiveTwitchPrediction,
  getActiveTwitchHypeTrain,
  getTwitchAdSchedule,
  snoozeTwitchNextAd,
  startTwitchCommercial,
  sendHelixMessage,
  searchCategories,
  updateChannelInfo,
  getChannelFollowInfo,
  updateChatSettings,
  addChannelModerator,
  removeChannelModerator,
  addChannelVip,
  removeChannelVip,
  type TwitchAdSchedule,
} from "../../src/lib/twitch";

describe("twitch lib mocked HTTP tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("getStreamStatuses returns correct live/offline mapping", async () => {
    // Stub fetch to return one live stream for user '1'
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              user_id: "1",
              title: "Live Stream",
              viewer_count: 123,
              started_at: "2024-01-01T00:00:00Z",
            },
          ],
        }),
      }),
    );

    const result = await getStreamStatuses("token", "client", ["1", "2"]);

    expect(result["1"]).toBeDefined();
    expect(result["1"].isLive).toBe(true);
    expect(result["1"].title).toBe("Live Stream");
    expect(result["1"].viewerCount).toBe(123);

    expect(result["2"]).toBeDefined();
    expect(result["2"].isLive).toBe(false);
  });

  it("getRecentMessages parses raw IRC messages", async () => {
    const rawMsg = `@badge-info=;badges=moderator/1;color=#1E90FF;display-name=Mod;emotes=;tmi-sent-ts=${Date.now()};user-id=456 :mod!mod@mod.tmi.twitch.tv PRIVMSG #channel :Hello there`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messages: [rawMsg] }),
      }),
    );

    const messages = await getRecentMessages("channel");
    expect(messages).toHaveLength(1);
    const m = messages[0];
    expect(m.author).toBe("Mod");
    expect(m.content).toBe("Hello there");
    expect(m.userId).toBe("456");
    expect(m.isPreloaded).toBe(true);
  });

  it("getRecentMessages parses the gifs tag on preloaded messages", async () => {
    const rawMsg = `@badge-info=;badges=;color=;display-name=Viewer;emotes=;gifs=0-23|gifid123|https://media.giphy.com/media/gifid123/giphy.gif;tmi-sent-ts=${Date.now()};user-id=789 :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #channel :[YAY Yes GIF by Author]`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messages: [rawMsg] }),
      }),
    );

    const messages = await getRecentMessages("channel");
    expect(messages).toHaveLength(1);
    const m = messages[0];
    expect(m.gifs).toEqual([
      {
        id: "gifid123",
        url: "https://media.giphy.com/media/gifid123/giphy.gif",
        start: 0,
        end: 23,
      },
    ]);
  });

  it("getRecentMessages shifts gif ranges when stripping a reply prefix", async () => {
    const content = "[YAY Yes GIF by Author]";
    const rawMsg = `@reply-parent-msg-id=parent1;reply-parent-display-name=Mod;reply-parent-msg-body=p%20w;badges=;color=;display-name=Viewer;emotes=;gifs=5-28|gifid123|https://media.giphy.com/media/gifid123/giphy.gif;tmi-sent-ts=${Date.now()};user-id=789 :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #channel :@mod ${content}`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messages: [rawMsg] }),
      }),
    );

    const messages = await getRecentMessages("channel");
    expect(messages).toHaveLength(1);
    const m = messages[0];
    expect(m.content).toBe(content);
    expect(m.gifs).toEqual([
      {
        id: "gifid123",
        url: "https://media.giphy.com/media/gifid123/giphy.gif",
        start: 0,
        end: 23,
      },
    ]);
  });

  it("getRecentMessages returns empty array on non-ok response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );
    const messages = await getRecentMessages("channel");
    expect(messages).toEqual([]);
  });

  it("pinTwitchMessage puts the message id to the pin endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const result = await pinTwitchMessage("123", "456", "msg-1");

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=123&moderator_id=456",
    );
    expect(opts.method).toBe("PUT");
    expect(JSON.parse(opts.body)).toEqual({ message_id: "msg-1" });
  });

  it("getPinnedTwitchMessageId returns the pinned message id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ message_id: "msg-1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getPinnedTwitchMessageId("123", "456");

    expect(result).toBe("msg-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=123&moderator_id=456",
    );
  });

  it("getPinnedTwitchMessageId returns null when nothing is pinned", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) }),
    );

    const result = await getPinnedTwitchMessageId("123", "456");
    expect(result).toBeNull();
  });

  it("unpinTwitchMessage deletes the pin with the message id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const result = await unpinTwitchMessage("123", "456", "msg-1");

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "/api/twitch-proxy?path=/helix/chat/pins&broadcaster_id=123&moderator_id=456&message_id=msg-1",
    );
    expect(opts.method).toBe("DELETE");
  });
});

describe("twitch poll API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("createTwitchPoll posts the poll config to the proxy", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "poll-1",
            title: "Pick one",
            status: "ACTIVE",
            started_at: "2026-01-01T00:00:00Z",
            ends_at: "2026-01-01T00:05:00Z",
            choices: [
              { id: "a", title: "A", votes: 0 },
              { id: "b", title: "B", votes: 0 },
            ],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const poll = await createTwitchPoll("123", {
      title: " Pick one ",
      choices: [" A ", " B "],
      duration: 300,
      channelPointsVoting: false,
      channelPointsPerVote: 100,
      bitsVoting: false,
      bitsPerVote: 100,
    });

    expect(poll.id).toBe("poll-1");
    expect(poll.totalVotes).toBe(0);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/twitch-proxy?path=/helix/polls");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({
      broadcaster_id: "123",
      title: "Pick one",
      choices: [{ title: "A" }, { title: "B" }],
      duration: 300,
      channel_points_voting_enabled: false,
      bits_voting_enabled: false,
    });
  });

  it("createTwitchPoll includes voting costs only when enabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "poll-1",
            title: "Pick one",
            status: "ACTIVE",
            started_at: "2026-01-01T00:00:00Z",
            choices: [{ id: "a", title: "A" }],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await createTwitchPoll("123", {
      title: "Pick one",
      choices: ["A", "B"],
      duration: 60,
      channelPointsVoting: true,
      channelPointsPerVote: 500,
      bitsVoting: true,
      bitsPerVote: 10,
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.channel_points_per_vote).toBe(500);
    expect(body.bits_per_vote).toBe(10);
  });

  it("endTwitchPoll patches the poll status", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "poll-1",
            title: "Pick one",
            status: "TERMINATED",
            started_at: "2026-01-01T00:00:00Z",
            choices: [{ id: "a", title: "A", votes: 1 }],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const poll = await endTwitchPoll("123", "poll-1");

    expect(poll?.status).toBe("terminated");
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/twitch-proxy?path=/helix/polls");
    expect(opts.method).toBe("PATCH");
    expect(JSON.parse(opts.body)).toEqual({
      broadcaster_id: "123",
      id: "poll-1",
      status: "TERMINATED",
    });
  });

  it("getActiveTwitchPoll returns the active poll", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "poll-1",
            title: "Pick one",
            status: "ACTIVE",
            started_at: "2026-01-01T00:00:00Z",
            ends_at: "2026-01-01T00:05:00Z",
            choices: [
              { id: "a", title: "A", votes: 2 },
              { id: "b", title: "B", votes: 1 },
            ],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const poll = await getActiveTwitchPoll("123");

    expect(poll?.id).toBe("poll-1");
    expect(poll?.status).toBe("active");
    expect(poll?.totalVotes).toBe(3);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/polls&broadcaster_id=123&first=1",
    );
  });

  it("getActiveTwitchPoll ignores a finished poll", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "poll-1",
              title: "Pick one",
              status: "COMPLETED",
              choices: [{ id: "a", title: "A", votes: 2 }],
            },
          ],
        }),
      }),
    );

    expect(await getActiveTwitchPoll("123")).toBeNull();
  });

  it("getActiveTwitchPoll fails soft when unauthorized", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 401 }),
    );

    expect(await getActiveTwitchPoll("123")).toBeNull();
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining("channel:read:polls"),
    );
  });
});

describe("twitch prediction API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function predictionResponse(
    status: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      ok: true,
      json: async () => ({
        data: [
          {
            id: "pred-1",
            title: "Will we win?",
            status,
            created_at: "2026-01-01T00:00:00Z",
            prediction_window: 120,
            outcomes: [
              {
                id: "a",
                title: "Yes",
                color: "blue",
                users: 1,
                channel_points: 10,
              },
              {
                id: "b",
                title: "No",
                color: "pink",
                users: 0,
                channel_points: 0,
              },
            ],
            ...extra,
          },
        ],
      }),
    };
  }

  it("createTwitchPrediction posts the config to the proxy", async () => {
    const fetchMock = vi.fn().mockResolvedValue(predictionResponse("ACTIVE"));
    vi.stubGlobal("fetch", fetchMock);

    const prediction = await createTwitchPrediction("123", {
      title: " Will we win? ",
      outcomes: [" Yes ", " No "],
      windowSeconds: 120,
    });

    expect(prediction.id).toBe("pred-1");
    expect(prediction.totalPoints).toBe(10);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/twitch-proxy?path=/helix/predictions");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({
      broadcaster_id: "123",
      title: "Will we win?",
      outcomes: [{ title: "Yes" }, { title: "No" }],
      prediction_window: 120,
    });
  });

  it("updateTwitchPrediction locks a prediction", async () => {
    const fetchMock = vi.fn().mockResolvedValue(predictionResponse("LOCKED"));
    vi.stubGlobal("fetch", fetchMock);

    const prediction = await updateTwitchPrediction("123", "pred-1", "LOCKED");

    expect(prediction?.status).toBe("locked");
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/twitch-proxy?path=/helix/predictions");
    expect(opts.method).toBe("PATCH");
    expect(JSON.parse(opts.body)).toEqual({
      broadcaster_id: "123",
      id: "pred-1",
      status: "LOCKED",
    });
  });

  it("updateTwitchPrediction resolves with a winning outcome", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        predictionResponse("RESOLVED", { winning_outcome_id: "a" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const prediction = await updateTwitchPrediction(
      "123",
      "pred-1",
      "RESOLVED",
      "a",
    );

    expect(prediction?.status).toBe("resolved");
    expect(prediction?.winningOutcomeId).toBe("a");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      broadcaster_id: "123",
      id: "pred-1",
      status: "RESOLVED",
      winning_outcome_id: "a",
    });
  });

  it("updateTwitchPrediction requires a winner to resolve", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      updateTwitchPrediction("123", "pred-1", "RESOLVED"),
    ).rejects.toThrow(/winning outcome is required/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("getActiveTwitchPrediction resumes an active prediction", async () => {
    const fetchMock = vi.fn().mockResolvedValue(predictionResponse("ACTIVE"));
    vi.stubGlobal("fetch", fetchMock);

    const prediction = await getActiveTwitchPrediction("123");

    expect(prediction?.id).toBe("pred-1");
    expect(prediction?.status).toBe("active");
    expect(prediction?.totalPoints).toBe(10);
    expect(prediction?.endsAt).toEqual(new Date("2026-01-01T00:02:00Z"));
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/predictions&broadcaster_id=123&first=1",
    );
  });

  it("getActiveTwitchPrediction resumes a locked prediction", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          predictionResponse("LOCKED", { locked_at: "2026-01-01T00:01:00Z" }),
        ),
    );

    const prediction = await getActiveTwitchPrediction("123");

    expect(prediction?.status).toBe("locked");
    expect(prediction?.lockedAt).toEqual(new Date("2026-01-01T00:01:00Z"));
  });

  it("getActiveTwitchPrediction ignores a resolved prediction", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          predictionResponse("RESOLVED", { winning_outcome_id: "a" }),
        ),
    );

    expect(await getActiveTwitchPrediction("123")).toBeNull();
  });

  it("getActiveTwitchPrediction logs and returns null on a server error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );

    expect(await getActiveTwitchPrediction("123")).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("getActiveTwitchPrediction failed: 500"),
    );
  });

  it("getTwitchAdSchedule converts Unix-second timestamps and zero sentinels", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            snooze_count: 1,
            snooze_refresh_at: 1690932198,
            next_ad_at: 1690931298,
            last_ad_at: 0,
            preroll_free_time: 90,
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const schedule = await getTwitchAdSchedule("123");

    expect(schedule).toEqual({
      snoozeCount: 1,
      snoozeRefreshAt: new Date(1690932198 * 1000).toISOString(),
      nextAdAt: new Date(1690931298 * 1000).toISOString(),
      lastAdAt: null,
      prerollFreeTimeSeconds: 90,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/twitch-proxy?path=/helix/channels/ads&broadcaster_id=123",
      { credentials: "same-origin" },
    );
  });

  it("snoozeTwitchNextAd clears zero timestamps and carries omitted fields", async () => {
    const previous: TwitchAdSchedule = {
      snoozeCount: 2,
      snoozeRefreshAt: new Date(1690932198 * 1000).toISOString(),
      nextAdAt: new Date(1690931298 * 1000).toISOString(),
      lastAdAt: new Date(1690930398 * 1000).toISOString(),
      prerollFreeTimeSeconds: 30,
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            snooze_count: 1,
            snooze_refresh_at: 0,
            next_ad_at: 1690931598,
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const schedule = await snoozeTwitchNextAd("123", previous);

    expect(schedule).toEqual({
      snoozeCount: 1,
      snoozeRefreshAt: null,
      nextAdAt: new Date(1690931598 * 1000).toISOString(),
      lastAdAt: previous.lastAdAt,
      prerollFreeTimeSeconds: 30,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/twitch-proxy?path=/helix/channels/ads/schedule/snooze&broadcaster_id=123",
      { method: "POST", credentials: "same-origin" },
    );
  });
});

describe("twitch hype train status API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("getActiveTwitchHypeTrain maps the active train", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            current: {
              id: "ht-1",
              broadcaster_user_id: "123",
              level: 2,
              total: 700,
              progress: 200,
              goal: 1000,
              top_contributions: [
                {
                  user_id: "u-1",
                  user_login: "pogchamp",
                  user_name: "PogChamp",
                  type: "bits",
                  total: 50,
                },
              ],
              started_at: "2026-01-01T00:00:00Z",
              expires_at: "2026-01-01T00:05:00Z",
            },
            all_time_high: null,
            shared_all_time_high: null,
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const hypeTrain = await getActiveTwitchHypeTrain("123");

    expect(hypeTrain).toEqual({
      level: 2,
      progress: 200,
      goal: 1000,
      totalPoints: 700,
      topContributors: [{ displayName: "PogChamp", points: 50 }],
      endsAt: new Date("2026-01-01T00:05:00Z"),
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/hypetrain/status&broadcaster_id=123",
    );
  });

  it("getActiveTwitchHypeTrain returns null when no train is active", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: [{ current: null }] }),
      }),
    );

    expect(await getActiveTwitchHypeTrain("123")).toBeNull();
  });

  it("getActiveTwitchHypeTrain fails soft when unauthorized", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 401 }),
    );

    expect(await getActiveTwitchHypeTrain("123")).toBeNull();
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining("channel:read:hype_train"),
    );
  });
});

describe("twitch commercial API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws Twitch's message when no commercial is started", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              length: 0,
              message: "Commercial could not be started",
              retry_after: 120,
            },
          ],
        }),
      }),
    );

    await expect(startTwitchCommercial("123", 60)).rejects.toThrow(
      "Commercial could not be started",
    );
  });
});

describe("twitch category search", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws when the category search request fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: async () => "Bad Gateway",
      }),
    );

    await expect(searchCategories("token", "client", "Hades")).rejects.toThrow(
      "Failed to search categories: 502 Bad Gateway",
    );
    errorSpy.mockRestore();
  });
});

describe("updateChannelInfo broadcaster resolution", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves a channel login to a broadcaster id before patching", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "987654" }] }),
      })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await updateChannelInfo(
      "token",
      "client",
      "manual_login_channel",
      { title: "New title" },
    );

    expect(ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/users&login=manual_login_channel",
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://api.twitch.tv/helix/channels?broadcaster_id=987654",
    );
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      title: "New title",
    });
  });
});

describe("twitch chat settings and role API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("updateChatSettings patches chat settings", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const result = await updateChatSettings("123", "456", {
      slow_mode: true,
      slow_mode_wait_time: 30,
    });

    expect(result).toBe(true);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "/api/twitch-proxy?path=/helix/chat/settings&broadcaster_id=123&moderator_id=456",
    );
    expect(opts.method).toBe("PATCH");
    expect(JSON.parse(opts.body)).toEqual({
      slow_mode: true,
      slow_mode_wait_time: 30,
    });
  });

  it("adds and removes channel moderators", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await addChannelModerator("123", "789");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/moderation/moderators&broadcaster_id=123&user_id=789",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");

    await removeChannelModerator("123", "789");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/twitch-proxy?path=/helix/moderation/moderators&broadcaster_id=123&user_id=789",
    );
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });

  it("adds and removes channel VIPs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await addChannelVip("123", "789");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/channels/vips&broadcaster_id=123&user_id=789",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");

    await removeChannelVip("123", "789");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/twitch-proxy?path=/helix/channels/vips&broadcaster_id=123&user_id=789",
    );
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });
});

describe("twitch chat message sending", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the message id when Twitch sends the message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [{ message_id: "msg-1", is_sent: true, drop_reason: null }],
        }),
      }),
    );

    await expect(sendHelixMessage("123", "456", "hello")).resolves.toBe(
      "msg-1",
    );
  });

  it("throws Twitch's drop reason when the message is not sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              message_id: "msg-1",
              is_sent: false,
              drop_reason: { code: "msg_rejected", message: "Blocked term" },
            },
          ],
        }),
      }),
    );

    await expect(sendHelixMessage("123", "456", "hello")).rejects.toThrow(
      "Message not sent: Blocked term",
    );
  });
});

describe("twitch channel follow info", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the follow timestamp for a follower", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            user_id: "456",
            user_login: "viewer",
            user_name: "Viewer",
            followed_at: "2024-01-02T03:04:05Z",
          },
        ],
        total: 1,
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getChannelFollowInfo("123", "456");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/twitch-proxy?path=/helix/channels/followers&broadcaster_id=123&user_id=456",
    );
    expect(result.status).toBe("following");
    if (result.status === "following") {
      expect(result.followedAt.toISOString()).toBe("2024-01-02T03:04:05.000Z");
      expect(result.userLogin).toBe("viewer");
      expect(result.userName).toBe("Viewer");
    }
  });

  it("returns not_following when the user is absent from the followers list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: [], total: 0 }),
      }),
    );

    await expect(getChannelFollowInfo("123", "456")).resolves.toEqual({
      status: "not_following",
    });
  });

  it("returns unavailable when follow lookup is not authorized", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: async () => "Forbidden",
      }),
    );

    const result = await getChannelFollowInfo("123", "456");

    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.reason).toContain("moderator:read:followers");
    }
  });
});
