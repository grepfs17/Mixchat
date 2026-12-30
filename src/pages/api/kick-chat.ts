import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { readJsonBody } from "../../server/jsonBody";
import { kickApiWithRetry } from "../../server/kickToken";
import { kickApiFetch, readKickApiError } from "../../lib/kickServer";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

const MAX_BODY_BYTES = 8 * 1024;
const MAX_CONTENT_CHARS = 500;
const MAX_CONTENT_BYTES = 2048;
const MAX_REPLY_ID_LENGTH = 80;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  if (!checkRateLimit(`${clientAddress(request)}:kick-chat`, 30, 60_000)) {
    return json({ error: "Too many messages, slow down" }, 429);
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return json({ error: body.error }, body.status);
  const payload = body.value as {
    broadcasterUserId?: unknown;
    content?: unknown;
    replyToMessageId?: unknown;
  };

  const broadcasterUserId = Number(payload.broadcasterUserId);
  const content = typeof payload.content === "string" ? payload.content : "";
  const trimmed = content.trim();
  const replyToMessageId =
    typeof payload.replyToMessageId === "string" && payload.replyToMessageId
      ? payload.replyToMessageId
      : undefined;

  if (!Number.isInteger(broadcasterUserId) || broadcasterUserId <= 0) {
    return json({ error: "broadcasterUserId is required" }, 400);
  }
  if (!trimmed) return json({ error: "Message content is required" }, 400);
  if (trimmed.length > MAX_CONTENT_CHARS) {
    return json(
      { error: `Kick messages are limited to ${MAX_CONTENT_CHARS} characters` },
      400,
    );
  }
  if (new TextEncoder().encode(trimmed).byteLength > MAX_CONTENT_BYTES) {
    return json({ error: "Message is too long" }, 400);
  }
  if (replyToMessageId && replyToMessageId.length > MAX_REPLY_ID_LENGTH) {
    return json({ error: "Invalid reply target" }, 400);
  }

  try {
    const res = await kickApiWithRetry(cookies, (token) =>
      kickApiFetch(token, "/public/v1/chat", {
        method: "POST",
        body: JSON.stringify({
          type: "user",
          broadcaster_user_id: broadcasterUserId,
          content: trimmed,
          ...(replyToMessageId
            ? { reply_to_message_id: replyToMessageId }
            : {}),
        }),
      }),
    );
    if (!res) return json({ error: "Not signed in to Kick" }, 401);
    if (!res.ok) {
      const message = await readKickApiError(
        res,
        "Failed to send Kick message",
      );
      const status =
        res.status === 401 || res.status === 403 || res.status === 429
          ? res.status
          : res.status === 400
            ? 400
            : 502;
      return json({ error: message }, status);
    }
    const data = await res.json().catch(() => ({}));
    const messageId = data?.data?.message_id;
    return json({
      success: true,
      messageId: messageId != null ? String(messageId) : undefined,
    });
  } catch (error) {
    console.error("Kick chat send error:", error);
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to send Kick message",
      },
      502,
    );
  }
};
