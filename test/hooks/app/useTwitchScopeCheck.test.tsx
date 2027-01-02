import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTwitchScopeCheck } from "../../../src/hooks/app/useTwitchScopeCheck";

describe("useTwitchScopeCheck", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays idle without an access token", () => {
    const { result } = renderHook(() => useTwitchScopeCheck(undefined));
    expect(result.current.status).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports missing scopes from the scope endpoint", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          requiredScopes: ["chat:read", "channel:manage:vips"],
          grantedScopes: ["chat:read"],
          missingScopes: ["channel:manage:vips"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result } = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "token", userId: "user-1" }),
    );

    await waitFor(() => expect(result.current.status).toBe("missing"));
    expect(result.current.missingScopes).toEqual(["channel:manage:vips"]);
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/twitch/scopes", {
      credentials: "same-origin",
    });
  });

  it("reports ok when no scopes are missing", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          requiredScopes: ["chat:read"],
          grantedScopes: ["chat:read"],
          missingScopes: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result } = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "token", userId: "user-1" }),
    );

    await waitFor(() => expect(result.current.status).toBe("ok"));
  });

  it("reports error when the check request fails", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 502 }));

    const { result } = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "token", userId: "user-1" }),
    );

    await waitFor(() => expect(result.current.status).toBe("error"));
  });
});
