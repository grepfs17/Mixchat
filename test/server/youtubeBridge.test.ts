import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  enqueueBridgeCommand,
  recordBridgeResult,
  takeBridgeCommands,
  waitForBridgeResult,
} from "../../src/server/youtubeBridge";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("waitForBridgeResult", () => {
  it("drops an unclaimed command so it cannot be delivered after a timeout", async () => {
    const command = enqueueBridgeCommand("timeout-unclaimed", "hideUser", {
      author: "BadUser",
    });
    const wait = waitForBridgeResult(command.id);

    await vi.advanceTimersByTimeAsync(8000);

    await expect(wait).resolves.toEqual({
      status: "timeout",
      delivered: false,
    });
    expect(takeBridgeCommands("timeout-unclaimed")).toEqual([]);
  });

  it("reports an indeterminate outcome when the command was already claimed", async () => {
    const command = enqueueBridgeCommand("timeout-claimed", "timeoutUser", {
      author: "BadUser",
      seconds: 300,
    });
    expect(takeBridgeCommands("timeout-claimed").map((c) => c.id)).toContain(
      command.id,
    );

    const wait = waitForBridgeResult(command.id);
    await vi.advanceTimersByTimeAsync(8000);

    await expect(wait).resolves.toEqual({
      status: "timeout",
      delivered: true,
    });
  });

  it("returns the result unchanged when the bridge answers", async () => {
    const command = enqueueBridgeCommand("result-ok", "hideUser", {
      author: "BadUser",
    });
    const wait = waitForBridgeResult(command.id);

    recordBridgeResult(command.id, { ok: true });

    await expect(wait).resolves.toEqual({
      status: "result",
      result: { ok: true },
    });
  });
});
