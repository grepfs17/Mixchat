import type { APIContext, APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";

/**
 * Allowlist of Twitch Helix API path prefixes this proxy is permitted to call.
 * Any path not matching one of these is rejected with 400.
 * This prevents the endpoint being abused to reach arbitrary external services.
 */
const ALLOWED_PATH_PREFIXES = [
  "/helix/chat/emotes/global",
  "/helix/chat/emotes/user",
  "/helix/chat/emotes",
  "/helix/chat/badges/global",
  "/helix/chat/badges",
  "/helix/chat/settings", // read and update chat settings
  "/helix/chat/announcements", // send chat announcements
  "/helix/chat/shoutouts", // send shoutouts
  "/helix/chat/pins", // pin chat messages
  "/helix/subscriptions", // check user subscription to a broadcaster
  "/helix/users", // used to resolve broadcaster IDs -> display names
  "/helix/channels/followers", // used to get follower count for own channel
  "/helix/channels/vips", // add and remove channel VIPs
  "/helix/channel_points/custom_rewards", // used to resolve reward titles by reward ID
  "/helix/moderation", // moderation endpoints (moderators only)
  "/helix/chat/messages", // used to send messages via Helix
  "/helix/raids", // raid start/cancel endpoints
  "/helix/hypetrain/status", // used to check active hype trains (replaces deprecated /events)
  "/helix/polls", // create and end polls
  "/helix/predictions", // create, lock, resolve, and cancel predictions
  "/helix/channels/ads", // broadcaster ad schedule (get, snooze)
  "/helix/channels/commercial", // broadcaster start commercial
] as const;

const TWITCH_API_BASE = "https://api.twitch.tv";

/**
 * Server-side proxy for Twitch Helix API calls.
 *
 * Purpose: The client no longer needs to store the Twitch access token in
 * localStorage to make Twitch API calls (emotes, badges).  Instead it calls
 * this endpoint, which reads the token from the httpOnly "twitch_token" cookie
 * and forwards the request to Twitch on the server side.
 *
 * Usage: GET /api/twitch-proxy?path=/helix/chat/emotes/global
 *        GET /api/twitch-proxy?path=/helix/chat/emotes&broadcaster_id=12345
 *        GET /api/twitch-proxy?path=/helix/chat/badges/global
 */
function isPathAllowed(pathname: string): boolean {
  return ALLOWED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}

/**
 * Resolve the caller-supplied Helix path into an absolute upstream URL.
 *
 * The allowlist is checked against the *normalised* pathname, because the URL
 * parser rewrites dot segments: `/helix/users/../channels/modify` would pass a
 * raw-prefix check and then hit `/helix/channels/modify`. Percent-encoded dot
 * segments, encoded separators and backslashes are rejected outright: they
 * either normalise into another endpoint or become separators on Windows hosts.
 */
function buildTargetUrl(
  rawPath: string,
  forwardParams: URLSearchParams,
): string | null {
  if (!rawPath.startsWith("/") || rawPath.startsWith("//")) return null;
  if (/%(2e|2f|5c)/i.test(rawPath) || rawPath.includes("\\")) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawPath, TWITCH_API_BASE);
  } catch {
    return null;
  }
  if (parsed.origin !== TWITCH_API_BASE) return null;
  if (!isPathAllowed(parsed.pathname)) return null;

  // Merge an inline query (path=/helix/x?a=1) with the extra params so the
  // upstream request always has a single, well-formed query string.
  const search = new URLSearchParams(parsed.search);
  forwardParams.forEach((value, key) => search.append(key, value));
  const query = search.toString();

  return `${TWITCH_API_BASE}${parsed.pathname}${query ? `?${query}` : ""}`;
}

async function forwardRequest(
  method: string,
  targetUrl: string,
  accessToken: string,
  clientId: string,
  body?: unknown,
) {
  const headers: Record<string, string> = {
    "Client-Id": clientId,
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };

  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }

  try {
    const response = await fetch(targetUrl, init);
    const contentType =
      response.headers.get("content-type") || "application/json";
    const responseHeaders: Record<string, string> = {
      "Content-Type": contentType,
    };
    // Preserve upstream backoff so clients can pause instead of hammering.
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) responseHeaders["Retry-After"] = retryAfter;

    // 204/205 responses must not include a body. Return an empty Response
    // with the same status for those codes to avoid invalid Response errors.
    if (response.status === 204 || response.status === 205) {
      return new Response(null, {
        status: response.status,
        headers: responseHeaders,
      });
    }

    const text = await response.text();
    return new Response(text, {
      status: response.status,
      headers: responseHeaders,
    });
  } catch (err) {
    console.error("Error forwarding request to Twitch:", err);
    const bodyText = JSON.stringify({
      error: "Upstream request failed",
      details: err instanceof Error ? err.message : String(err),
    });
    return new Response(bodyText, {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
}

interface ProxyOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  limit: number;
  rateKey: string;
  withBody: boolean;
}

function jsonError(
  error: string,
  status: number,
  extraHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

async function handleProxy(
  context: APIContext,
  options: ProxyOptions,
): Promise<Response> {
  const { request, url, cookies } = context;

  if (
    !checkRateLimit(
      `${clientAddress(request)}:${options.rateKey}`,
      options.limit,
      60_000,
    )
  ) {
    return jsonError("Too many requests", 429, { "Retry-After": "60" });
  }

  try {
    const rawPath = url.searchParams.get("path");
    if (!rawPath) {
      return jsonError("path parameter required", 400);
    }

    const forwardParams = new URLSearchParams(url.searchParams);
    forwardParams.delete("path");
    const targetUrl = buildTargetUrl(rawPath, forwardParams);
    if (!targetUrl) {
      return jsonError(`Path not permitted: ${rawPath}`, 400);
    }

    // Read the access token from the httpOnly cookie, never from client input.
    const accessToken = cookies.get("twitch_token")?.value;
    if (!accessToken) {
      return jsonError("Not authenticated", 401);
    }

    const clientId = import.meta.env.PUBLIC_TWITCH_CLIENT_ID;
    if (!clientId) {
      return jsonError("Server configuration error", 500);
    }

    let parsedBody: unknown;
    if (options.withBody) {
      const body = await request.text().catch(() => "");
      if (body) {
        try {
          parsedBody = JSON.parse(body);
        } catch {
          return jsonError("Invalid JSON body", 400);
        }
      }
    }

    return await forwardRequest(
      options.method,
      targetUrl,
      accessToken,
      clientId,
      parsedBody,
    );
  } catch (error) {
    console.error(`Twitch proxy ${options.method} error:`, error);
    return jsonError("Proxy request failed", 500);
  }
}

export const GET: APIRoute = (context) =>
  handleProxy(context, {
    method: "GET",
    limit: 120,
    rateKey: "twitch-proxy",
    withBody: false,
  });

export const POST: APIRoute = (context) =>
  handleProxy(context, {
    method: "POST",
    limit: 60,
    rateKey: "twitch-proxy-post",
    withBody: true,
  });

export const PUT: APIRoute = (context) =>
  handleProxy(context, {
    method: "PUT",
    limit: 60,
    rateKey: "twitch-proxy-put",
    withBody: true,
  });

export const PATCH: APIRoute = (context) =>
  handleProxy(context, {
    method: "PATCH",
    limit: 60,
    rateKey: "twitch-proxy-patch",
    withBody: true,
  });

export const DELETE: APIRoute = (context) =>
  handleProxy(context, {
    method: "DELETE",
    limit: 60,
    rateKey: "twitch-proxy-delete",
    withBody: false,
  });
