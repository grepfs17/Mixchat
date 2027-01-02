import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetTwitchScopeCheckCacheForTests,
  useTwitchScopeCheck,
} from "../../../src/hooks/app/useTwitchScopeCheck";

describe("useTwitchScopeCheck", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    __resetTwitchScopeCheckCacheForTests();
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

  it("caches successful results per token across remounts", async () => {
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

    const first = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "cached-token", userId: "user-1" }),
    );
    await waitFor(() => expect(first.result.current.status).toBe("ok"));
    first.unmount();

    const second = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "cached-token", userId: "user-1" }),
    );
    await waitFor(() => expect(second.result.current.status).toBe("ok"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a failed check when the window regains focus", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));

    const { result } = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "retry-token", userId: "user-1" }),
    );
    await waitFor(() => expect(result.current.status).toBe("error"));

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          requiredScopes: ["chat:read"],
          grantedScopes: ["chat:read"],
          missingScopes: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
