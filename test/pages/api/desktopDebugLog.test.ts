import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("astro", () => ({
  APIRoute: {} as any,
}));

const ROUTE = "../../../src/pages/api/desktop/debug-log";

async function loadPost(platform: "desktop" | "web" = "desktop") {
  vi.resetModules();
  vi.stubEnv("PUBLIC_APP_PLATFORM", platform);
  return (await import(ROUTE)).POST;
}

function post(body: string) {
  return new Request("http://localhost/api/desktop/debug-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/desktop/debug-log", () => {
  it("404 outside desktop builds", async () => {
    const POST = await loadPost("web");
    const res = await POST({
      request: post(JSON.stringify({ scope: "hype-train", message: "x" })),
    } as any);
    expect(res.status).toBe(404);
  });

  it("400 for scopes outside the allowlist", async () => {
    const POST = await loadPost();
    const res = await POST({
      request: post(JSON.stringify({ scope: "tokens", message: "x" })),
    } as any);
    expect(res.status).toBe(400);
  });

  it("400 for invalid JSON and non-object bodies", async () => {
    const POST = await loadPost();
    const bad = await POST({ request: post("{nope") } as any);
    const nullBody = await POST({ request: post("null") } as any);
    expect(bad.status).toBe(400);
    expect(nullBody.status).toBe(400);
  });

  it("413 for oversized bodies", async () => {
    const POST = await loadPost();
    const res = await POST({
      request: post(
        JSON.stringify({ scope: "hype-train", message: "x".repeat(4000) }),
      ),
    } as any);
    expect(res.status).toBe(413);
  });

  it("logs the message with only primitive fields, sanitized", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const POST = await loadPost();
    const res = await POST({
      request: post(
        JSON.stringify({
          scope: "hype-train",
          message: "gate\nforged line",
          data: {
            level: 2,
            enabled: true,
            channelId: "mushu\tx",
            nested: { token: "secret" },
            list: [1, 2],
          },
        }),
      ),
    } as any);

    expect(res.status).toBe(204);
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0][0]);
    expect(line.startsWith("[debug:hype-train] gate forged line ")).toBe(true);
    expect(line).not.toContain("\n");
    expect(line).not.toContain("secret");
    expect(JSON.parse(line.slice(line.indexOf("{")))).toEqual({
      level: 2,
      enabled: true,
      channelId: "mushu x",
    });
  });
});
