import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { normalizeTikTokUsername } from "../../lib/tiktokLinks";
import {
  getTikTokOwnerTwitch,
  sendTikTokMessage,
  tiktokSendConfigured,
} from "../../lib/tiktokLive";
import { readJsonBody } from "../../server/jsonBody";
import { authorizeChannel } from "../../server/wheelAuth";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

const MAX_BODY_BYTES = 8 * 1024;
const MAX_MESSAGE_LENGTH = 500;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("TikTok");

  if (!checkRateLimit(`${clientAddress(request)}:tiktok-send`, 20, 60_000)) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60" },
    });
  }

  if (!tiktokSendConfigured()) {
    return json({ error: "TikTok sending is not configured" }, 503);
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return json({ error: body.error }, body.status);
  const data = (body.value || {}) as {
    username?: unknown;
    message?: unknown;
    channelName?: unknown;
  };

  const channelName =
    typeof data.channelName === "string"
      ? data.channelName.trim().toLowerCase()
      : "";
  if (!channelName || !/^[a-z0-9_]{1,25}$/.test(channelName)) {
    return json({ error: "Twitch channel is required" }, 400);
  }
  const ownerTwitch = getTikTokOwnerTwitch();
  if (!ownerTwitch || channelName !== ownerTwitch) {
    return json(
      { error: "TikTok sending is restricted to the configured owner channel" },
      403,
    );
  }

  const auth = await authorizeChannel(cookies, {
    channelName,
    channelPlatform: "twitch",
  });
  if (auth === "unauthenticated") {
    return json({ error: "Not authenticated" }, 401);
  }
  if (auth !== "ok") {
    return json(
      { error: "Only the channel broadcaster can send TikTok messages" },
      403,
    );
  }

  const username =
    typeof data.username === "string"
      ? normalizeTikTokUsername(data.username)
      : null;
  if (!username) return json({ error: "Invalid TikTok username" }, 400);

  const message = typeof data.message === "string" ? data.message.trim() : "";
  if (!message) return json({ error: "Message is required" }, 400);
  if (message.length > MAX_MESSAGE_LENGTH) {
    return json(
      { error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer` },
      400,
    );
  }

  try {
    await sendTikTokMessage(username, message);
    return json({ ok: true }, 200);
  } catch (err) {
    const e = err as { name?: string; constructor?: { name?: string } } | null;
    const name = e?.constructor?.name || e?.name || "";
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error("[TikTok Send] Error:", rawMsg);
    if (
      name === "PremiumFeatureError" ||
      /requires an API key|paid plan|\b401\b|\b403\b/.test(rawMsg)
    ) {
      return json(
        {
          error:
            "TikTok sending requires an Euler Stream API key with a paid plan",
        },
        403,
      );
    }
    if (
      name === "SignatureRateLimitError" ||
      /rate limit|too many requests|\b429\b/i.test(rawMsg)
    ) {
      return json(
        { error: "TikTok sending is rate-limited, try again shortly" },
        429,
      );
    }
    if (
      name === "UserOfflineError" ||
      /isn't online|not online|offline/i.test(rawMsg)
    ) {
      return json({ error: "TikTok user is not live" }, 404);
    }
    return json(
      {
        error: "Failed to send TikTok message",
        ...(import.meta.env.MODE === "development" ? { details: rawMsg } : {}),
      },
      502,
    );
  }
};
