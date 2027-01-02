import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

import { TWITCH_SCOPES } from "../../../../src/lib/constants";
import { __resetScopeCacheForTests } from "../../../../src/pages/api/auth/twitch/scopes";

describe("GET /api/auth/twitch/scopes", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    __resetScopeCacheForTests();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function runRoute(accessToken?: string): Promise<Response> {
    const { GET } =
      await import("../../../../src/pages/api/auth/twitch/scopes");
    const cookies = {
      get: (name: string) =>
        name === "twitch_token" && accessToken
          ? { value: accessToken }
          : undefined,
    };
    return GET({
      request: new Request("http://localhost/api/auth/twitch/scopes"),
      cookies,
    } as unknown as Parameters<typeof GET>[0]);
  }

  it("returns the missing scopes for the current token", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ scopes: ["chat:read", "user:read:email"] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await runRoute("access-token");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://id.twitch.tv/oauth2/validate",
      { headers: { Authorization: "OAuth access-token" } },
    );
    expect(body.grantedScopes).toEqual(["chat:read", "user:read:email"]);
    expect(body.requiredScopes).toEqual(TWITCH_SCOPES.split(" "));
    expect(body.missingScopes).toContain("channel:manage:moderators");
    expect(body.missingScopes).not.toContain("chat:read");
  });

  it("returns no missing scopes when every scope is granted", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ scopes: TWITCH_SCOPES.split(" ") }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const res = await runRoute("access-token");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.missingScopes).toEqual([]);
  });

  it("returns 401 without a token cookie", async () => {
    const res = await runRoute();
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not count unauthenticated requests against the rate limit", async () => {
    const { checkRateLimit } = await import("../../../../src/lib/rateLimit");
    const res = await runRoute();
    expect(res.status).toBe(401);
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it("returns 401 when Twitch rejects the token", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    const res = await runRoute("expired-token");
    expect(res.status).toBe(401);
  });

  it("returns 502 when validation fails upstream", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("network down"));
    const res = await runRoute("access-token");
    expect(res.status).toBe(502);
    errorSpy.mockRestore();
  });

  it("returns 429 when rate limited", async () => {
    const { checkRateLimit } = await import("../../../../src/lib/rateLimit");
    vi.mocked(checkRateLimit).mockReturnValueOnce(false);
    const res = await runRoute("access-token");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it("caches validated scopes per token", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ scopes: ["chat:read"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const first = await runRoute("cached-token");
    const second = await runRoute("cached-token");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await second.json()).grantedScopes).toEqual(["chat:read"]);
  });
});
