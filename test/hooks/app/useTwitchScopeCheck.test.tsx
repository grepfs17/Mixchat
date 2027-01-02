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
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/twitch/scopes?role=viewer",
      { credentials: "same-origin" },
    );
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

  it("does not retry a 401 session expiry", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

      const { result } = renderHook(() =>
        useTwitchScopeCheck({ accessToken: "expired-token", userId: "user-1" }),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe("error");

      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000);
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears previous role scope data when a 401 error occurs", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          requiredScopes: ["chat:read", "channel:manage:vips"],
          grantedScopes: ["chat:read"],
          missingScopes: ["channel:manage:vips"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result, rerender } = renderHook(
      ({
        accessToken,
        role,
      }: {
        accessToken: string;
        role: "viewer" | "moderator";
      }) => useTwitchScopeCheck({ accessToken, userId: "user-1" }, role),
      {
        initialProps: {
          accessToken: "shared-token",
          role: "viewer" as "viewer" | "moderator",
        },
      },
    );

    await waitFor(() => expect(result.current.status).toBe("missing"));
    expect(result.current.missingScopes).toEqual(["channel:manage:vips"]);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    rerender({ accessToken: "shared-token", role: "moderator" });

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.missingScopes).toEqual([]);
    expect(result.current.grantedScopes).toEqual([]);
    expect(result.current.requiredScopes).toEqual([]);
  });

  it("honors Retry-After when the scope endpoint is rate limited", async () => {
    vi.useFakeTimers();
    try {
      fetchMock
        .mockResolvedValueOnce(
          new Response(null, {
            status: 429,
            headers: { "Retry-After": "120" },
          }),
        )
        .mockResolvedValueOnce(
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
        useTwitchScopeCheck({ accessToken: "limited-token", userId: "user-1" }),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe("error");

      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(90_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps generic retry backoff at the base delay after Retry-After", async () => {
    vi.useFakeTimers();
    try {
      fetchMock
        .mockResolvedValueOnce(
          new Response(null, {
            status: 429,
            headers: { "Retry-After": "30" },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 502 }))
        .mockResolvedValueOnce(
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
        useTwitchScopeCheck({
          accessToken: "retry-after-backoff-token",
          userId: "user-1",
        }),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe("error");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(14_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(result.current.status).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });

  it("evicts the oldest cached token after reaching the cache limit", async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            requiredScopes: ["chat:read"],
            grantedScopes: ["chat:read"],
            missingScopes: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    for (let i = 0; i < 21; i++) {
      const { result, unmount } = renderHook(() =>
        useTwitchScopeCheck({ accessToken: `token-${i}`, userId: "user-1" }),
      );
      await waitFor(() => expect(result.current.status).toBe("ok"));
      unmount();
    }

    const { result } = renderHook(() =>
      useTwitchScopeCheck({ accessToken: "token-0", userId: "user-1" }),
    );
    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(fetchMock).toHaveBeenCalledTimes(22);
  });

  it("does not let focus bypass the retry backoff", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));

      const { result } = renderHook(() =>
        useTwitchScopeCheck({ accessToken: "retry-token", userId: "user-1" }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe("error");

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
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });
});
