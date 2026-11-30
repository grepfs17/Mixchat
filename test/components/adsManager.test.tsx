import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdPanel from "../../src/components/chat/shared/AdPanel";
import AdBreakBanner from "../../src/components/chat/shared/AdBreakBanner";
import AdsIndicator from "../../src/components/chat/shared/AdsIndicator";
import type { UseAdBreakNoticeResult } from "../../src/hooks/chat/useAdBreakNotice";

function makeNoticeState(
  overrides: Partial<UseAdBreakNoticeResult> = {},
): UseAdBreakNoticeResult {
  return {
    notice: null,
    schedule: {
      snoozeCount: 2,
      snoozeRefreshAt: null,
      nextAdAt: new Date(Date.now() + 4 * 60_000).toISOString(),
      lastAdAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      prerollFreeTimeSeconds: 0,
    },
    error: null,
    refresh: vi.fn(),
    snooze: vi.fn().mockResolvedValue(true),
    snoozing: false,
    runCommercial: vi.fn().mockResolvedValue(true),
    runningLength: null,
    dismiss: vi.fn(),
    ...overrides,
  };
}

describe("Ads Manager UI", () => {
  it("renders the shared schedule and uses the hook actions", async () => {
    const state = makeNoticeState();
    render(<AdPanel broadcasterId="123" adBreakNotice={state} />);

    expect(screen.getByText("Snoozes available: 2")).toBeInTheDocument();
    expect(screen.getByText(/Next ad break in/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Snooze/ }));
    await waitFor(() => expect(state.snooze).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: /Run Ad Break/ }));
    await waitFor(() =>
      expect(state.runCommercial).toHaveBeenCalledWith(90),
    );
  });

  it("shows the hook error and disables snooze at zero", () => {
    const state = makeNoticeState({
      error: "Reconnect Twitch to grant ad permissions.",
      schedule: {
        snoozeCount: 0,
        snoozeRefreshAt: null,
        nextAdAt: null,
        lastAdAt: null,
        prerollFreeTimeSeconds: 0,
      },
    });

    render(<AdPanel broadcasterId="123" adBreakNotice={state} />);

    expect(
      screen.getByText("Reconnect Twitch to grant ad permissions."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Snooze/ })).toBeDisabled();
  });

  it("remains interactive in preview mode without a hook", () => {
    render(<AdPanel broadcasterId="" preview />);

    expect(screen.getByText("Snoozes available: 2")).toBeInTheDocument();
    expect(
      screen.queryByText("Connect to Twitch as the broadcaster to manage ads."),
    ).not.toBeInTheDocument();
  });

  it("renders the ad break banner and disables snooze when exhausted", () => {
    const onSnooze = vi.fn();
    render(
      <AdBreakBanner
        notice={{ nextAdAt: new Date(Date.now() + 60_000), snoozeCount: 0 }}
        snoozing={false}
        onSnooze={onSnooze}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByText("Snoozes available: 0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Snooze/ })).toBeDisabled();
  });

  it("names the minimized pill and its pending snooze action", () => {
    const schedule = makeNoticeState().schedule!;
    const { rerender } = render(
      <AdsIndicator
        schedule={schedule}
        snoozing={false}
        runningLength={null}
        onSnooze={vi.fn()}
        onRun={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("group", { name: "Ads Manager" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Snooze next ad break" }),
    ).toBeInTheDocument();

    rerender(
      <AdsIndicator
        schedule={schedule}
        snoozing
        runningLength={null}
        onSnooze={vi.fn()}
        onRun={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Snoozing next ad break" }),
    ).toHaveTextContent("Snoozing...");
  });
});
