import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { normalizeKickSlug } from "../../lib/kickLinks";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { fetchKickChannel, KickApiError } from "../../lib/kickServer";
import type { KickChannelInfo } from "../../lib/kick";

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { expiresAt: number; value: KickChannelInfo }>();
const inflight = new Map<string, Promise<KickChannelInfo>>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ url, request }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  if (!checkRateLimit(`${clientAddress(request)}:kick-channel`, 120, 60_000)) {
    return json({ error: "Too many requests" }, 429);
  }

  const slug = normalizeKickSlug(url.searchParams.get("slug") || "");
  if (!slug)
    return json({ error: "A valid Kick channel slug is required" }, 400);
  const key = slug.toLowerCase();

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return json(cached.value);
  }

  try {
    let pending = inflight.get(key);
    if (!pending) {
      pending = fetchKickChannel(slug).finally(() => {
        inflight.delete(key);
      });
      inflight.set(key, pending);
    }
    const channel = await pending;
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value: channel });
    return json(channel);
  } catch (error) {
    const status = error instanceof KickApiError ? error.status : 502;
    const message =
      error instanceof Error ? error.message : "Failed to load Kick channel";
    return json({ error: message }, status);
  }
};
