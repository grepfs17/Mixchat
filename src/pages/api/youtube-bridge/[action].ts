import type { APIRoute } from "astro";
import {
  bridgeAuthorized,
  bridgeViewer,
  enqueueBridgeCommand,
  isBridgeConnected,
  logBridgeChat,
  recordBridgeResult,
  registerBridge,
  takeBridgeCommands,
} from "../../../server/youtubeBridge";
import { ingestBridgeChat } from "../youtube-stream-chat";

const BRIDGE_ORIGINS = new Set([
  "https://www.youtube.com",
  "https://youtube.com",
  "https://m.youtube.com",
]);

function cors(origin: string | null): Record<string, string> {
  const allowed =
    origin && BRIDGE_ORIGINS.has(origin) ? origin : "https://www.youtube.com";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-mixchat-bridge-token",
    "Access-Control-Max-Age": "86400",
  };
}

function json(
  body: unknown,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors(origin) },
  });
}

export const OPTIONS: APIRoute = async ({ request }) =>
  new Response(null, { status: 204, headers: cors(request.headers.get("origin")) });

export const GET: APIRoute = async ({ params, url, request }) => {
  const origin = request.headers.get("origin");
  const token = request.headers.get("x-mixchat-bridge-token");
  if (params.action === "commands") {
    const videoId = url.searchParams.get("videoId");
    if (!bridgeAuthorized(token) || !videoId) {
      return json({ error: "Unauthorized" }, 401, origin);
    }
    // The poll is also a heartbeat. Without this, a server restart or a
    // long-lived page would leave the bridge marked disconnected.
    const wasConnected = isBridgeConnected(videoId);
    registerBridge(videoId);
    if (!wasConnected) {
      console.log("[YouTube Bridge] heartbeat from:", videoId);
    }
    return json({ commands: takeBridgeCommands(videoId) }, 200, origin);
  }
  if (params.action === "status") {
    if (!bridgeAuthorized(token)) {
      return json({ error: "Unauthorized" }, 401, origin);
    }
    const videoId = url.searchParams.get("videoId");
    return json(
      { connected: videoId ? isBridgeConnected(videoId) : false },
      200,
      origin,
    );
  }
  return json({ error: "Unknown action" }, 404, origin);
};

export const POST: APIRoute = async ({ params, request, url }) => {
  const origin = request.headers.get("origin");
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400, origin);
  }

  if (params.action === "hide-user") {
    // Called by the Mixchat UI, not the bridge page.
    const requestOrigin = origin || url.origin;
    if (requestOrigin !== url.origin && requestOrigin !== `http://${url.host}`) {
      return json({ error: "Forbidden" }, 403, origin);
    }
    if (!bridgeAuthorized(request.headers.get("x-mixchat-bridge-token"))) {
      return json({ error: "Unauthorized" }, 401, origin);
    }
    const videoId = body?.videoId;
    const author = body?.author;
    if (typeof videoId !== "string" || typeof author !== "string" || !author) {
      return json({ error: "videoId and author are required" }, 400, origin);
    }
    const command = enqueueBridgeCommand(videoId, "hideUser", { author });
    console.log(
      `[YouTube Bridge] queued hideUser for ${author} on ${videoId} (${command.id})`,
    );
    return json({ queued: true, id: command.id }, 200, origin);
  }

  if (!bridgeAuthorized(body?.token)) {
    return json({ error: "Unauthorized" }, 401, origin);
  }
  const videoId = body?.videoId;
  if (typeof videoId !== "string" || !videoId) {
    return json({ error: "videoId is required" }, 400, origin);
  }

  if (params.action === "hello") {
    registerBridge(videoId, { href: body?.href, title: body?.title });
    console.log("[YouTube Bridge] connected:", videoId, body?.href || "");
    return json({ ok: true }, 200, origin);
  }

  if (params.action === "debug") {
    console.log("[YouTube Bridge] page:", body?.message, videoId);
    return json({ ok: true }, 200, origin);
  }

  if (params.action === "messages") {
    registerBridge(videoId, { href: body?.href });
    const added = logBridgeChat(videoId, body?.response);
    const displayed = ingestBridgeChat(
      videoId,
      body?.response,
      bridgeViewer(videoId),
    );
    if (displayed > 0) {
      console.log(
        `[YouTube Bridge] applied ${displayed} AutoMod update(s) for ${videoId}`,
      );
    }
    return json({ ok: true, added, displayed }, 200, origin);
  }

  if (params.action === "result") {
    recordBridgeResult(String(body?.commandId || ""), body?.result);
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "Unknown action" }, 404, origin);
};
