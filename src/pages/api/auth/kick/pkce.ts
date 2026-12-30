import type { APIRoute } from "astro";
import { randomBytes, createHash } from "node:crypto";
import { IS_TWITCH_ONLY, twitchOnlyResponse } from "../../../../lib/constants";

function base64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export const POST: APIRoute = async ({ cookies }) => {
  if (IS_TWITCH_ONLY) return twitchOnlyResponse("Kick");
  const verifier = base64url(randomBytes(32));
  const codeChallenge = base64url(
    createHash("sha256").update(verifier).digest(),
  );
  const isSecure = import.meta.env.MODE !== "development";
  cookies.set("kick_code_verifier", verifier, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    maxAge: 10 * 60,
    path: "/",
  });

  return new Response(JSON.stringify({ codeChallenge }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
};
