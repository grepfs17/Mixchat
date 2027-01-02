import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";

const TWITCH_HELIX_BASE = "https://api.twitch.tv/helix";
const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const IGDB_GAMES_URL = "https://api.igdb.com/v4/games";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_CACHE_TTL_MS = 10 * 60 * 1000;

export interface CategoryInfo {
  name: string;
  coverUrl: string | null;
  releaseDate: string | null;
  genres: string[];
  summary: string | null;
}

interface CacheEntry {
  expires: number;
  data: CategoryInfo | null;
}

const cache = new Map<string, CacheEntry>();
let appToken: { token: string; expires: number; clientId: string } | null =
  null;
let appTokenRequest: Promise<string | null> | null = null;

function json(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

function resolveTemplateUrl(
  templateUrl: string,
  width: number,
  height: number,
): string {
  return templateUrl
    .replace(/%\{width\}/g, String(width))
    .replace(/\{width\}/g, String(width))
    .replace(/%\{height\}/g, String(height))
    .replace(/\{height\}/g, String(height));
}

function normalizeIgdbCover(url?: string): string | null {
  if (!url) return null;
  const withScheme = url.startsWith("//") ? `https:${url}` : url;
  return withScheme
    .replace(/^http:\/\//, "https://")
    .replace("/t_thumb/", "/t_cover_big_2x/");
}

function formatReleaseDate(seconds?: number): string | null {
  if (!seconds) return null;
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function escapeIgdbSearch(name: string): string {
  return name
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, " ")
    .trim();
}

async function getAppToken(
  clientId: string,
  clientSecret: string,
): Promise<string | null> {
  if (
    appToken &&
    appToken.clientId === clientId &&
    appToken.expires > Date.now()
  ) {
    return appToken.token;
  }
  if (appTokenRequest) return appTokenRequest;

  appTokenRequest = (async () => {
    try {
      const res = await fetch(TWITCH_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "client_credentials",
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        access_token?: string;
        expires_in?: number;
      };
      if (!data.access_token) return null;
      const ttlMs = (data.expires_in ?? 3600) * 1000;
      appToken = {
        token: data.access_token,
        expires: Date.now() + Math.max(0, ttlMs - 60_000),
        clientId,
      };
      return data.access_token;
    } catch {
      return null;
    } finally {
      appTokenRequest = null;
    }
  })();
  return appTokenRequest;
}

async function fetchHelixGame(
  name: string,
  accessToken: string,
  clientId: string,
): Promise<{ name: string; coverUrl: string | null } | null> {
  try {
    const res = await fetch(
      `${TWITCH_HELIX_BASE}/games?name=${encodeURIComponent(name)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Client-Id": clientId,
          Accept: "application/json",
        },
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{ name?: string; box_art_url?: string }>;
    };
    const game = data.data?.[0];
    if (!game?.name) return null;
    return {
      name: game.name,
      coverUrl: game.box_art_url
        ? resolveTemplateUrl(game.box_art_url, 285, 380)
        : null,
    };
  } catch {
    return null;
  }
}

interface IgdbGame {
  name?: string;
  first_release_date?: number;
  genres?: Array<{ name?: string }>;
  cover?: { url?: string };
  summary?: string;
}

async function fetchIgdbGame(
  name: string,
  accessToken: string,
  clientId: string,
): Promise<IgdbGame | null> {
  try {
    const query = `search "${escapeIgdbSearch(name)}"; fields name,first_release_date,genres.name,cover.url,summary; limit 1;`;
    const res = await fetch(IGDB_GAMES_URL, {
      method: "POST",
      headers: {
        "Client-ID": clientId,
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "Content-Type": "text/plain",
      },
      body: query,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as IgdbGame[];
    return Array.isArray(data) ? (data[0] ?? null) : null;
  } catch {
    return null;
  }
}

function buildCategoryInfo(
  requestedName: string,
  igdb: IgdbGame | null,
  helix: { name: string; coverUrl: string | null } | null,
): CategoryInfo | null {
  if (!igdb && !helix) return null;
  const genres = (igdb?.genres ?? [])
    .map((genre) => genre.name?.trim())
    .filter((genre): genre is string => Boolean(genre))
    .slice(0, 3);
  const coverUrl =
    normalizeIgdbCover(igdb?.cover?.url) ?? helix?.coverUrl ?? null;
  const info: CategoryInfo = {
    name: igdb?.name?.trim() || helix?.name || requestedName,
    coverUrl,
    releaseDate: formatReleaseDate(igdb?.first_release_date),
    genres,
    summary: igdb?.summary?.trim() || null,
  };
  if (
    !info.coverUrl &&
    !info.releaseDate &&
    info.genres.length === 0 &&
    !info.summary
  ) {
    return null;
  }
  return info;
}

export const GET: APIRoute = async ({ url, cookies, request }) => {
  if (!checkRateLimit(`${clientAddress(request)}:category-info`, 120, 60_000)) {
    return json({ error: "Too many requests" }, { status: 429 });
  }

  const name = url.searchParams.get("name")?.trim() || "";
  const hasControlChar = Array.from(name).some(
    (char) => char.charCodeAt(0) < 0x20,
  );
  if (!name || name.length > 120 || hasControlChar) {
    return json({ error: "Valid name parameter required" }, { status: 400 });
  }

  const cacheKey = name.toLowerCase();
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    if (!cached.data) {
      return json({ error: "Category not found" }, { status: 404 });
    }
    return json(cached.data);
  }

  const clientId = import.meta.env.PUBLIC_TWITCH_CLIENT_ID;
  const clientSecret = import.meta.env.TWITCH_CLIENT_SECRET;

  let helixGame: { name: string; coverUrl: string | null } | null = null;
  let igdbGame: IgdbGame | null = null;

  if (clientId && clientSecret) {
    const token = await getAppToken(clientId, clientSecret);
    if (token) {
      const [igdbResult, helixResult] = await Promise.all([
        fetchIgdbGame(name, token, clientId),
        fetchHelixGame(name, token, clientId),
      ]);
      igdbGame = igdbResult;
      helixGame = helixResult;
    }
  }

  if (!igdbGame && !helixGame) {
    const userToken = cookies.get("twitch_token")?.value;
    if (userToken && clientId) {
      helixGame = await fetchHelixGame(name, userToken, clientId);
    }
  }

  const info = buildCategoryInfo(name, igdbGame, helixGame);

  if (!info) {
    if (clientId && (clientSecret || cookies.get("twitch_token")?.value)) {
      cache.set(cacheKey, {
        expires: Date.now() + MISS_CACHE_TTL_MS,
        data: null,
      });
      return json({ error: "Category not found" }, { status: 404 });
    }
    return json({ error: "Category metadata unavailable" }, { status: 503 });
  }

  cache.set(cacheKey, {
    expires: Date.now() + CACHE_TTL_MS,
    data: info,
  });
  return json(info);
};
