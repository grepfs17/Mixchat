import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { normalizeKickSlug } from "../../lib/kickLinks";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { fetchKickEmoteSets, KickApiError } from "../../lib/kickServer";
import type { KickEmoteSet } from "../../lib/kick";

const CACHE_TTL_MS = 10 * 60_000;
const cache = new Map<
  string,
  {
    expiresAt: number;
    value: { sets: KickEmoteSet[]; emoteMap: Record<string, string> };
  }
>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ url, request }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  if (!checkRateLimit(`${clientAddress(request)}:kick-emotes`, 60, 60_000)) {
    return json({ error: "Too many requests" }, 429);
  }
  const slug = normalizeKickSlug(url.searchParams.get("slug") || "");
  if (!slug)
    return json({ error: "A valid Kick channel slug is required" }, 400);
  const key = slug.toLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return json(cached.value);

  try {
    const value = await fetchKickEmoteSets(slug);
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return json(value);
  } catch (error) {
    const status = error instanceof KickApiError ? error.status : 502;
    return json(
      {
        error:
          error instanceof Error ? error.message : "Failed to load Kick emotes",
      },
      status,
    );
  }
};
