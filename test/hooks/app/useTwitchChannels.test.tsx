import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useTwitchChannels } from "../../../src/hooks/app/useTwitchChannels";
import * as twitch from "../../../src/lib/twitch";
import type { PlatformSession } from "../../../src/lib/types";

vi.mock("../../../src/lib/twitch", () => ({
  getAllFollowedChannels: vi.fn(),
  getModeratedChannels: vi.fn(),
}));

const mockGetFollowed = vi.mocked(twitch.getAllFollowedChannels);
const mockGetModerated = vi.mocked(twitch.getModeratedChannels);
const onSessionInvalid = vi.fn();

const session: PlatformSession = {
  platform: "twitch",
  accessToken: "token-a",
  userId: "user-1",
  displayName: "Streamer",
};

function renderChannels(initialSession: PlatformSession = session) {
  return renderHook(
    ({ current }: { current: PlatformSession }) =>
      useTwitchChannels({
        session: current,
        isInitialAuthLoading: false,
        onSessionInvalid,
      }),
    { initialProps: { current: initialSession } },
  );
}

describe("useTwitchChannels: followed-channel fetch errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetModerated.mockResolvedValue([]);
  });

  it("exposes a fetch error instead of an empty successful state", async () => {
    mockGetFollowed.mockRejectedValue(new Error("500 Internal Server Error"));

    const { result } = renderChannels();

    await waitFor(() => expect(result.current.channelsLoading).toBe(false));
    expect(result.current.channelsReady).toBe(true);
    expect(result.current.channelsError).toContain("followed channels");
  });

  it("clears the error on the interval retry without restarting the session", async () => {
    vi.useFakeTimers();
    try {
      mockGetFollowed.mockRejectedValueOnce(
        new Error("500 Internal Server Error"),
      );
      const { result } = renderChannels();

      // Flush the initial failed fetch.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(result.current.channelsError).not.toBeNull();

      mockGetFollowed.mockResolvedValue([]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });

      expect(result.current.channelsError).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
