const TWITCH_IRC_WS_URL = "wss://irc-ws.chat.twitch.tv:443";
const IRC_ACTION_TIMEOUT_MS = 10_000;

export interface SendTwitchIrcActionOptions {
  channelName: string;
  username: string;
  accessToken: string;
  message: string;
  replyParentMessageId?: string;
}

function sanitizeIrcValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function getNoticeFailure(line: string, channel: string): string | null {
  if (!line.includes(` NOTICE #${channel}`)) return null;
  const msgId = line.match(/(?:^@|;)msg-id=([^;\s]+)/)?.[1];
  const marker = ` NOTICE #${channel} :`;
  const markerIndex = line.indexOf(marker);
  const text =
    markerIndex >= 0 ? line.slice(markerIndex + marker.length).trim() : "";
  return `Message not sent: ${text || msgId || "Twitch rejected the message"}`;
}

function isUserStateForChannel(line: string, channel: string): boolean {
  return line.includes(` USERSTATE #${channel}`);
}

/**
 * Send a /me action message over Twitch IRC. Twitch only supports /me as an
 * IRC command, and the browser's Helix proxy does not process slash commands.
 */
export function sendTwitchIrcAction({
  channelName,
  username,
  accessToken,
  message,
  replyParentMessageId,
}: SendTwitchIrcActionOptions): Promise<void> {
  const channel = sanitizeIrcValue(channelName).replace(/^#/, "").toLowerCase();
  const nick = sanitizeIrcValue(username).toLowerCase();
  const text = sanitizeIrcValue(message);
  const token = sanitizeIrcValue(accessToken);

  if (!channel || !nick || !token) {
    return Promise.reject(new Error("Not connected to Twitch chat"));
  }
  if (!text) {
    return Promise.reject(new Error("Action message cannot be empty"));
  }

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(TWITCH_IRC_WS_URL);
    let settled = false;
    let joinSent = false;
    let joinConfirmed = false;
    let joinUserStateSeen = false;
    let sent = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close();
      }
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(
      () => finish(new Error("Timed out sending Twitch action message")),
      IRC_ACTION_TIMEOUT_MS,
    );

    ws.onopen = () => {
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      ws.send(`PASS oauth:${token}`);
      ws.send(`NICK ${nick}`);
    };

    ws.onmessage = (event) => {
      const data =
        typeof event.data === "string" ? event.data : String(event.data);
      const lines = data.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        if (
          /login authentication failed|improperly formatted auth|invalid nick/i.test(
            line,
          )
        ) {
          finish(new Error("Twitch IRC authentication failed"));
          return;
        }
        if (!joinSent && line.includes(" 001 ")) {
          joinSent = true;
          ws.send(`JOIN #${channel}`);
          continue;
        }
        if (sent) {
          if (isUserStateForChannel(line, channel)) {
            finish();
            return;
          }
          const failure = getNoticeFailure(line, channel);
          if (failure) {
            finish(new Error(failure));
            return;
          }
          continue;
        }
        const joined =
          line.includes(` JOIN #${channel}`) ||
          line.includes(" 366 ") ||
          line.endsWith(` 366 ${nick} #${channel} :End of /NAMES list`);
        if (joined) joinConfirmed = true;
        if (isUserStateForChannel(line, channel)) joinUserStateSeen = true;
        if (!joinConfirmed || !joinUserStateSeen) continue;
        sent = true;
        const replyPrefix = replyParentMessageId
          ? `@reply-parent-msg-id=${sanitizeIrcValue(replyParentMessageId)} `
          : "";
        ws.send(`${replyPrefix}PRIVMSG #${channel} :\x01ACTION ${text}\x01`);
      }
    };

    ws.onerror = () => {
      finish(new Error("Failed to connect to Twitch chat"));
    };

    ws.onclose = (event) => {
      if (settled || sent) return;
      finish(
        new Error(
          `Twitch chat connection closed${event.code ? ` (${event.code})` : ""}`,
        ),
      );
    };
  });
}
