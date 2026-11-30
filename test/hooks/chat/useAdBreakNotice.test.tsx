import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAdBreakNotice } from "../../../src/hooks/chat/useAdBreakNotice";
import {
  TwitchApiError,
  getTwitchAdSchedule,
  snoozeTwitchNextAd,
  startTwitchCommercial,
  type TwitchAdSchedule,
} from "../../../src/lib/twitch";

vi.mock("../../../src/lib/twitch", () => {
  class MockTwitchApiError extends Error {
    status: number;

    constructor(message: string, status: number) {
      super(message);
      this.name = "TwitchApiError";
      this.status = status;
    }
  }

  return {
    TwitchApiError: MockTwitchApiError,
    getTwitchAdSchedule: vi.fn(),
    snoozeTwitchNextAd: vi.fn(),
    startTwitchCommercial: vi.fn(),
  };
});

const NOW = new Date("2026-01-01T12:00:00.000Z");

function makeSchedule(
  nextAdAtMs: number | null,
  overrides: Partial<TwitchAdSchedule> = {},
): TwitchAdSchedule {
  return {
    snoozeCount: 2,
    snoozeRefreshAt: null,
    nextAdAt: nextAdAtMs === null ? null : new Date(nextAdAtMs).toISOString(),
    lastAdAt: null,
    prerollFreeTimeSeconds: 0,
    ...overrides,
  };
}

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setup(enabled = true) {
  return renderHook(() =>
    useAdBreakNotice({ broadcasterId: "123", enabled }),
  );
}

describe("useAdBreakNotice", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.mocked(getTwitchAdSchedule).mockReset();
    vi.mocked(snoozeTwitchNextAd).mockReset();
    vi.mocked(startTwitchCommercial).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("does not poll when disabled", async () => {
    setup(false);
    await flush();

    expect(getTwitchAdSchedule).not.toHaveBeenCalled();
  });

  it("shows a notice inside the five-minute window", async () => {
    vi.mocked(getTwitchAdSchedule).mockResolvedValue(
      makeSchedule(NOW.getTime() + 4 * 60_000),
    );

    const { result } = setup();
    await flush();

    expect(result.current.notice?.nextAdAt.toISOString()).toBe(
      new Date(NOW.getTime() + 4 * 60_000).toISOString(),
    );
    expect(result.current.notice?.snoozeCount).toBe(2);
  });

  it("hides the notice outside the window and past the grace period", async () => {
    vi.mocked(getTwitchAdSchedule).mockResolvedValue(
      makeSchedule(NOW.getTime() + 6 * 60_000),
    );
    const future = setup();
    await flush();
    expect(future.result.current.notice).toBeNull();

    vi.mocked(getTwitchAdSchedule).mockResolvedValue(
      makeSchedule(NOW.getTime() - 3 * 60_000),
    );
    const stale = setup();
    await flush();
    expect(stale.result.current.notice).toBeNull();
  });

  it("keeps a dismissed notice hidden for the same break", async () => {
    const nextAdAt = NOW.getTime() + 4 * 60_000;
    vi.mocked(getTwitchAdSchedule).mockResolvedValue(makeSchedule(nextAdAt));

    const { result } = setup();
    await flush();
    expect(result.current.notice).not.toBeNull();

    act(() => result.current.dismiss());
    expect(result.current.notice).toBeNull();

    await flush(30_000);
    expect(getTwitchAdSchedule).toHaveBeenCalledTimes(2);
    expect(result.current.notice).toBeNull();
  });

  it("re-shows the banner when snoozing moves the break", async () => {
    vi.mocked(getTwitchAdSchedule).mockResolvedValue(
      makeSchedule(NOW.getTime() + 4 * 60_000),
    );
    vi.mocked(snoozeTwitchNextAd).mockResolvedValue(
      makeSchedule(NOW.getTime() + 3 * 60_000, { snoozeCount: 1 }),
    );

    const { result } = setup();
    await flush();
    act(() => result.current.dismiss());
    expect(result.current.notice).toBeNull();

    let ok = false;
    await act(async () => {
      ok = await result.current.snooze();
    });

    expect(ok).toBe(true);
    expect(result.current.notice?.snoozeCount).toBe(1);
  });

  it("stops polling on an auth error", async () => {
    vi.mocked(getTwitchAdSchedule).mockRejectedValue(
      new TwitchApiError("Reconnect Twitch to grant ad permissions.", 401),
    );

    const { result } = setup();
    await flush();
    expect(getTwitchAdSchedule).toHaveBeenCalledTimes(1);
    expect(result.current.error).toMatch(/Reconnect Twitch/);
    expect(result.current.schedule).toBeNull();

    await flush(90_000);
    expect(getTwitchAdSchedule).toHaveBeenCalledTimes(1);
  });

  it("keeps the schedule and retries after a 429", async () => {
    const schedule = makeSchedule(NOW.getTime() + 4 * 60_000);
    vi.mocked(getTwitchAdSchedule)
      .mockResolvedValueOnce(schedule)
      .mockRejectedValueOnce(new TwitchApiError("Too many requests", 429))
      .mockResolvedValue(schedule);

    const { result } = setup();
    await flush();
    expect(result.current.schedule).toEqual(schedule);

    await flush(30_000);
    expect(getTwitchAdSchedule).toHaveBeenCalledTimes(2);
    expect(result.current.schedule).toEqual(schedule);
    expect(result.current.error).toBe("Too many requests");
    expect(console.error).not.toHaveBeenCalled();

    await flush(30_000);
    expect(getTwitchAdSchedule).toHaveBeenCalledTimes(3);
    expect(result.current.error).toBeNull();
  });

  it("reports whether running a commercial succeeded", async () => {
    vi.mocked(getTwitchAdSchedule).mockResolvedValue(makeSchedule(null));
    vi.mocked(startTwitchCommercial).mockResolvedValue({
      length: 60,
      message: "Started",
      retry_after: 480,
    });

    const { result } = setup();
    await flush();

    let ok = false;
    await act(async () => {
      ok = await result.current.runCommercial(60);
    });

    expect(ok).toBe(true);
    expect(startTwitchCommercial).toHaveBeenCalledWith("123", 60);
  });
});
