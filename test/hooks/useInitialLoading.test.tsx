import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useInitialLoading } from "../../src/hooks/app/useInitialLoading";
import type { PlatformSession } from "../../src/lib/types";

const session: PlatformSession = {
  platform: "twitch",
  accessToken: "token",
  userId: "42",
  displayName: "Me",
};

describe("useInitialLoading", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reveals the app after the cap even while channels are loading", () => {
    const setIsLoading = vi.fn();
    renderHook(() => useInitialLoading(false, session, false, setIsLoading));
    expect(setIsLoading).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(setIsLoading).toHaveBeenCalledWith(false);
  });

  it("reveals immediately without a twitch session", () => {
    const setIsLoading = vi.fn();
    renderHook(() => useInitialLoading(false, undefined, false, setIsLoading));
    expect(setIsLoading).toHaveBeenCalledWith(false);
  });

  it("reveals immediately once channels are ready", () => {
    const setIsLoading = vi.fn();
    renderHook(() => useInitialLoading(true, session, false, setIsLoading));
    expect(setIsLoading).toHaveBeenCalledWith(false);
  });
});
