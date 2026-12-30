import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HypeTrainState,
  PollState,
  PredictionState,
} from "../../../src/components/chat/shared/bannerTypes";

vi.mock("../../../src/lib/twitch", () => ({
  getActiveTwitchPoll: vi.fn(),
  getActiveTwitchPrediction: vi.fn(),
  getActiveTwitchHypeTrain: vi.fn(),
}));

import {
  getActiveTwitchPoll,
  getActiveTwitchPrediction,
  getActiveTwitchHypeTrain,
} from "../../../src/lib/twitch";
import { useLiveEventHydration } from "../../../src/hooks/chat/chatAppStateHelpers/useLiveEventHydration";

const mockedPoll = vi.mocked(getActiveTwitchPoll);
const mockedPrediction = vi.mocked(getActiveTwitchPrediction);
const mockedHypeTrain = vi.mocked(getActiveTwitchHypeTrain);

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

const activeHypeTrain: HypeTrainState = {
  level: 1,
  progress: 250,
  goal: 500,
  totalPoints: 250,
  topContributors: [{ displayName: "Fan", points: 250 }],
  endsAt: new Date("2026-01-01T00:05:00Z"),
};

describe("useLiveEventHydration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedPoll.mockResolvedValue(null);
    mockedPrediction.mockResolvedValue(null);
    mockedHypeTrain.mockResolvedValue(null);
  });

  it("hydrates the active poll, prediction, and Hype Train for the broadcaster", async () => {
    mockedPoll.mockResolvedValue(activePoll);
    mockedPrediction.mockResolvedValue(activePrediction);
    mockedHypeTrain.mockResolvedValue(activeHypeTrain);
    const setPoll = vi.fn();
    const setPrediction = vi.fn();
    const setHypeTrain = vi.fn();

    renderHook(() =>
      useLiveEventHydration({
        enabled: true,
        channelId: "123",
        setPoll,
        setPrediction,
        setHypeTrain,
      }),
    );

    await waitFor(() => expect(setHypeTrain).toHaveBeenCalled());
    expect(setPoll).toHaveBeenCalledTimes(1);
    expect(setPoll.mock.calls[0][0](null)).toEqual(activePoll);
    expect(setPrediction.mock.calls[0][0](null)).toEqual(activePrediction);
    expect(setHypeTrain.mock.calls[0][0](null)).toEqual(activeHypeTrain);
  });

  it("does nothing when hydration is disabled", async () => {
    const setPoll = vi.fn();
    const setPrediction = vi.fn();
    const setHypeTrain = vi.fn();

    renderHook(() =>
      useLiveEventHydration({
        enabled: false,
        channelId: "123",
        setPoll,
        setPrediction,
        setHypeTrain,
      }),
    );

    expect(mockedPoll).not.toHaveBeenCalled();
    expect(mockedPrediction).not.toHaveBeenCalled();
    expect(mockedHypeTrain).not.toHaveBeenCalled();
    expect(setPoll).not.toHaveBeenCalled();
    expect(setPrediction).not.toHaveBeenCalled();
    expect(setHypeTrain).not.toHaveBeenCalled();
  });

  it("keeps a live event that already populated the state", async () => {
    mockedPoll.mockResolvedValue(activePoll);
    mockedHypeTrain.mockResolvedValue(activeHypeTrain);
    const setPoll = vi.fn();
    const setPrediction = vi.fn();
    const setHypeTrain = vi.fn();
    const existingPoll: PollState = {
      ...activePoll,
      id: "poll-live",
      totalVotes: 7,
    };
    const existingHypeTrain: HypeTrainState = {
      ...activeHypeTrain,
      level: 2,
      progress: 100,
    };

    renderHook(() =>
      useLiveEventHydration({
        enabled: true,
        channelId: "123",
        setPoll,
        setPrediction,
        setHypeTrain,
      }),
    );

    await waitFor(() => expect(setHypeTrain).toHaveBeenCalled());
    expect(setPoll.mock.calls[0][0](existingPoll)).toBe(existingPoll);
    expect(setHypeTrain.mock.calls[0][0](existingHypeTrain)).toBe(
      existingHypeTrain,
    );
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
    const setHypeTrain = vi.fn();
    const { rerender } = renderHook(
      ({ channelId }) =>
        useLiveEventHydration({
          enabled: true,
          channelId,
          setPoll,
          setPrediction,
          setHypeTrain,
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
