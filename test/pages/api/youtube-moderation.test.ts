import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("astro", () => ({
  APIRoute: {} as any,
}));

vi.mock("../../../src/lib/google", () => ({
  googleFetch: vi.fn(),
}));

vi.mock("../../../src/lib/youtubeLiveChat", () => ({
  resolveActiveLiveChatId: vi.fn(),
  invalidateLiveChatId: vi.fn(),
}));

vi.mock("../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

const { mockedAutomodTarget, mockedChatItemTarget, mockedBridge } =
  vi.hoisted(() => ({
    mockedAutomodTarget: vi.fn(),
    mockedChatItemTarget: vi.fn(),
    mockedBridge: {
      bridgeAuthorized: vi.fn(),
      isBridgeConnected: vi.fn(),
      enqueueBridgeCommand: vi.fn(),
      waitForBridgeResult: vi.fn(),
      waitForBridgeConnection: vi.fn(),
      connectedBridgeVideos: vi.fn(() => []),
    },
  }));

vi.mock("../../../src/pages/api/youtube-stream-chat", () => ({
  getAutomodTarget: mockedAutomodTarget,
  getChatItemTargetForAuthor: mockedChatItemTarget,
  emitBridgeHiddenNote: vi.fn(),
  markBridgeHide: vi.fn(),
  clearBridgeHide: vi.fn(),
  emitBridgeTimeoutNote: vi.fn(),
  markBridgeTimeout: vi.fn(),
  clearBridgeTimeout: vi.fn(),
}));

vi.mock("../../../src/server/youtubeBridge", () => ({
  bridgeAuthorized: mockedBridge.bridgeAuthorized,
  isBridgeConnected: mockedBridge.isBridgeConnected,
  enqueueBridgeCommand: mockedBridge.enqueueBridgeCommand,
  waitForBridgeResult: mockedBridge.waitForBridgeResult,
  waitForBridgeConnection: mockedBridge.waitForBridgeConnection,
  connectedBridgeVideos: mockedBridge.connectedBridgeVideos,
}));

import { googleFetch } from "../../../src/lib/google";
import {
  resolveActiveLiveChatId,
  invalidateLiveChatId,
} from "../../../src/lib/youtubeLiveChat";
import { POST } from "../../../src/pages/api/youtube-moderation";

const mockedFetch = googleFetch as unknown as ReturnType<typeof vi.fn>;
const mockedResolve = resolveActiveLiveChatId as unknown as ReturnType<
  typeof vi.fn
>;
const mockedInvalidate = invalidateLiveChatId as unknown as ReturnType<
  typeof vi.fn
>;

function makeRequest(
  body: unknown,
  cookies: Record<string, string> = { youtube_token: "tok" },
) {
  return {
    request: new Request("http://localhost/api/youtube-moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    cookies: {
      get: (name: string) => {
        const v = cookies[name];
        return v ? { value: v } : undefined;
      },
    },
  } as any;
}

describe("POST /api/youtube-moderation", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedResolve.mockReset();
    mockedInvalidate.mockReset();
    mockedAutomodTarget.mockReset();
    mockedChatItemTarget.mockReset();
    mockedBridge.bridgeAuthorized.mockReset();
    mockedBridge.bridgeAuthorized.mockReturnValue(true);
    mockedBridge.isBridgeConnected.mockReset();
    mockedBridge.enqueueBridgeCommand.mockReset();
    mockedBridge.waitForBridgeResult.mockReset();
    (process.env as any).NODE_ENV = "test";
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when no auth cookie is present", async () => {
    const res = await POST(
      makeRequest({ action: "delete", videoId: "v1", messageId: "m1" }, {}),
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 for unknown action", async () => {
    const res = await POST(
      makeRequest({ action: "nope", videoId: "v1" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when delete is missing messageId", async () => {
    const res = await POST(
      makeRequest({ action: "delete", videoId: "v1" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when ban is missing channelId", async () => {
    const res = await POST(
      makeRequest({ action: "ban", videoId: "v1" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when timeout duration is out of range", async () => {
    const res = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "UC1",
        durationSeconds: 0,
      }),
    );
    expect(res.status).toBe(400);

    const res2 = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "UC1",
        durationSeconds: 999999,
      }),
    );
    expect(res2.status).toBe(400);
  });

  it("calls DELETE on the messages endpoint for delete action", async () => {
    mockedFetch.mockResolvedValueOnce({});
    const res = await POST(
      makeRequest({
        action: "delete",
        videoId: "v1",
        messageId: "m1",
      }),
    );
    expect(res.status).toBe(200);
    expect(mockedFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "liveChat/messages?id=m1",
      ),
      expect.objectContaining({ method: "DELETE" }),
      expect.anything(),
    );
  });

  it("calls POST on bans endpoint with permanent type for ban", async () => {
    mockedResolve.mockResolvedValueOnce("lc-1");
    mockedFetch.mockResolvedValueOnce({});
    const res = await POST(
      makeRequest({
        action: "ban",
        videoId: "v1",
        channelId: "UC1",
      }),
    );
    expect(res.status).toBe(200);
    const [, init] = mockedFetch.mock.calls[0];
    const body = JSON.parse((init as any).body);
    expect(body.snippet.type).toBe("permanent");
    expect(body.snippet.liveChatId).toBe("lc-1");
    expect(body.snippet.bannedUserDetails.channelId).toBe("UC1");
  });

  it("calls POST on bans endpoint with temporary type for timeout", async () => {
    mockedResolve.mockResolvedValueOnce("lc-1");
    mockedFetch.mockResolvedValueOnce({});
    const res = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "UC1",
        durationSeconds: 600,
      }),
    );
    expect(res.status).toBe(200);
    const [, init] = mockedFetch.mock.calls[0];
    const body = JSON.parse((init as any).body);
    expect(body.snippet.type).toBe("temporary");
    expect(body.snippet.banDurationSeconds).toBe(600);
  });

  it("returns 400 with friendly message when no liveChatId is resolved", async () => {
    mockedResolve.mockResolvedValueOnce(null);
    const res = await POST(
      makeRequest({
        action: "ban",
        videoId: "v1",
        channelId: "UC1",
      }),
    );
    expect(res.status).toBe(400);
  });

  it("invalidates the liveChatId cache on 400/404 ban failure", async () => {
    mockedResolve.mockResolvedValueOnce("lc-1");
    mockedFetch.mockRejectedValueOnce(
      Object.assign(new Error("Google API error: invalidLiveChatId"), {
        status: 400,
        body: { error: { message: "invalidLiveChatId" } },
      }),
    );
    const res = await POST(
      makeRequest({
        action: "ban",
        videoId: "v1",
        channelId: "UC1",
      }),
    );
    expect(res.status).toBe(400);
    expect(mockedInvalidate).toHaveBeenCalledWith("v1");
  });

  it("maps 403 to a friendly permission error", async () => {
    mockedFetch.mockRejectedValueOnce(
      Object.assign(new Error("forbidden"), {
        status: 403,
        body: { error: { message: "forbidden" } },
      }),
    );
    const res = await POST(
      makeRequest({
        action: "delete",
        videoId: "v1",
        messageId: "m1",
      }),
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toMatch(/no permission/i);
  });

  it("maps modificationNotAllowed to a friendly message", async () => {
    mockedFetch.mockRejectedValueOnce(
      Object.assign(new Error("forbidden"), {
        status: 403,
        body: { error: { message: "modificationNotAllowed" } },
      }),
    );
    const res = await POST(
      makeRequest({
        action: "delete",
        videoId: "v1",
        messageId: "m1",
      }),
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toMatch(/can't remove a moderator or the owner/i);
  });

  it("returns 404 when the AutoMod hold is not in the viewer session", async () => {
    mockedAutomodTarget.mockReturnValueOnce(undefined);
    const res = await POST(
      makeRequest({
        action: "automod",
        videoId: "v1",
        messageId: "held-1",
        decision: "approve",
      }),
    );
    expect(res.status).toBe(404);
  });

  it("executes the AutoMod button on the viewer's session", async () => {
    const actions = { execute: vi.fn() };
    const call = vi.fn().mockResolvedValue(undefined);
    const denyEndpoint = { call };
    mockedAutomodTarget.mockReturnValueOnce({
      item: {
        moderation_buttons: [
          { text: "Approve", endpoint: { call: vi.fn() } },
          { text: "Deny", endpoint: denyEndpoint },
        ],
      },
      yt: { actions },
    });

    const res = await POST(
      makeRequest({
        action: "automod",
        videoId: "v1",
        messageId: "held-1",
        decision: "deny",
      }),
    );

    expect(res.status).toBe(200);
    expect(call).toHaveBeenCalledWith(actions, { parse: true });
  });

  it("matches the bridge popout's Show/Hide AutoMod buttons", async () => {
    const actions = { execute: vi.fn() };
    const call = vi.fn().mockResolvedValue(undefined);
    mockedAutomodTarget.mockReturnValueOnce({
      item: {
        moderation_buttons: [
          { text: "Show", endpoint: { call: vi.fn() } },
          { text: "Hide", endpoint: { call } },
        ],
      },
      yt: { actions },
    });

    const res = await POST(
      makeRequest({
        action: "automod",
        videoId: "v1",
        messageId: "held-1",
        decision: "deny",
      }),
    );

    expect(res.status).toBe(200);
    expect(call).toHaveBeenCalledWith(actions, { parse: true });
  });

  it("queues a channel-wide hide on the bridge when connected", async () => {
    mockedBridge.isBridgeConnected.mockReturnValue(true);
    mockedBridge.enqueueBridgeCommand.mockReturnValue({ id: "br-1" });
    mockedBridge.waitForBridgeResult.mockResolvedValue({
      status: "result",
      result: { ok: true },
    });

    const res = await POST(
      makeRequest({
        action: "hideUser",
        videoId: "v1",
        channelId: "c1",
        displayName: "BadUser",
      }),
    );

    expect(res.status).toBe(200);
    expect(mockedBridge.enqueueBridgeCommand).toHaveBeenCalledWith(
      "v1",
      "hideUser",
      { author: "BadUser" },
    );
  });

  it("queues a timeout on the bridge when connected", async () => {
    mockedBridge.isBridgeConnected.mockReturnValue(true);
    mockedBridge.enqueueBridgeCommand.mockReturnValue({ id: "br-2" });
    mockedBridge.waitForBridgeResult.mockResolvedValue({
      status: "result",
      result: { ok: true },
    });

    const res = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "c1",
        durationSeconds: 300,
        displayName: "BadUser",
      }),
    );

    expect(res.status).toBe(200);
    expect(mockedBridge.enqueueBridgeCommand).toHaveBeenCalledWith(
      "v1",
      "timeoutUser",
      { author: "BadUser", seconds: 300 },
    );
  });

  it("returns a retryable timeout when a bridge hide was never delivered", async () => {
    mockedBridge.isBridgeConnected.mockReturnValue(true);
    mockedBridge.enqueueBridgeCommand.mockReturnValue({ id: "br-3" });
    mockedBridge.waitForBridgeResult.mockResolvedValue({
      status: "timeout",
      delivered: false,
    });

    const res = await POST(
      makeRequest({
        action: "hideUser",
        videoId: "v1",
        channelId: "c1",
        displayName: "BadUser",
      }),
    );

    expect(res.status).toBe(504);
    const body = await res.json();
    expect(body.error).toContain("did not answer");
    expect(body.indeterminate).toBeUndefined();
  });

  it("reports an indeterminate outcome when a delivered bridge timeout is not confirmed", async () => {
    mockedBridge.isBridgeConnected.mockReturnValue(true);
    mockedBridge.enqueueBridgeCommand.mockReturnValue({ id: "br-4" });
    mockedBridge.waitForBridgeResult.mockResolvedValue({
      status: "timeout",
      delivered: true,
    });

    const res = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "c1",
        durationSeconds: 300,
        displayName: "BadUser",
      }),
    );

    expect(res.status).toBe(504);
    const body = await res.json();
    expect(body.error).toContain("may already have been applied");
    expect(body.indeterminate).toBe(true);
  });

  it("sends a non-owner timeout through the Data API instead of the bridge", async () => {
    mockedBridge.bridgeAuthorized.mockReturnValue(false);
    mockedBridge.isBridgeConnected.mockReturnValue(true);
    mockedResolve.mockResolvedValueOnce("lc-1");
    mockedFetch.mockResolvedValueOnce({});

    const res = await POST(
      makeRequest({
        action: "timeout",
        videoId: "v1",
        channelId: "UC1",
        durationSeconds: 600,
      }),
    );

    expect(res.status).toBe(200);
    expect(mockedBridge.enqueueBridgeCommand).not.toHaveBeenCalled();
    expect(mockedFetch).toHaveBeenCalled();
  });

  it("rejects hideUser when the caller is not the bridge owner", async () => {
    mockedBridge.bridgeAuthorized.mockReturnValue(false);

    const res = await POST(
      makeRequest({
        action: "hideUser",
        videoId: "v1",
        channelId: "c1",
        displayName: "BadUser",
      }),
    );

    expect(res.status).toBe(403);
    expect(mockedBridge.enqueueBridgeCommand).not.toHaveBeenCalled();
  });

  it("rejects hideUser when the bridge is not connected", async () => {
    mockedBridge.isBridgeConnected.mockReturnValue(false);
    mockedBridge.waitForBridgeConnection.mockResolvedValue(false);

    const res = await POST(
      makeRequest({ action: "hideUser", videoId: "v1", channelId: "c1" }),
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("bridge window is not connected");
  });
});
