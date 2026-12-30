import type { APIRoute } from "astro";
import { IS_TWITCH_ONLY } from "../../../lib/constants";
import {
  getKickAccessToken,
  getKickEnv,
  getKickUser,
} from "../../../lib/kickServer";

function htmlError(title: string, message: string, status: number) {
  return new Response(
    `<!DOCTYPE html>
<html>
<head><title>${title}</title></head>
<body>
<h1>${title}</h1>
<p>${message}</p>
<a href="/">Back to home</a>
</body>
</html>`,
    { status, headers: { "Content-Type": "text/html" } },
  );
}

export const GET: APIRoute = async ({ url, cookies, locals }) => {
  if (IS_TWITCH_ONLY) {
    return htmlError(
      "Kick Integrations Disabled",
      "This instance is configured for Twitch only. Kick authentication is not available.",
      403,
    );
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  if (!code)
    return htmlError("Auth Error", "Authorization code not found.", 400);
  if (!returnedState) {
    return htmlError("Auth Error", "Missing state parameter.", 400);
  }

  const expectedState = cookies.get("oauth_state")?.value;
  if (!expectedState || expectedState !== returnedState) {
    cookies.delete("oauth_state", { path: "/" });
    cookies.delete("kick_code_verifier", { path: "/" });
    return htmlError(
      "Authentication Failed",
      "Invalid state parameter. This could be a CSRF attack. Please try again.",
      403,
    );
  }
  cookies.delete("oauth_state", { path: "/" });

  const codeVerifier = cookies.get("kick_code_verifier")?.value;
  cookies.delete("kick_code_verifier", { path: "/" });

  const { clientId, clientSecret, redirectUri } = getKickEnv();
  if (!clientId || !redirectUri) {
    return htmlError(
      "Configuration Error",
      "Kick sign-in is not configured on this server.",
      500,
    );
  }

  try {
    const tokenData = await getKickAccessToken(code, {
      clientId,
      clientSecret,
      redirectUri,
      codeVerifier,
    });
    const user = await getKickUser(tokenData.accessToken);
    const isDev = import.meta.env.MODE === "development";
    const isSecure = !isDev;

    cookies.set("kick_token", tokenData.accessToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "lax",
      maxAge: tokenData.expiresIn || 7200,
      path: "/",
    });
    if (tokenData.refreshToken) {
      cookies.set("kick_refresh_token", tokenData.refreshToken, {
        httpOnly: true,
        secure: isSecure,
        sameSite: "strict",
        maxAge: tokenData.refreshExpiresIn || 30 * 24 * 60 * 60,
        path: "/",
      });
    }

    const sessionPayload = JSON.stringify({
      platform: "kick",
      userId: user.userId,
      displayName: user.name,
      username: user.name,
      profileImageUrl: user.profilePicture,
      accessToken: tokenData.accessToken,
      expiresAt: Date.now() + (tokenData.expiresIn ?? 7200) * 1000,
      timestamp: Date.now(),
    });
    const sessionPayloadJson = JSON.stringify(sessionPayload).replace(
      /</g,
      "\\u003c",
    );
    const returnedStateJson = JSON.stringify(returnedState).replace(
      /</g,
      "\\u003c",
    );

    return new Response(
      `<!DOCTYPE html>
<html>
<head><title>Kick Auth</title></head>
<body>
<script nonce="${locals.nonce}">
  (function () {
    var returnedState = ${returnedStateJson};
    var expectedState = null;
    try {
      if (window.opener && window.opener.sessionStorage) {
        expectedState = window.opener.sessionStorage.getItem('kick_oauth_state');
        window.opener.sessionStorage.removeItem('kick_oauth_state');
      }
    } catch (e) { /* opener may be cross-origin or inaccessible */ }
    if (!expectedState) {
      expectedState = sessionStorage.getItem('kick_oauth_state');
      sessionStorage.removeItem('kick_oauth_state');
    }
    if (!expectedState || expectedState !== returnedState) {
      document.body.innerText = 'Authentication failed: invalid state. Possible CSRF attack.';
      return;
    }

    var session = JSON.parse(${sessionPayloadJson});
    try {
      var sessions = JSON.parse(localStorage.getItem('mixchat_sessions:v1') || '{}');
      var persisted = Object.assign({}, session);
      delete persisted.accessToken;
      delete persisted.refreshToken;
      sessions.kick = persisted;
      localStorage.setItem('mixchat_sessions:v1', JSON.stringify(sessions));
    } catch (e) { /* storage unavailable */ }

    try {
      var persistedKick = Object.assign({}, session);
      delete persistedKick.accessToken;
      delete persistedKick.refreshToken;
      localStorage.setItem('mixchat_kick_auth', JSON.stringify({ session: persistedKick, ts: Date.now() }));
    } catch (e) { /* storage unavailable */ }

    try {
      if (window.opener && window.opener.postMessage) {
        window.opener.postMessage({ type: 'mixchat_session', session: session }, window.location.origin);
      }
    } catch (e) { /* cross-origin opener */ }

    if (window.opener) {
      try { window.close(); } catch (e) {}
      window.location.href = '/';
    } else {
      window.location.href = '/';
    }
  })();
</script>
</body>
</html>`,
      { status: 200, headers: { "Content-Type": "text/html" } },
    );
  } catch (error) {
    console.error("Kick OAuth callback error:", error);
    return htmlError(
      "Authentication Failed",
      "An error occurred during Kick authentication. Please try again.",
      500,
    );
  }
};
