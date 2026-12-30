/**
 * Resolve the Kick access token from the httpOnly cookie, refreshing via the
 * refresh-token cookie when needed. Retries once when Kick rejects the access
 * token with 401.
 */
import type { AstroCookies } from "astro";
import { refreshProviderAccessToken } from "./providerTokens";

export async function kickApiWithRetry(
  cookies: AstroCookies,
  request: (accessToken: string) => Promise<Response>,
): Promise<Response | null> {
  let token = cookies.get("kick_token")?.value ?? null;
  if (!token) token = await refreshProviderAccessToken(cookies, "kick");
  if (!token) return null;

  let res = await request(token);
  if (res.status === 401) {
    const refreshed = await refreshProviderAccessToken(cookies, "kick");
    if (refreshed && refreshed !== token) {
      token = refreshed;
      res = await request(token);
    }
  }
  return res;
}
