import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PollState,
  PredictionState,
} from "../../../src/components/chat/shared/bannerTypes";

vi.mock("../../../src/lib/twitch", () => ({
  getActiveTwitchPoll: vi.fn(),
  getActiveTwitchPrediction: vi.fn(),
}));

import {
  getActiveTwitchPoll,
  getActiveTwitchPrediction,
} from "../../../src/lib/twitch";
import { useLiveEventHydration } from "../../../src/hooks/chat/chatAppStateHelpers/useLiveEventHydration";

const mockedPoll = vi.mocked(getActiveTwitchPoll);
const mockedPrediction = vi.mocked(getActiveTwitchPrediction);

const activePoll: PollState = {
  id: "poll-1",
  title: "Pick one",
  choices: [
    { id: "a", title: "A", votes: 2 },
    { id: "b", title: "B", votes: 1 },
  ],
  totalVotes: 3,
  endsAt: new Date("2026-01-01T00:05:00Z"),
  status: "active",
};

const activePrediction: PredictionState = {
  id: "pred-1",
  title: "Will we win?",
  outcomes: [
    { id: "a", title: "Yes", color: "blue", users: 1, channelPoints: 10 },
    { id: "b", title: "No", color: "pink", users: 0, channelPoints: 0 },
  ],
  totalPoints: 10,
  totalUsers: 1,
  status: "active",
  endsAt: new Date("2026-01-01T00:02:00Z"),
};

describe("useLiveEventHydration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedPoll.mockResolvedValue(null);
    mockedPrediction.mockResolvedValue(null);
  });

  it("hydrates the active poll and prediction for the broadcaster", async () => {
    mockedPoll.mockResolvedValue(activePoll);
    mockedPrediction.mockResolvedValue(activePrediction);
    const setPoll = vi.fn();
    const setPrediction = vi.fn();

    renderHook(() =>
      useLiveEventHydration({
        enabled: true,
        channelId: "123",
        setPoll,
        setPrediction,
      }),
    );

    await waitFor(() => expect(setPrediction).toHaveBeenCalled());
    expect(setPoll).toHaveBeenCalledTimes(1);
    expect(setPoll.mock.calls[0][0](null)).toEqual(activePoll);
    expect(setPrediction.mock.calls[0][0](null)).toEqual(activePrediction);
  });

  it("does nothing when hydration is disabled", async () => {
    const setPoll = vi.fn();
    const setPrediction = vi.fn();

    renderHook(() =>
      useLiveEventHydration({
        enabled: false,
        channelId: "123",
        setPoll,
        setPrediction,
      }),
    );

    expect(mockedPoll).not.toHaveBeenCalled();
    expect(mockedPrediction).not.toHaveBeenCalled();
    expect(setPoll).not.toHaveBeenCalled();
    expect(setPrediction).not.toHaveBeenCalled();
  });

  it("keeps a live event that already populated the state", async () => {
    mockedPoll.mockResolvedValue(activePoll);
    const setPoll = vi.fn();
    const setPrediction = vi.fn();
    const existingPoll: PollState = {
      ...activePoll,
      id: "poll-live",
      totalVotes: 7,
    };

    renderHook(() =>
      useLiveEventHydration({
        enabled: true,
        channelId: "123",
        setPoll,
        setPrediction,
      }),
    );

    await waitFor(() => expect(setPoll).toHaveBeenCalled());
    expect(setPoll.mock.calls[0][0](existingPoll)).toBe(existingPoll);
  });

  it("ignores a response that resolves after the channel changed", async () => {
    let resolveFirst: (value: PollState | null) => void = () => {};
    const firstResponse = new Promise<PollState | null>((resolve) => {
      resolveFirst = resolve;
    });
    const secondPoll: PollState = { ...activePoll, id: "poll-2" };
    mockedPoll
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce(secondPoll);
    mockedPrediction.mockResolvedValue(null);

    const setPoll = vi.fn();
    const setPrediction = vi.fn();
    const { rerender } = renderHook(
      ({ channelId }) =>
        useLiveEventHydration({
          enabled: true,
          channelId,
          setPoll,
          setPrediction,
        }),
      { initialProps: { channelId: "1" } },
    );

    rerender({ channelId: "2" });

    await waitFor(() => expect(setPoll).toHaveBeenCalledTimes(1));
    expect(setPoll.mock.calls[0][0](null)).toEqual(secondPoll);

    resolveFirst(activePoll);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(setPoll).toHaveBeenCalledTimes(1);
  });
});
