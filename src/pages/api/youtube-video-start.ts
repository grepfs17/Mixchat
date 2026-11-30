import type { APIRoute } from "astro";
import { getInnertube } from "../../lib/youtube";
import { checkRateLimit } from "../../lib/rateLimit";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

const CACHE_TTL_MS = 10 * 60_000;
const VIDEO_ID_RE = /^[\w-]{11}$/;

const startCache = new Map<
  string,
  { startedAt: number | null; expires: number }
>();

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=300",
};

function json(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { ...JSON_HEADERS, ...(init.headers ?? {}) },
  });
}

/**
 * Returns the actual live broadcast start time for a YouTube video.
 *
 * Stream notes need this because a YouTube simulcast can start later than the
 * Twitch stream. Using the Twitch elapsed time would land on the wrong moment.
 */
export const GET: APIRoute = async ({ request, url }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse();

  const clientAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (!checkRateLimit(`${clientAddress}:youtube-video-start`, 60, 60_000)) {
    return json({ error: "Too many requests" }, { status: 429 });
  }

  const videoId = url.searchParams.get("videoId")?.trim();
  if (!videoId || !VIDEO_ID_RE.test(videoId)) {
    return json({ error: "Valid videoId parameter required" }, { status: 400 });
  }

  const cached = startCache.get(videoId);
  if (cached && cached.expires > Date.now()) {
    return json({ videoId, startedAt: cached.startedAt });
  }

  try {
    const yt = await getInnertube();
    const info = await yt.getInfo(videoId);
    const start = info.basic_info?.start_timestamp;
    const startedAt =
      start instanceof Date && !Number.isNaN(start.getTime())
        ? start.getTime()
        : null;
    startCache.set(videoId, {
      startedAt,
      expires: Date.now() + CACHE_TTL_MS,
    });
    return json({ videoId, startedAt });
  } catch (error) {
    console.error(
      "[youtube-video-start] failed:",
      error instanceof Error ? error.message : error,
    );
    return json(
      { error: "Failed to load YouTube stream start" },
      { status: 502 },
    );
  }
};
