import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  youtubeChatSync: vi.fn(),
  youtubeChatDetach: vi.fn(),
}));

vi.mock("../../src/lib/desktopShell", () => ({
  youtubeChatSync: mocks.youtubeChatSync,
  youtubeChatDetach: mocks.youtubeChatDetach,
  youtubeChatPopoutUrl: (videoId: string) => `popout:${videoId}`,
  openExternalUrl: vi.fn(),
}));

import DesktopYouTubeChat from "../../src/components/chat/shared/DesktopYouTubeChat";

const RECT = {
  x: 10,
  y: 20,
  width: 300,
  height: 400,
  top: 20,
  left: 10,
  right: 310,
  bottom: 420,
  toJSON: () => ({}),
} as DOMRect;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(RECT);
  mocks.youtubeChatSync.mockReset();
  mocks.youtubeChatDetach.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("DesktopYouTubeChat placement", () => {
  it("retries a failed placement without a geometry change", async () => {
    mocks.youtubeChatSync
      .mockRejectedValueOnce(new Error("shell unavailable"))
      .mockResolvedValue(undefined);

    render(<DesktopYouTubeChat videoId="abcdefghijk" />);
    await act(async () => {});

    expect(mocks.youtubeChatSync).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Could not open the official YouTube chat."),
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(mocks.youtubeChatSync).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText("Could not open the official YouTube chat."),
    ).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(mocks.youtubeChatSync).toHaveBeenCalledTimes(2);
  });

  it("stops retrying after three attempts at the same geometry", async () => {
    mocks.youtubeChatSync.mockRejectedValue(new Error("shell unavailable"));

    render(<DesktopYouTubeChat videoId="abcdefghijk" />);
    await act(async () => {});

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
    }

    expect(mocks.youtubeChatSync).toHaveBeenCalledTimes(3);
  });
});
