import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { fetchKickHistory, KickApiError } from "../../lib/kickServer";

const CACHE_TTL_MS = 10_000;
const cache = new Map<
  number,
  { expiresAt: number; value: Array<Record<string, unknown>> }
>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ url, request }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  if (!checkRateLimit(`${clientAddress(request)}:kick-history`, 60, 60_000)) {
    return json({ error: "Too many requests" }, 429);
  }
  const channelId = Number(url.searchParams.get("channelId"));
  if (!Number.isInteger(channelId) || channelId <= 0) {
    return json({ error: "A valid channelId is required" }, 400);
  }
  const cached = cache.get(channelId);
  if (cached && cached.expiresAt > Date.now()) {
    return json({ messages: cached.value });
  }

  try {
    const messages = await fetchKickHistory(channelId);
    const serialized = messages.map((m) => ({
      ...m,
      timestamp: m.timestamp.toISOString(),
    }));
    cache.set(channelId, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: serialized,
    });
    return json({ messages: serialized });
  } catch (error) {
    const status = error instanceof KickApiError ? error.status : 502;
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load Kick chat history",
      },
      status,
    );
  }
};
