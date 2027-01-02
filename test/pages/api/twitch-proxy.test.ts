import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const fetchMock = vi.fn();

function proxyContext(search: string, init: RequestInit = {}) {
  const url = new URL(`http://localhost/api/twitch-proxy${search}`);
  const request = new Request(url, init);
  const cookies = {
    get: (name: string) =>
      name === "twitch_token" ? { value: "access-token" } : undefined,
  };
  return { request, url, cookies } as any;
}

async function loadHandlers() {
  return import("../../../src/pages/api/twitch-proxy");
}

describe("twitch-proxy path validation", () => {
  beforeEach(() => {
    vi.stubEnv("PUBLIC_TWITCH_CLIENT_ID", "test-client-id");
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects dot segments that normalise to a non-allowlisted endpoint", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(
        `?path=${encodeURIComponent("/helix/users/../channels/modify")}`,
      ),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects encoded dot segments", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(
        `?path=${encodeURIComponent("/helix/users/%2e%2e/channels/x")}`,
      ),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects encoded slashes", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(`?path=${encodeURIComponent("/helix/users/..%2fchannels")}`),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects backslashes", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(`?path=${encodeURIComponent("/helix/users/..\\..\\x")}`),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects absolute URLs", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(`?path=${encodeURIComponent("https://evil.example/x")}`),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects endpoints outside the allowlist", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(`?path=${encodeURIComponent("/helix/channels")}`),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards an allowed path with its extra query params", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(
        `?path=${encodeURIComponent("/helix/chat/emotes")}&broadcaster_id=42`,
      ),
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, init] = fetchMock.mock.calls[0];
    expect(target).toBe(
      "https://api.twitch.tv/helix/chat/emotes?broadcaster_id=42",
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer access-token",
    );
  });

  it("allows channel VIP management paths", async () => {
    const { GET } = await loadHandlers();
    const res = await GET(
      proxyContext(
        `?path=${encodeURIComponent("/helix/channels/vips")}&broadcaster_id=42`,
      ),
    );

    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.twitch.tv/helix/channels/vips?broadcaster_id=42",
    );
  });

  it("merges an inline query in the path with the extra params", async () => {
    const { GET } = await loadHandlers();
    await GET(
      proxyContext(`?path=${encodeURIComponent("/helix/users?login=alice")}`),
    );

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.twitch.tv/helix/users?login=alice",
    );
  });

  it("requires the httpOnly token cookie", async () => {
    const { GET } = await loadHandlers();
    const url = new URL(
      `http://localhost/api/twitch-proxy?path=${encodeURIComponent("/helix/users")}`,
    );
    const request = new Request(url);
    const cookies = { get: () => undefined };

    const res = await GET({ request, url, cookies } as any);

    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
