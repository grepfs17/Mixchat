import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getAllFollowedChannels } from "../../src/lib/twitch";

const followedPage = {
  ok: true,
  status: 200,
  json: async () => ({
    data: [
      {
        broadcaster_id: "10",
        broadcaster_login: "ch10",
        broadcaster_name: "Ch10",
        game_name: "Game",
        thumbnail_url: "thumb",
      },
    ],
    pagination: {},
  }),
};

const profilePage = {
  ok: true,
  status: 200,
  json: async () => ({
    data: [{ id: "10", profile_image_url: "p10" }],
  }),
};

const streamPage = {
  ok: true,
  status: 200,
  json: async () => ({
    data: [{ user_id: "10", viewer_count: 12, game_name: "Game" }],
  }),
};

describe("getAllFollowedChannels failures", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("aborts a stalled request instead of waiting forever", async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const request = getAllFollowedChannels("token", "client-id", "42");
    const outcome = expect(request).rejects.toThrow(/timed out after 5000ms/);
    await vi.advanceTimersByTimeAsync(5000);
    await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("propagates a stream-status failure instead of marking channels offline", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/channels/followed")) return followedPage;
      if (url.includes("/users?")) return profilePage;
      if (url.includes("/streams?")) {
        return { ok: false, status: 503 };
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getAllFollowedChannels("token", "client-id", "42"),
    ).rejects.toThrow("Twitch API error: 503");
  });

  it("still returns channels when only the profile lookup fails", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/channels/followed")) return followedPage;
      if (url.includes("/users?")) throw new Error("profile fetch failed");
      if (url.includes("/streams?")) return streamPage;
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const channels = await getAllFollowedChannels("token", "client-id", "42");
    expect(channels).toHaveLength(1);
    expect(channels[0].id).toBe("10");
    expect(channels[0].isLive).toBe(true);
    expect(channels[0].viewerCount).toBe(12);
  });
});
