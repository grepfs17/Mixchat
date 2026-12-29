import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.TIKTOK_MAX_SESSIONS = "not-a-number";
process.env.TIKTOK_MAX_SESSIONS_PER_IP = "1";

vi.mock("astro", () => ({
  APIRoute: {} as any,
}));

vi.mock("tiktok-live-connector", () => ({
  ControlEvent: {
    DISCONNECTED: "disconnected",
    ERROR: "error",
  },
  WebcastEvent: {
    CHAT: "chat",
    GIFT: "gift",
    SUPER_FAN: "superFan",
    SUPER_FAN_JOIN: "superFanJoin",
    SUB_NOTIFY: "subNotify",
    STREAM_END: "streamEnd",
  },
}));

vi.mock("../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

import { checkRateLimit } from "../../../src/lib/rateLimit";
const mockedRateLimit = checkRateLimit as unknown as ReturnType<typeof vi.fn>;

vi.mock("../../../src/lib/clientAddress", () => ({
  clientAddress: vi.fn(() => "203.0.113.10"),
}));

import { clientAddress } from "../../../src/lib/clientAddress";
const mockedClientAddress = clientAddress as unknown as ReturnType<
  typeof vi.fn
>;

vi.mock("../../../src/lib/constants", () => ({
  IS_TWITCH_ONLY: false,
  twitchOnlyResponse: () => new Response(null, { status: 403 }),
}));

const connections = new Map<string, FakeConnection>();

class FakeConnection {
  handlers = new Map<string, Array<(data: any) => void>>();
  connect = vi.fn().mockResolvedValue(undefined);
  disconnect = vi.fn().mockResolvedValue(undefined);
  username: string;

  constructor(username: string) {
    this.username = username;
  }

  on(event: string, handler: (data: any) => void) {
    const list = this.handlers.get(event) ?? [];
    list.push(handler);
    this.handlers.set(event, list);
  }

  emit(event: string, data: any = {}) {
    for (const handler of this.handlers.get(event) ?? []) handler(data);
  }
}

vi.mock("../../../src/lib/tiktokLive", () => ({
  createTikTokConnection: vi.fn((username: string) => {
    const connection = new FakeConnection(username);
    connections.set(username.toLowerCase(), connection);
    return connection;
  }),
  parseTikTokEvent: vi.fn(() => null),
  tiktokSendConfigured: vi.fn(() => false),
  withTimeout: vi.fn((promise: Promise<unknown>) => promise),
  TIKTOK_REQUEST_TIMEOUT_MS: 20000,
}));

const { GET } = await import(
  "../../../src/pages/api/tiktok-stream-chat"
);

function makeContext(username: string) {
  const url = new URL(
    `http://localhost/api/tiktok-stream-chat?username=${username}`,
  );
  return {
    request: new Request(url),
    url,
  } as any;
}

async function readFirstChunk(res: Response) {
  const reader = res.body!.getReader();
  const { value } = await reader.read();
  return {
    text: new TextDecoder().decode(value),
    reader,
  };
}

function endSession(username: string) {
  connections.get(username.toLowerCase())?.emit("streamEnd");
}

describe("GET /api/tiktok-stream-chat", () => {
  beforeEach(() => {
    connections.clear();
    mockedClientAddress.mockReset().mockReturnValue("203.0.113.10");
    mockedRateLimit.mockReset().mockReturnValue(true);
  });

  it("falls back on invalid max-session env and caps concurrent sessions per IP", async () => {
    const res1 = await GET(makeContext("alice"));
    expect(res1.status).toBe(200);
    const first = await readFirstChunk(res1);
    expect(first.text).toContain("event: connected");

    const res2 = await GET(makeContext("bob"));
    expect(res2.status).toBe(200);
    const secondBody = await res2.text();
    expect(secondBody).toContain("event: stream-error");
    expect(secondBody).toContain("Too many concurrent TikTok chats");
    expect(connections.has("bob")).toBe(false);

    await first.reader.cancel();
    const res3 = await GET(makeContext("bob"));
    expect(res3.status).toBe(200);
    const third = await readFirstChunk(res3);
    expect(third.text).toContain("event: connected");

    await third.reader.cancel();
    endSession("alice");
    endSession("bob");
  });

  it("rate limits new session setups separately", async () => {
    mockedRateLimit.mockImplementation(
      (key: string) => !key.endsWith(":tiktok-stream-chat-setup"),
    );
    const res = await GET(makeContext("carol"));
    const body = await res.text();
    expect(body).toContain("Too many TikTok chat connections");
    expect(connections.has("carol")).toBe(false);
  });

  it("does not spend the setup budget on reconnects to an active session", async () => {
    const res1 = await GET(makeContext("dave"));
    expect(res1.status).toBe(200);
    const first = await readFirstChunk(res1);
    expect(first.text).toContain("event: connected");

    mockedRateLimit.mockImplementation(
      (key: string) => !key.endsWith(":tiktok-stream-chat-setup"),
    );

    const res2 = await GET(makeContext("dave"));
    expect(res2.status).toBe(200);
    const second = await readFirstChunk(res2);
    expect(second.text).toContain("event: connected");
    expect(connections.size).toBe(1);
    expect(mockedRateLimit).toHaveBeenCalledWith(
      "203.0.113.10:tiktok-stream-chat-attach",
      60,
      60_000,
    );

    await first.reader.cancel();
    await second.reader.cancel();
    endSession("dave");
  });

  it("uses the shared global caps instead of a per-IP bucket when the address is unknown", async () => {
    mockedClientAddress.mockReturnValue("unknown");
    const res1 = await GET(makeContext("erin"));
    expect(res1.status).toBe(200);
    const first = await readFirstChunk(res1);
    expect(first.text).toContain("event: connected");

    const res2 = await GET(makeContext("frank"));
    expect(res2.status).toBe(200);
    const second = await readFirstChunk(res2);
    expect(second.text).toContain("event: connected");

    await first.reader.cancel();
    await second.reader.cancel();
    endSession("erin");
    endSession("frank");
  });

  it("rejects invalid usernames with a non-retryable stream error", async () => {
    const res = await GET(makeContext("not%20valid"));
    const body = await res.text();
    expect(body).toContain("event: stream-error");
    expect(body).toContain("Invalid TikTok username");
    expect(body).toContain('"retryable":false');
  });
});
