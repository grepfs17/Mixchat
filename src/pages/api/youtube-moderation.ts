import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { googleFetch } from "../../lib/google";
import {
  resolveActiveLiveChatId,
  resolveLiveChatMessageId,
  invalidateLiveChatId,
} from "../../lib/youtubeLiveChat";
import { runAsModerationAction } from "../../lib/youtube";
import {
  clearBridgeHide,
  clearBridgeTimeout,
  emitBridgeHiddenNote,
  emitBridgeTimeoutNote,
  getAutomodTarget,
  markBridgeHide,
  markBridgeTimeout,
} from "./youtube-stream-chat";
import {
  bridgeAuthorized,
  connectedBridgeVideos,
  enqueueBridgeCommand,
  isBridgeConnected,
  waitForBridgeConnection,
  waitForBridgeResult,
} from "../../server/youtubeBridge";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../lib/constants";
import {
  getYouTubeAuthIdentity,
  getYouTubeSessionKey,
} from "../../server/youtubeAuth";

interface ModerationBody {
  action?: "delete" | "ban" | "timeout" | "automod" | "hideUser";
  videoId?: string;
  messageId?: string;
  channelId?: string;
  durationSeconds?: number;
  /** For delete: text of the message, used to resolve the official Data API id. */
  text?: string;
  /** For delete: render timestamp (ms) used to disambiguate matches. */
  publishedAtMs?: number;
  /** Display name used by the YouTube bridge DOM action. */
  displayName?: string;
  /** For automod: "approve" or "deny". */
  decision?: "approve" | "deny";
}

const MIN_TIMEOUT_SECONDS = 1;
const MAX_TIMEOUT_SECONDS = 86400;

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

/**
 * A bridge command that timed out after a poll was delivered, so it may still
 * run. Do not tell the caller to retry blindly in that case.
 */
function bridgeTimeoutResponse(delivered: boolean) {
  if (delivered) {
    return jsonResponse(
      {
        error:
          "The YouTube bridge received the action but did not report a result. Check the chat before retrying. The action may already have been applied.",
        indeterminate: true,
      },
      504,
    );
  }
  return jsonResponse(
    {
      error:
        "The YouTube bridge did not answer. Keep the YouTube window open and try again.",
    },
    504,
  );
}

function mapGoogleError(err: unknown): {
  status: number;
  message: string;
  invalidateChat?: boolean;
} {
  const status = (err as any)?.status ?? 500;
  const apiMessage: string | undefined = (err as any)?.body?.error?.message;

  if (status === 401) {
    return { status, message: "Not authenticated" };
  }
  if (status === 403) {
    if (
      apiMessage &&
      (apiMessage.includes("modificationNotAllowed") ||
        apiMessage.toLowerCase().includes("moderator"))
    ) {
      return {
        status,
        message: "Can't remove a moderator or the owner's message",
      };
    }
    return { status, message: "No permission to perform this action" };
  }
  if (status === 404) {
    if (apiMessage && apiMessage.toLowerCase().includes("modificationnotallowed")) {
      return {
        status,
        message: "Can't remove a moderator or the owner's message",
      };
    }
    return { status, message: "Message or chat not found", invalidateChat: true };
  }
  if (status === 400) {
    if (apiMessage && apiMessage.toLowerCase().includes("invalidlivechatid")) {
      return {
        status,
        message: "Live chat is no longer active",
        invalidateChat: true,
      };
    }
    return { status, message: apiMessage || "Invalid request" };
  }
  return { status, message: apiMessage || `YouTube API error: ${status}` };
}

export const POST: APIRoute = async ({ request, cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse();

  const clientAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (!checkRateLimit(`${clientAddress}:youtube-moderation`, 30, 60_000)) {
    return jsonResponse(
      { error: "Too many requests" },
      429,
      { "Retry-After": "60" },
    );
  }

  try {
    const body = (await request.json()) as ModerationBody;
    const {
      action,
      videoId,
      messageId,
      channelId,
      durationSeconds,
      text,
      publishedAtMs,
      displayName,
      decision,
    } = body;
    const auth = getYouTubeAuthIdentity(cookies);

    if (
      !action ||
      !["delete", "ban", "timeout", "automod", "hideUser"].includes(action)
    ) {
      return jsonResponse(
        { error: "action must be 'delete', 'ban', 'timeout', 'automod' or 'hideUser'" },
        400,
      );
    }
    if (!videoId || typeof videoId !== "string") {
      return jsonResponse({ error: "videoId is required" }, 400);
    }

    if (action === "automod") {
      if (!messageId || typeof messageId !== "string") {
        return jsonResponse(
          { error: "messageId is required for automod" },
          400,
        );
      }
      if (!decision || !["approve", "deny"].includes(decision)) {
        return jsonResponse(
          { error: "decision must be 'approve' or 'deny'" },
          400,
        );
      }

      // Resolve the same viewer-scoped session that received the hold.
      const sessionKey = getYouTubeSessionKey(videoId, auth.authKey);
      const target = getAutomodTarget(sessionKey, messageId);
      if (!target) {
        return jsonResponse(
          {
            error:
              "Auto-mod message not found. It may have already been handled, or the chat session is not connected.",
          },
          404,
        );
      }

      const automodItem = target.item;

      const buttons: any[] = Array.isArray(automodItem.moderation_buttons)
        ? automodItem.moderation_buttons
        : [];
      // YouTube labels the same actions "Approve"/"Deny" in some surfaces and
      // "Show"/"Hide" in the live chat popout.
      const labels =
        decision === "approve" ? ["approve", "show"] : ["deny", "hide"];
      const button = buttons.find((b: any) => {
        const text = [
          typeof b.text === "string" ? b.text : "",
          typeof b.label === "string" ? b.label : "",
        ]
          .join(" ")
          .toLowerCase();
        return labels.some((label) => text.includes(label));
      });
      if (!button || !button.endpoint) {
        return jsonResponse(
          { error: "Could not find moderation button on this message" },
          400,
        );
      }

      try {
        // NavigationEndpoint.call resolves the button's command and executes it
        // through the viewer's live-chat session. Passing the endpoint object
        // to actions.execute() would build an invalid request URL.
        await runAsModerationAction(() =>
          button.endpoint.call(target.yt.actions, { parse: true }),
        );
        return jsonResponse({ success: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[youtube-moderation] automod action failed:", msg);
        return jsonResponse(
          { error: `Failed to ${decision} message: ${msg}` },
          500,
        );
      }
    }

    if (action === "hideUser") {
      console.log(
        "[youtube-moderation] hideUser request:",
        JSON.stringify({
          videoId,
          channelId,
          displayName,
          connected: isBridgeConnected(videoId),
          connectedVideos: connectedBridgeVideos(),
        }),
      );
      if (!channelId || typeof channelId !== "string") {
        return jsonResponse(
          { error: "channelId is required for hideUser" },
          400,
        );
      }
      // The bridge executes as the signed-in YouTube window, which can hold
      // more permissions than the caller. Only the verified bridge owner may
      // use it, other callers have no Data API equivalent for this action.
      if (
        !auth.authenticated ||
        !bridgeAuthorized(request.headers.get("x-mixchat-bridge-token"))
      ) {
        return jsonResponse(
          {
            error:
              "Hiding a user from the channel requires the YouTube bridge owner.",
          },
          403,
        );
      }
      if (!isBridgeConnected(videoId)) {
        const connected = await waitForBridgeConnection(videoId);
        if (!connected) {
          return jsonResponse(
            {
              error:
                "The YouTube bridge window is not connected. Open it from the YouTube actions menu first.",
            },
            400,
          );
        }
      }
      const author = displayName || channelId;
      const sessionKey = getYouTubeSessionKey(videoId, auth.authKey);
      markBridgeHide(sessionKey, channelId);
      const command = enqueueBridgeCommand(videoId, "hideUser", { author });
      console.log(
        `[youtube-moderation] queued hideUser for ${author} on ${videoId} (${command.id})`,
      );
      const outcome = await waitForBridgeResult(command.id);
      if (outcome.status === "timeout") {
        if (!outcome.delivered) clearBridgeHide(sessionKey, channelId);
        return bridgeTimeoutResponse(outcome.delivered);
      }
      const result = outcome.result as
        | {
            ok?: boolean;
            error?: string;
            menu?: unknown;
            authors?: unknown;
          }
        | undefined;
      if (!result) {
        return bridgeTimeoutResponse(true);
      }
      if (result.ok === false) {
        clearBridgeHide(sessionKey, channelId);
        const detail = Array.isArray(result.menu)
          ? ` Menu: ${result.menu.join(", ")}`
          : Array.isArray(result.authors)
            ? ` Recent authors: ${result.authors.join(", ")}`
            : "";
        return jsonResponse(
          {
            error: `${result.error || "The bridge could not run the action"}.${detail}`,
          },
          500,
        );
      }
      emitBridgeHiddenNote(sessionKey, channelId, author);
      return jsonResponse({ success: true, via: "bridge", id: command.id });
    }

    if (action === "delete") {
      if (!messageId || typeof messageId !== "string") {
        return jsonResponse(
          { error: "messageId is required for delete" },
          400,
        );
      }
    } else {
      if (!channelId || typeof channelId !== "string") {
        return jsonResponse(
          { error: "channelId is required for ban/timeout" },
          400,
        );
      }
      if (action === "timeout") {
        if (
          typeof durationSeconds !== "number" ||
          !Number.isFinite(durationSeconds) ||
          durationSeconds < MIN_TIMEOUT_SECONDS ||
          durationSeconds > MAX_TIMEOUT_SECONDS
        ) {
          return jsonResponse(
            {
              error: `durationSeconds must be between ${MIN_TIMEOUT_SECONDS} and ${MAX_TIMEOUT_SECONDS}`,
            },
            400,
          );
        }
      }
    }

    if (
      action === "timeout" &&
      auth.authenticated &&
      bridgeAuthorized(request.headers.get("x-mixchat-bridge-token")) &&
      isBridgeConnected(videoId)
    ) {
      const author = displayName || channelId!;
      const sessionKey = getYouTubeSessionKey(videoId, auth.authKey);
      markBridgeTimeout(sessionKey, channelId!);
      const command = enqueueBridgeCommand(videoId, "timeoutUser", {
        author,
        seconds: durationSeconds as number,
      });
      const outcome = await waitForBridgeResult(command.id);
      if (outcome.status === "timeout") {
        if (!outcome.delivered) clearBridgeTimeout(sessionKey, channelId!);
        return bridgeTimeoutResponse(outcome.delivered);
      }
      const result = outcome.result as
        | { ok?: boolean; error?: string; menu?: unknown }
        | undefined;
      if (!result) {
        return bridgeTimeoutResponse(true);
      }
      if (result.ok === false) {
        clearBridgeTimeout(sessionKey, channelId!);
        const detail = Array.isArray(result.menu)
          ? ` Menu: ${result.menu.join(", ")}`
          : "";
        return jsonResponse(
          {
            error: `${result.error || "The bridge could not run the action"}.${detail}`,
          },
          500,
        );
      }
      emitBridgeTimeoutNote(
        sessionKey,
        channelId!,
        author,
        durationSeconds as number,
      );
      return jsonResponse({ success: true, via: "bridge", id: command.id });
    }

    const accessToken = cookies.get("youtube_token")?.value;
    if (!accessToken) {
      return jsonResponse({ error: "Not authenticated" }, 401);
    }

    if (action === "delete") {
      // The id rendered by youtubei.js (InnerTube) is NOT the same as the
      // official Data API liveChatMessage id, so we resolve the official id by
      // matching author channel + text before deleting. Fall back to the raw
      // id for streams where they happen to coincide.
      let idToDelete = messageId!;
      if (channelId || (text && text.length)) {
        try {
          const resolved = await resolveLiveChatMessageId(videoId, accessToken, {
            channelId,
            text,
            publishedAtMs,
          });
          if (resolved) idToDelete = resolved;
        } catch (err) {
          console.warn(
            "[youtube-moderation] Failed to resolve official message id:",
            err instanceof Error ? err.message : String(err),
          );
        }
      }

      try {
        await googleFetch(
          `https://www.googleapis.com/youtube/v3/liveChat/messages?id=${encodeURIComponent(idToDelete)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          },
          {
            action: "liveChatMessages.delete",
            videoId,
            messageId: idToDelete,
          },
        );
      } catch (err) {
        const mapped = mapGoogleError(err);
        if (mapped.invalidateChat) invalidateLiveChatId(videoId);
        return jsonResponse(
          { error: mapped.message },
          mapped.status,
        );
      }
      return jsonResponse({ success: true });
    }

    const liveChatId = await resolveActiveLiveChatId(videoId, accessToken);
    if (!liveChatId) {
      return jsonResponse(
        { error: "This video does not have an active live chat" },
        400,
      );
    }

    const snippet: Record<string, unknown> = {
      liveChatId,
      type: action === "timeout" ? "temporary" : "permanent",
      bannedUserDetails: { channelId },
    };
    if (action === "timeout") {
      snippet.banDurationSeconds = durationSeconds;
    }

    try {
      await googleFetch(
        "https://www.googleapis.com/youtube/v3/liveChat/bans?part=snippet",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ snippet }),
        },
        {
          action: "liveChatBans.insert",
          videoId,
          liveChatId,
          type: snippet.type,
        },
      );
    } catch (err) {
      const mapped = mapGoogleError(err);
      if (mapped.invalidateChat) invalidateLiveChatId(videoId);
      return jsonResponse({ error: mapped.message }, mapped.status);
    }

    return jsonResponse({ success: true });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    console.error("youtube-moderation API error:", {
      message: errorMessage,
      stack: errorStack,
    });
    return jsonResponse(
      {
        error: errorMessage,
        details:
          import.meta.env.MODE === "development" ? errorStack : undefined,
      },
      500,
    );
  }
};
