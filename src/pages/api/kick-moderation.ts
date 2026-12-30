import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { readJsonBody } from "../../server/jsonBody";
import { kickApiWithRetry } from "../../server/kickToken";
import { kickApiFetch, readKickApiError } from "../../lib/kickServer";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";

const MAX_BODY_BYTES = 8 * 1024;
const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MIN_TIMEOUT_MINUTES = 1;
const MAX_TIMEOUT_MINUTES = 10080;
const MAX_REASON_LENGTH = 100;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parsePositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reason = value.trim();
  if (!reason) return undefined;
  return reason.slice(0, MAX_REASON_LENGTH);
}

export const POST: APIRoute = async ({ request, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  if (
    !checkRateLimit(`${clientAddress(request)}:kick-moderation`, 60, 60_000)
  ) {
    return json({ error: "Too many requests" }, 429);
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return json({ error: body.error }, body.status);
  const payload = body.value as Record<string, unknown>;
  const action = payload.action;

  let run: (token: string) => Promise<Response>;

  if (action === "delete") {
    const messageId =
      typeof payload.messageId === "string" ? payload.messageId.trim() : "";
    if (!MESSAGE_ID_RE.test(messageId)) {
      return json({ error: "A valid messageId is required" }, 400);
    }
    run = (token) =>
      kickApiFetch(token, `/public/v1/chat/${encodeURIComponent(messageId)}`, {
        method: "DELETE",
      });
  } else if (action === "ban" || action === "timeout" || action === "unban") {
    const broadcasterUserId = parsePositiveInt(payload.broadcasterUserId);
    const userId = parsePositiveInt(payload.userId);
    if (!broadcasterUserId) {
      return json({ error: "broadcasterUserId is required" }, 400);
    }
    if (!userId) return json({ error: "A valid userId is required" }, 400);

    if (action === "unban") {
      run = (token) =>
        kickApiFetch(token, "/public/v1/moderation/bans", {
          method: "DELETE",
          body: JSON.stringify({
            broadcaster_user_id: broadcasterUserId,
            user_id: userId,
          }),
        });
    } else {
      const reason = parseReason(payload.reason);
      let duration: number | undefined;
      if (action === "timeout") {
        const minutes = parsePositiveInt(payload.durationMinutes);
        if (
          !minutes ||
          minutes < MIN_TIMEOUT_MINUTES ||
          minutes > MAX_TIMEOUT_MINUTES
        ) {
          return json(
            {
              error: `durationMinutes must be between ${MIN_TIMEOUT_MINUTES} and ${MAX_TIMEOUT_MINUTES}`,
            },
            400,
          );
        }
        duration = minutes;
      }
      run = (token) =>
        kickApiFetch(token, "/public/v1/moderation/bans", {
          method: "POST",
          body: JSON.stringify({
            broadcaster_user_id: broadcasterUserId,
            user_id: userId,
            ...(duration !== undefined ? { duration } : {}),
            ...(reason ? { reason } : {}),
          }),
        });
    }
  } else {
    return json(
      { error: "action must be 'delete', 'ban', 'timeout' or 'unban'" },
      400,
    );
  }

  try {
    const res = await kickApiWithRetry(cookies, run);
    if (!res) return json({ error: "Not signed in to Kick" }, 401);
    if (!res.ok) {
      const message = await readKickApiError(res, "Kick moderation failed");
      const status =
        res.status === 401 || res.status === 403 || res.status === 429
          ? res.status
          : res.status === 400 || res.status === 404
            ? res.status
            : 502;
      return json({ error: message }, status);
    }
    return json({ success: true });
  } catch (error) {
    console.error("Kick moderation error:", error);
    return json(
      {
        error:
          error instanceof Error ? error.message : "Kick moderation failed",
      },
      502,
    );
  }
};
