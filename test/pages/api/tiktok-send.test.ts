import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("astro", () => ({
  APIRoute: {} as any,
}));

vi.mock("../../../src/lib/constants", () => ({
  IS_TWITCH_ONLY: false,
  twitchOnlyResponse: () => new Response(null, { status: 403 }),
}));

vi.mock("../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

vi.mock("../../../src/lib/tiktokLive", () => ({
  tiktokSendConfigured: vi.fn(() => true),
  getTikTokOwnerTwitch: vi.fn(() => "streamer"),
  sendTikTokMessage: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../src/server/wheelAuth", () => ({
  authorizeChannel: vi.fn(),
}));

import { authorizeChannel } from "../../../src/server/wheelAuth";
import {
  getTikTokOwnerTwitch,
  sendTikTokMessage,
  tiktokSendConfigured,
} from "../../../src/lib/tiktokLive";
import { POST } from "../../../src/pages/api/tiktok-send";

const mockedAuthorize = authorizeChannel as unknown as ReturnType<
  typeof vi.fn
>;
const mockedSend = sendTikTokMessage as unknown as ReturnType<typeof vi.fn>;
const mockedConfigured = tiktokSendConfigured as unknown as ReturnType<
  typeof vi.fn
>;
const mockedOwner = getTikTokOwnerTwitch as unknown as ReturnType<
  typeof vi.fn
>;

function makeRequest(body: unknown) {
  return {
    request: new Request("http://localhost/api/tiktok-send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    cookies: {
      get: () => undefined,
    },
  } as any;
}

const validBody = {
  username: "someuser",
  message: "hello",
  channelName: "streamer",
};

describe("POST /api/tiktok-send", () => {
  beforeEach(() => {
    mockedAuthorize.mockReset();
    mockedSend.mockReset().mockResolvedValue(undefined);
    mockedConfigured.mockReset().mockReturnValue(true);
    mockedOwner.mockReset().mockReturnValue("streamer");
  });

  it("returns 503 when sending is not configured", async () => {
    mockedConfigured.mockReturnValueOnce(false);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(503);
    expect(mockedAuthorize).not.toHaveBeenCalled();
  });

  it("requires a Twitch channel", async () => {
    const res = await POST(
      makeRequest({ username: "someuser", message: "hello" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 401 before checking the owner channel when unauthenticated", async () => {
    mockedOwner.mockReturnValueOnce("otherstreamer");
    mockedAuthorize.mockResolvedValueOnce("unauthenticated");
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
    expect(mockedOwner).not.toHaveBeenCalled();
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("returns 403 when authenticated as the channel but not the configured owner", async () => {
    mockedAuthorize.mockResolvedValueOnce("ok");
    mockedOwner.mockReturnValueOnce("otherstreamer");
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(403);
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("returns 403 when the caller is not the channel broadcaster", async () => {
    mockedAuthorize.mockResolvedValueOnce("forbidden");
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(403);
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("sends when the caller owns the Twitch channel", async () => {
    mockedAuthorize.mockResolvedValueOnce("ok");
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(mockedAuthorize).toHaveBeenCalledWith(expect.anything(), {
      channelName: "streamer",
      channelPlatform: "twitch",
    });
    expect(mockedSend).toHaveBeenCalledWith("someuser", "hello");
  });
});
