/**
 * Sends a chat message via the server-side TikTok endpoint, throwing with the
 * server error message on failure.
 *
 * Kept separate from the server-only tiktok-live-connector client code so it
 * stays in the browser bundle.
 */
export async function sendTikTokChatMessage(
  username: string,
  message: string,
  channelName: string,
): Promise<void> {
  const res = await fetch("/api/tiktok-send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, message, channelName }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to send TikTok message");
  }
}
