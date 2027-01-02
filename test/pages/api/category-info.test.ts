import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("astro", () => ({
  APIRoute: {} as any,
}));

vi.mock("../../../src/lib/rateLimit", () => ({
  checkRateLimit: vi.fn(() => true),
}));

const mockedFetch = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", mockedFetch);
  mockedFetch.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

import { GET } from "../../../src/pages/api/category-info";

function makeRequest(
  name: string | null,
  cookies: Record<string, string> = {},
) {
  const qs = name ? `?name=${encodeURIComponent(name)}` : "";
  return {
    url: new URL(`http://localhost/api/category-info${qs}`),
    request: {
      headers: {
        get: (header: string) =>
          header === "x-forwarded-for" ? "127.0.0.1" : null,
      },
    },
    cookies: {
      get: (cookieName: string) => {
        const value = cookies[cookieName];
        return value ? { value } : undefined;
      },
    },
  } as any;
}

describe("GET /api/category-info", () => {
  it("returns 400 when the name parameter is missing", async () => {
    const res = await GET(makeRequest(null));
    expect(res.status).toBe(400);
  });

  it("merges IGDB release date, genres, summary, and cover with Helix data", async () => {
    vi.stubEnv("PUBLIC_TWITCH_CLIENT_ID", "client-igdb-1");
    vi.stubEnv("TWITCH_CLIENT_SECRET", "secret-igdb-1");

    mockedFetch.mockImplementation(async (input: string) => {
      if (input.includes("/oauth2/token")) {
        return {
          ok: true,
          json: async () => ({ access_token: "app-token", expires_in: 3600 }),
        };
      }
      if (input.includes("api.igdb.com/v4/games")) {
        return {
          ok: true,
          json: async () => [
            {
              name: "Hades",
              first_release_date: 1594339200,
              genres: [{ name: "Indie" }, { name: "Role-playing (RPG)" }],
              cover: {
                url: "//images.igdb.com/igdb/image/upload/t_thumb/cover.jpg",
              },
              summary: "A rogue-like dungeon crawler.",
            },
          ],
        };
      }
      if (input.includes("/helix/games")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                name: "Hades",
                box_art_url:
                  "https://static-cdn.jtvnw.net/ttv-boxart/123-{width}x{height}.jpg",
              },
            ],
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${input}`);
    });

    const res = await GET(makeRequest("Hades"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.name).toBe("Hades");
    expect(data.releaseDate).toBe("2020-07-10");
    expect(data.genres).toEqual(["Indie", "Role-playing (RPG)"]);
    expect(data.summary).toBe("A rogue-like dungeon crawler.");
    expect(data.coverUrl).toBe(
      "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/cover.jpg",
    );

    const igdbCall = mockedFetch.mock.calls.find(([input]) =>
      String(input).includes("api.igdb.com/v4/games"),
    );
    expect(igdbCall?.[1]?.body).toContain('search "Hades"');
    expect(igdbCall?.[1]?.body).not.toContain("category");

    // Second request should be served from cache.
    const callsBefore = mockedFetch.mock.calls.length;
    const cached = await GET(makeRequest("Hades"));
    expect(cached.status).toBe(200);
    expect(mockedFetch.mock.calls.length).toBe(callsBefore);
  });

  it("falls back to the user token for Helix cover art when app credentials are absent", async () => {
    vi.stubEnv("PUBLIC_TWITCH_CLIENT_ID", "client-fallback-1");
    vi.stubEnv("TWITCH_CLIENT_SECRET", "");

    mockedFetch.mockImplementation(async (input: string) => {
      if (input.includes("/helix/games")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                name: "Celeste",
                box_art_url:
                  "https://static-cdn.jtvnw.net/ttv-boxart/456-{width}x{height}.jpg",
              },
            ],
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${input}`);
    });

    const res = await GET(
      makeRequest("Celeste", { twitch_token: "user-token" }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.name).toBe("Celeste");
    expect(data.coverUrl).toBe(
      "https://static-cdn.jtvnw.net/ttv-boxart/456-285x380.jpg",
    );
    expect(data.releaseDate).toBeNull();
    expect(data.genres).toEqual([]);
  });

  it("returns 404 when no metadata is found", async () => {
    vi.stubEnv("PUBLIC_TWITCH_CLIENT_ID", "client-missing-1");
    vi.stubEnv("TWITCH_CLIENT_SECRET", "secret-missing-1");

    mockedFetch.mockImplementation(async (input: string) => {
      if (input.includes("/oauth2/token")) {
        return {
          ok: true,
          json: async () => ({ access_token: "app-token-missing" }),
        };
      }
      if (input.includes("api.igdb.com/v4/games")) {
        return { ok: true, json: async () => [] };
      }
      if (input.includes("/helix/games")) {
        return { ok: true, json: async () => ({ data: [] }) };
      }
      throw new Error(`Unexpected fetch: ${input}`);
    });

    const res = await GET(makeRequest("Not A Real Category"));
    expect(res.status).toBe(404);
  });
});
