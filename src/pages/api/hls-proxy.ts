import type { APIRoute } from "astro";
import { checkRateLimit } from "../../lib/rateLimit";
import { clientAddress } from "../../lib/clientAddress";
import { YT_USER_AGENT } from "../../lib/constants";

// Only allow proxying from trusted Twitch CDN domains.
// Variant playlists live on *.ttvnw.net. Segments live on *.twitchsvc.net.
const ALLOWED_HOST_RE =
  /^(?:[a-z0-9-]+\.)*ttvnw\.net$|^(?:[a-z0-9-]+\.)*twitchsvc\.net$/;

/**
 * Rewrite relative URLs in an HLS playlist body to absolute CDN URLs
 * so HLS.js resolves them against the CDN base, not the proxy base.
 */
function rewritePlaylist(text: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        return line;
      }
      return new URL(trimmed, base).toString();
    })
    .join("\n");
}

/**
 * Validate that a redirect Location header points to an allowed CDN host
 * to prevent SSRF via redirect chains.
 */
function isAllowedRedirect(location: string): boolean {
  try {
    return ALLOWED_HOST_RE.test(new URL(location).hostname);
  } catch {
    return false;
  }
}

export const GET: APIRoute = async ({ request, url, cookies }) => {
  // Require an active session to prevent open-proxy abuse.
  const twitchToken = cookies.get("twitch_token")?.value;
  const youtubeToken = cookies.get("youtube_token")?.value;
  if (!twitchToken && !youtubeToken) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Higher per-minute budget than stream-playlist: live playlists refresh
  // every 1-2 s, and a user may have several streams open simultaneously.
  if (!checkRateLimit(`${clientAddress(request)}:hls-proxy`, 600, 60_000)) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60" },
    });
  }

  const targetUrl = url.searchParams.get("url");
  if (!targetUrl) {
    return new Response(JSON.stringify({ error: "url parameter required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid url parameter" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!ALLOWED_HOST_RE.test(parsedTarget.hostname)) {
    return new Response(
      JSON.stringify({
        error: "Forbidden: only Twitch CDN domains are allowed",
      }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  }

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        "User-Agent": YT_USER_AGENT,
      },
      redirect: "manual",
    });

    // Handle redirects manually, validating each hop against the allowlist.
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("Location");
      if (!location || !isAllowedRedirect(location)) {
        return new Response(
          JSON.stringify({
            error: "Forbidden: redirect target is not on an allowed CDN domain",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
      const followRes = await fetch(location, {
        headers: { "User-Agent": YT_USER_AGENT },
        redirect: "manual",
      });
      if (!followRes.ok) {
        return new Response(
          JSON.stringify({
            error: `CDN redirect target returned ${followRes.status}`,
          }),
          {
            status: followRes.status,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      const contentType =
        followRes.headers.get("Content-Type") ??
        "application/vnd.apple.mpegurl";
      const text = await followRes.text();
      const isPlaylist =
        contentType.includes("mpegurl") || location.includes(".m3u8");
      const body = isPlaylist ? rewritePlaylist(text, location) : text;

      return new Response(body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "no-cache, no-store",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `CDN returned ${upstream.status}` }),
        {
          status: upstream.status,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const contentType =
      upstream.headers.get("Content-Type") ?? "application/vnd.apple.mpegurl";
    const text = await upstream.text();
    const isPlaylist =
      contentType.includes("mpegurl") || targetUrl.includes(".m3u8");
    const body = isPlaylist ? rewritePlaylist(text, targetUrl) : text;

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-cache, no-store",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (err) {
    console.error("HLS proxy error:", err);
    return new Response(JSON.stringify({ error: "Failed to fetch from CDN" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
