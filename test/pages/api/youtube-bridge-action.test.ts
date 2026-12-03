import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET, POST } from "../../../src/pages/api/youtube-bridge/[action]";
import { takeBridgeCommands } from "../../../src/server/youtubeBridge";

const initialToken = process.env.MIXCHAT_BRIDGE_TOKEN;

beforeEach(() => {
  process.env.MIXCHAT_BRIDGE_TOKEN = "test-bridge-token";
});

afterEach(() => {
  if (initialToken === undefined) {
    delete process.env.MIXCHAT_BRIDGE_TOKEN;
  } else {
    process.env.MIXCHAT_BRIDGE_TOKEN = initialToken;
  }
});

function request(path: string, init: RequestInit = {}) {
  return new Request(`http://localhost${path}`, init);
}

describe("youtube bridge action route", () => {
  it("rejects hide-user without the bridge owner token", async () => {
    const req = request("/api/youtube-bridge/hide-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId: "hide-no-token", author: "BadUser" }),
    });

    const res = await POST({
      params: { action: "hide-user" },
      request: req,
      url: new URL(req.url),
    } as any);

    expect(res.status).toBe(401);
    expect(takeBridgeCommands("hide-no-token")).toEqual([]);
  });

  it("queues hide-user for the verified bridge owner", async () => {
    const req = request("/api/youtube-bridge/hide-user", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mixchat-bridge-token": "test-bridge-token",
      },
      body: JSON.stringify({ videoId: "hide-owner", author: "BadUser" }),
    });

    const res = await POST({
      params: { action: "hide-user" },
      request: req,
      url: new URL(req.url),
    } as any);

    expect(res.status).toBe(200);
    expect(takeBridgeCommands("hide-owner").map((c) => c.type)).toEqual([
      "hideUser",
    ]);
  });

  it("requires the token header for command polling", async () => {
    const queryOnly = await GET({
      params: { action: "commands" },
      request: request(
        "/api/youtube-bridge/commands?videoId=commands-query&token=test-bridge-token",
      ),
      url: new URL(
        "http://localhost/api/youtube-bridge/commands?videoId=commands-query&token=test-bridge-token",
      ),
    } as any);
    expect(queryOnly.status).toBe(401);

    const req = request("/api/youtube-bridge/commands?videoId=commands-header", {
      headers: { "x-mixchat-bridge-token": "test-bridge-token" },
    });
    const res = await GET({
      params: { action: "commands" },
      request: req,
      url: new URL(req.url),
    } as any);
    expect(res.status).toBe(200);
  });
});
