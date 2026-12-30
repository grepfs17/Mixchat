import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import { fetchKickChatConnection, KickApiError } from "../../lib/kickServer";

const CACHE_TTL_MS = 4 * 60_000;
const cache = new Map<
  number,
  {
    expiresAt: number;
    value: { provider: "pusher"; appKey: string; cluster: string };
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
  if (
    !checkRateLimit(
      `${clientAddress(request)}:kick-chat-connection`,
      120,
      60_000,
    )
  ) {
    return json({ error: "Too many requests" }, 429);
  }
  const chatroomId = Number(url.searchParams.get("chatroomId"));
  if (!Number.isInteger(chatroomId) || chatroomId <= 0) {
    return json({ error: "A valid chatroomId is required" }, 400);
  }
  const cached = cache.get(chatroomId);
  if (cached && cached.expiresAt > Date.now()) return json(cached.value);

  try {
    const value = await fetchKickChatConnection(chatroomId);
    cache.set(chatroomId, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return json(value);
  } catch (error) {
    const status = error instanceof KickApiError ? error.status : 502;
    const message =
      error instanceof Error ? error.message : "Failed to connect to Kick chat";
    return json({ error: message }, status);
  }
};
