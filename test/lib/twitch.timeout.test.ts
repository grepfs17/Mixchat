import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getAllFollowedChannels } from "../../src/lib/twitch";

describe("getAllFollowedChannels timeouts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("aborts a stalled request instead of waiting forever", async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const request = getAllFollowedChannels("token", "client-id", "42");
    const outcome = expect(request).rejects.toThrow(/timed out after 5000ms/);
    await vi.advanceTimersByTimeAsync(5000);
    await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
