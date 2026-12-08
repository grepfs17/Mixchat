import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";

const mocks = vi.hoisted(() => ({
  getInnertube: vi.fn(),
}));

vi.mock("youtubei.js", () => ({ YTNodes: {} }));
vi.mock("../../../src/lib/youtube", () => ({
  getInnertube: mocks.getInnertube,
}));
vi.mock("../../../src/lib/rateLimit", () => ({ checkRateLimit: () => true }));
vi.mock("../../../src/lib/constants", () => ({
  IS_TWITCH_ONLY: false,
  twitchOnlyResponse: () => new Response(null, { status: 404 }),
}));

import { GET } from "../../../src/pages/api/youtube-stream-chat";

const PROXY_400 =
  "Request to https://proxy.example/api/youtube/youtubei/v1/live_chat/get_live_chat failed with status code 400";

class FakeChat extends EventEmitter {
  stopped = false;
  start() {
    queueMicrotask(() => this.emit("start", { viewer_name: "tester" }));
  }
  stop() {
    this.stopped = true;
  }
}

/** A fake InnerTube client whose getInfo().getLiveChat() yields tracked chats. */
function fakeClient(created: FakeChat[]) {
  return {
    getInfo: vi.fn(async () => ({
      getLiveChat: () => {
        const chat = new FakeChat();
        created.push(chat);
        return chat;
      },
    })),
  };
}

function openStream(videoId: string) {
  const url = new URL(`http://localhost/api/youtube-stream-chat?videoId=${videoId}`);
  return GET({
    request: new Request(url),
    url,
  } as any) as Promise<Response>;
}

/** Collects SSE chunks in the background so tests can inspect them later. */
function collectSse(res: Response): string[] {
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
  return chunks;
}

function eventsNamed(chunks: string[], name: string): unknown[] {
  const text = chunks.join("");
  const out: unknown[] = [];
  const re = new RegExp(`event: ${name}\\ndata: (.*)\\n`, "g");
  for (const m of text.matchAll(re)) out.push(JSON.parse(m[1]));
  return out;
}

/** Lets pending promises and stream reads settle. */
async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => queueMicrotask(() => r()));
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.getInnertube.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("guest chat with a non-transient error", () => {
  it("cancels the 30s teardown when a transient error follows", async () => {
    const guestChats: FakeChat[] = [];
    mocks.getInnertube.mockResolvedValue(fakeClient(guestChats));

    const res = await openStream("AAAAAAAAAA3");
    const chunks = collectSse(res);
    await settle();

    guestChats[0].emit("error", new Error(PROXY_400));
    await settle(5_000);
    guestChats[0].emit(
      "error",
      new Error("Reached retry limit for incremental continuation requests"),
    );
    await settle(31_000);

    expect(eventsNamed(chunks, "error")).toHaveLength(0);
    expect(eventsNamed(chunks, "notice")).toContainEqual({ status: "reconnecting" });
  });
});

describe("concurrent session startup", () => {
  it("shares one session when two requests start the same video", async () => {
    const chats: FakeChat[] = [];
    const client = fakeClient(chats);
    let release!: (value: unknown) => void;
    mocks.getInnertube.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    const first = openStream("CONCURRENT1");
    const second = openStream("CONCURRENT1");
    release(client);
    const [firstRes, secondRes] = await Promise.all([first, second]);
    collectSse(firstRes);
    collectSse(secondRes);
    await settle();

    expect(client.getInfo).toHaveBeenCalledTimes(1);
    expect(chats).toHaveLength(1);
  });
});
