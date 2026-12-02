import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  googleFetch: vi.fn(),
  resolveActiveLiveChatId: vi.fn(),
  getYouTubeAuthIdentity: vi.fn(),
  refreshYoutubeToken: vi.fn(),
  grpcAvailable: { value: false },
  openLiveChatStream: vi.fn(),
}));

vi.mock("../../../src/lib/rateLimit", () => ({ checkRateLimit: () => true }));
vi.mock("../../../src/lib/constants", () => ({
  IS_TWITCH_ONLY: false,
  twitchOnlyResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("../../../src/lib/google", () => ({
  googleFetch: mocks.googleFetch,
}));
vi.mock("../../../src/lib/youtubeLiveChat", () => ({
  resolveActiveLiveChatId: mocks.resolveActiveLiveChatId,
}));
vi.mock("../../../src/lib/youtube", () => ({
  refreshYoutubeToken: mocks.refreshYoutubeToken,
}));
vi.mock("../../../src/lib/youtubeLiveChatStream", () => ({
  isGrpcChatAvailable: () => mocks.grpcAvailable.value,
  openLiveChatStream: mocks.openLiveChatStream,
}));
vi.mock("../../../src/server/youtubeAuth", () => ({
  getYouTubeAuthIdentity: mocks.getYouTubeAuthIdentity,
}));

import { GET } from "../../../src/pages/api/youtube-official-chat";

function cookiesFor(values: Record<string, string>) {
  return {
    get: (name: string) =>
      values[name] !== undefined ? { value: values[name] } : undefined,
  };
}

function openStream(
  videoId: string,
  cookies: ReturnType<typeof cookiesFor>,
): Promise<Response> {
  const url = new URL(
    `http://localhost/api/youtube-official-chat?videoId=${videoId}`,
  );
  return GET({ request: new Request(url), url, cookies } as any) as Promise<Response>;
}

function collectSse(res: Response): {
  chunks: string[];
  reader: ReadableStreamDefaultReader<Uint8Array>;
} {
  const chunks: string[] = [];
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  void (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(typeof value === "string" ? value : decoder.decode(value));
    }
  })();
  return { chunks, reader };
}

function eventsNamed(chunks: string[], name: string): unknown[] {
  const text = chunks.join("");
  const out: unknown[] = [];
  const re = new RegExp(`event: ${name}\\ndata: (.*)\\n`, "g");
  for (const m of text.matchAll(re)) out.push(JSON.parse(m[1]));
  return out;
}

async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 20; i++) {
    await new Promise<void>((r) => queueMicrotask(() => r()));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.googleFetch.mockReset();
  mocks.resolveActiveLiveChatId.mockReset();
  mocks.getYouTubeAuthIdentity.mockReset();
  mocks.refreshYoutubeToken.mockReset();
  mocks.grpcAvailable.value = false;
  mocks.openLiveChatStream.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("youtube-official-chat", () => {
  it("rejects guests instead of starting an anonymous feed", async () => {
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "anon",
      authenticated: false,
    });

    const res = await openStream("AAAAAAAAAA5", cookiesFor({}));
    expect(res.status).toBe(401);
  });

  it("streams official messages for a signed-in viewer", async () => {
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "u:test",
      authenticated: true,
      accessToken: "token",
    });
    mocks.resolveActiveLiveChatId.mockResolvedValue("live-chat-1");
    mocks.googleFetch.mockResolvedValue({
      items: [
        {
          id: "LCC.msg-1",
          snippet: {
            type: "textMessageEvent",
            publishedAt: "2026-12-01T12:00:00.000Z",
            displayMessage: "hello chat",
          },
          authorDetails: {
            channelId: "UC-alice",
            displayName: "Alice",
          },
        },
      ],
      nextPageToken: "next-1",
      pollingIntervalMillis: 5000,
    });

    const res = await openStream(
      "AAAAAAAAAA6",
      cookiesFor({ youtube_token: "token" }),
    );
    const { chunks, reader } = collectSse(res);
    await settle();

    expect(eventsNamed(chunks, "connected")).toHaveLength(1);
    expect(eventsNamed(chunks, "message")).toEqual([
      expect.objectContaining({
        id: "LCC.msg-1",
        author: "Alice",
        parts: [{ type: "text", text: "hello chat" }],
      }),
    ]);

    await reader.cancel();
    await settle(31_000);
  });

  it("emits a delete event for a removed message", async () => {
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "u:test-delete",
      authenticated: true,
      accessToken: "token",
    });
    mocks.resolveActiveLiveChatId.mockResolvedValue("live-chat-2");
    mocks.googleFetch.mockResolvedValue({
      items: [
        {
          id: "LCC.msg-2",
          snippet: {
            type: "messageDeletedEvent",
            messageDeletedDetails: { deletedMessageId: "LCC.msg-1" },
          },
        },
      ],
      nextPageToken: "next-2",
      pollingIntervalMillis: 5000,
    });

    const res = await openStream(
      "AAAAAAAAAA7",
      cookiesFor({ youtube_token: "token" }),
    );
    const { chunks, reader } = collectSse(res);
    await settle();

    expect(eventsNamed(chunks, "delete")).toEqual([
      {
        messageId: "LCC.msg-1",
        deletedByText: "Message deleted by a moderator",
      },
    ]);

    await reader.cancel();
    await settle(31_000);
  });

  it("streams messages from the gRPC StreamList transport", async () => {
    mocks.grpcAvailable.value = true;
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "u:test-grpc",
      authenticated: true,
      accessToken: "token",
    });
    mocks.resolveActiveLiveChatId.mockResolvedValue("live-chat-3");
    mocks.openLiveChatStream.mockImplementation((options: any) => {
      queueMicrotask(() => {
        options.onResponse({
          items: [
            {
              id: "LCC.grpc-1",
              snippet: {
                type: "textMessageEvent",
                publishedAt: "2026-12-01T12:00:00.000Z",
                displayMessage: "hello grpc",
              },
              authorDetails: {
                channelId: "UC-alice",
                displayName: "Alice",
              },
            },
          ],
          nextPageToken: "grpc-next",
        });
      });
      return { cancel: vi.fn() };
    });

    const res = await openStream(
      "AAAAAAAAAA8",
      cookiesFor({ youtube_token: "token" }),
    );
    const { chunks, reader } = collectSse(res);
    await settle();

    expect(eventsNamed(chunks, "message")).toEqual([
      expect.objectContaining({
        id: "LCC.grpc-1",
        author: "Alice",
        parts: [{ type: "text", text: "hello grpc" }],
      }),
    ]);

    await reader.cancel();
    await settle(31_000);
  });

  it("falls back to REST after repeated fast gRPC stream ends", async () => {
    mocks.grpcAvailable.value = true;
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "u:test-fast-end",
      authenticated: true,
      accessToken: "token",
    });
    mocks.resolveActiveLiveChatId.mockResolvedValue("live-chat-fast-end");

    const streams: any[] = [];
    mocks.openLiveChatStream.mockImplementation((options: any) => {
      streams.push(options);
      return { cancel: vi.fn() };
    });
    mocks.googleFetch.mockResolvedValue({
      items: [
        {
          id: "LCC.rest-1",
          snippet: {
            type: "textMessageEvent",
            publishedAt: "2026-12-01T12:00:00.000Z",
            displayMessage: "hello rest",
          },
          authorDetails: { channelId: "UC-alice", displayName: "Alice" },
        },
      ],
      nextPageToken: "rest-next",
      pollingIntervalMillis: 5000,
    });

    const res = await openStream(
      "AAAAAAAAAA9",
      cookiesFor({ youtube_token: "token" }),
    );
    const { chunks, reader } = collectSse(res);
    await settle();

    expect(streams).toHaveLength(1);
    streams[0].onEnd();
    await settle(1_000);
    expect(streams).toHaveLength(2);
    streams[1].onEnd();
    await settle(2_000);
    expect(streams).toHaveLength(3);
    streams[2].onEnd();
    await settle();

    expect(mocks.googleFetch).toHaveBeenCalled();
    expect(eventsNamed(chunks, "message")).toEqual([
      expect.objectContaining({ id: "LCC.rest-1", author: "Alice" }),
    ]);

    await reader.cancel();
    await settle(31_000);
  });

  it("falls back to REST when the gRPC request is invalid", async () => {
    mocks.grpcAvailable.value = true;
    mocks.getYouTubeAuthIdentity.mockReturnValue({
      authKey: "u:test-invalid-grpc",
      authenticated: true,
      accessToken: "token",
    });
    mocks.resolveActiveLiveChatId.mockResolvedValue("live-chat-invalid");

    const streams: any[] = [];
    mocks.openLiveChatStream.mockImplementation((options: any) => {
      streams.push(options);
      return { cancel: vi.fn() };
    });
    mocks.googleFetch.mockResolvedValue({
      items: [],
      nextPageToken: "rest-next",
      pollingIntervalMillis: 5000,
    });

    const res = await openStream(
      "AAAAAAAAA10",
      cookiesFor({ youtube_token: "token" }),
    );
    const { reader } = collectSse(res);
    await settle();

    expect(streams).toHaveLength(1);
    streams[0].onError(
      Object.assign(new Error("INVALID_ARGUMENT"), { code: 3 }),
    );
    await settle();

    expect(mocks.googleFetch).toHaveBeenCalled();
    expect(mocks.openLiveChatStream).toHaveBeenCalledTimes(1);

    await reader.cancel();
    await settle(31_000);
  });
});
