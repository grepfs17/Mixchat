import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bridgeAuthorized,
  enqueueBridgeCommand,
  recordBridgeResult,
  takeBridgeCommands,
  waitForBridgeResult,
} from "../../src/server/youtubeBridge";

const initialNodeEnv = process.env.NODE_ENV;
const initialToken = process.env.MIXCHAT_BRIDGE_TOKEN;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  if (initialNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = initialNodeEnv;
  }
  if (initialToken === undefined) {
    delete process.env.MIXCHAT_BRIDGE_TOKEN;
  } else {
    process.env.MIXCHAT_BRIDGE_TOKEN = initialToken;
  }
});

describe("bridgeAuthorized", () => {
  it("rejects the public dev fallback in production", () => {
    delete process.env.MIXCHAT_BRIDGE_TOKEN;
    process.env.NODE_ENV = "production";

    expect(bridgeAuthorized("mixchat-dev-bridge")).toBe(false);
  });

  it("accepts the configured token in production", () => {
    process.env.MIXCHAT_BRIDGE_TOKEN = "secret-token";
    process.env.NODE_ENV = "production";

    expect(bridgeAuthorized("secret-token")).toBe(true);
    expect(bridgeAuthorized("mixchat-dev-bridge")).toBe(false);
  });

  it("accepts the dev fallback outside production", () => {
    delete process.env.MIXCHAT_BRIDGE_TOKEN;
    process.env.NODE_ENV = "development";

    expect(bridgeAuthorized("mixchat-dev-bridge")).toBe(true);
  });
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
