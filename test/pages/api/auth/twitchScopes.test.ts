import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

import {
  TWITCH_REQUIRED_SCOPES,
  TWITCH_SCOPES,
} from "../../../../src/lib/constants";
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

  async function runRoute(
    accessToken?: string,
    role?: string,
  ): Promise<Response> {
    const { GET } =
      await import("../../../../src/pages/api/auth/twitch/scopes");
    const cookies = {
      get: (name: string) =>
        name === "twitch_token" && accessToken
          ? { value: accessToken }
          : undefined,
    };
    const url = role
      ? `http://localhost/api/auth/twitch/scopes?role=${role}`
      : "http://localhost/api/auth/twitch/scopes";
    return GET({
      request: new Request(url),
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
    expect(body.requiredScopes).toEqual(TWITCH_REQUIRED_SCOPES.viewer);
    expect(body.missingScopes).not.toContain("channel:manage:moderators");
    expect(body.missingScopes).not.toContain("moderator:manage:chat_settings");
    expect(body.missingScopes).toContain("user:write:chat");
    expect(body.missingScopes).not.toContain("chat:read");
  });

  it("requires moderator scopes for moderators but not broadcaster scopes", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ scopes: TWITCH_SCOPES.split(" ") }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const res = await runRoute("mod-token", "moderator");
    const body = await res.json();

    expect(body.requiredScopes).toEqual(TWITCH_REQUIRED_SCOPES.moderator);
    expect(body.requiredScopes).toContain("moderator:manage:chat_settings");
    expect(body.requiredScopes).not.toContain("channel:manage:moderators");
    expect(body.missingScopes).toEqual([]);
  });

  it("requires all scopes for broadcasters", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ scopes: ["chat:read"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const res = await runRoute("owner-token", "broadcaster");
    const body = await res.json();

    expect(body.requiredScopes).toEqual(TWITCH_SCOPES.split(" "));
    expect(body.missingScopes).toContain("channel:manage:moderators");
    expect(body.missingScopes).toContain("channel:manage:vips");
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

  it("limits cache-miss validation calls per token hash", async () => {
    const { checkRateLimit } = await import("../../../../src/lib/rateLimit");
    vi.mocked(checkRateLimit)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);

    const res = await runRoute("uncached-token");

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(vi.mocked(checkRateLimit).mock.calls[1][0]).toMatch(
      /^twitch-scopes-validate:[0-9a-f]{64}$/,
    );
  });

  it("caps total cache-miss validation calls globally", async () => {
    const { checkRateLimit } = await import("../../../../src/lib/rateLimit");
    vi.mocked(checkRateLimit)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);

    const res = await runRoute("another-uncached-token");

    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(vi.mocked(checkRateLimit).mock.calls[2][0]).toBe(
      "twitch-scopes-validate:global",
    );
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
