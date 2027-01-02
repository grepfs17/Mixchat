const TWITCH_IRC_WS_URL = "wss://irc-ws.chat.twitch.tv:443";
const IRC_ACTION_TIMEOUT_MS = 10_000;
const IRC_IDLE_CLOSE_MS = 60_000;

export interface SendTwitchIrcActionOptions {
  channelName: string;
  username: string;
  accessToken: string;
  message: string;
  replyParentMessageId?: string;
}

interface PendingAction {
  channel: string;
  text: string;
  replyParentMessageId?: string;
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
  sent: boolean;
}

interface SharedConnection {
  key: string;
  nick: string;
  ws: WebSocket;
  registered: boolean;
  joinedChannels: Set<string>;
  queue: PendingAction[];
  active: PendingAction | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

let sharedConnection: SharedConnection | null = null;

function sanitizeIrcValue(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/[\x00\x01]/g, "")
    .trim();
}

function findChannelTokenIndex(
  line: string,
  token: string,
  channel: string,
): number {
  const needle = ` ${token} #${channel}`;
  let index = line.indexOf(needle);
  while (index !== -1) {
    const next = line[index + needle.length];
    if (next === undefined || next === " ") return index;
    index = line.indexOf(needle, index + 1);
  }
  return -1;
}

function getNoticeFailure(line: string, channel: string): string | null {
  const index = findChannelTokenIndex(line, "NOTICE", channel);
  if (index === -1) return null;
  const msgId = line.match(/(?:^@|;)msg-id=([^;\s]+)/)?.[1];
  // Room-state notices use ids such as slow_on while chat send rejections
  // use msg_* ids. Only the latter fail the pending action.
  if (!msgId?.startsWith("msg_")) return null;
  const marker = ` NOTICE #${channel} :`;
  const markerIndex = line.indexOf(marker, index);
  const text =
    markerIndex >= 0 ? line.slice(markerIndex + marker.length).trim() : "";
  return `Message not sent: ${text || msgId}`;
}

function isUserStateForChannel(line: string, channel: string): boolean {
  return findChannelTokenIndex(line, "USERSTATE", channel) !== -1;
}

function getIrcCommand(line: string): string | null {
  let rest = line;
  if (rest.startsWith("@")) {
    const tagsEnd = rest.indexOf(" ");
    if (tagsEnd === -1) return null;
    rest = rest.slice(tagsEnd + 1);
  }
  if (rest.startsWith(":")) {
    const prefixEnd = rest.indexOf(" ");
    if (prefixEnd === -1) return null;
    rest = rest.slice(prefixEnd + 1);
  }
  const command = rest.split(" ", 1)[0];
  return command ? command.toUpperCase() : null;
}

const AUTH_FAILURE_PATTERN =
  /login authentication failed|improperly formatted auth|invalid nick/i;

function isAuthFailureLine(line: string, registered: boolean): boolean {
  const command = getIrcCommand(line);
  if (command === "PRIVMSG" || command === "USERNOTICE") return false;
  if (registered && command !== "NOTICE" && command !== "ERROR") return false;
  return AUTH_FAILURE_PATTERN.test(line);
}

function getEchoedActionPayload(
  line: string,
  nick: string,
  channel: string,
): string | null {
  let rest = line;
  if (rest.startsWith("@")) {
    const tagsEnd = rest.indexOf(" ");
    if (tagsEnd === -1) return null;
    rest = rest.slice(tagsEnd + 1);
  }
  if (!rest.startsWith(":")) return null;
  const prefixEnd = rest.indexOf(" ");
  if (prefixEnd === -1) return null;
  const prefix = rest.slice(1, prefixEnd);
  const bang = prefix.indexOf("!");
  const prefixNick = (
    bang === -1 ? prefix : prefix.slice(0, bang)
  ).toLowerCase();
  if (prefixNick !== nick) return null;
  const marker = `PRIVMSG #${channel} :`;
  const message = rest.slice(prefixEnd + 1);
  if (!message.startsWith(marker)) return null;
  return message.slice(marker.length);
}

function clearIdleTimer(conn: SharedConnection): void {
  if (conn.idleTimer) {
    clearTimeout(conn.idleTimer);
    conn.idleTimer = null;
  }
}

function clearActionTimer(action: PendingAction): void {
  if (action.timer) {
    clearTimeout(action.timer);
    action.timer = null;
  }
}

function sendActiveAction(conn: SharedConnection, action: PendingAction): void {
  action.sent = true;
  const replyPrefix = action.replyParentMessageId
    ? `@reply-parent-msg-id=${sanitizeIrcValue(action.replyParentMessageId)} `
    : "";
  conn.ws.send(
    `${replyPrefix}PRIVMSG #${action.channel} :\x01ACTION ${action.text}\x01`,
  );
}

function finishAction(
  conn: SharedConnection,
  action: PendingAction,
  error?: Error,
): void {
  clearActionTimer(action);
  if (conn.active === action) conn.active = null;
  if (error) action.reject(error);
  else action.resolve();
  processQueue(conn);
}

function rejectAllPending(conn: SharedConnection, error: Error): void {
  if (conn.active) {
    clearActionTimer(conn.active);
    const active = conn.active;
    conn.active = null;
    active.reject(error);
  }
  for (const action of conn.queue) {
    clearActionTimer(action);
    action.reject(error);
  }
  conn.queue = [];
}

function closeConnection(conn: SharedConnection, error?: Error): void {
  if (sharedConnection === conn) sharedConnection = null;
  clearIdleTimer(conn);
  rejectAllPending(conn, error ?? new Error("Twitch chat connection closed"));
  if (
    conn.ws.readyState === WebSocket.OPEN ||
    conn.ws.readyState === WebSocket.CONNECTING
  ) {
    conn.ws.close();
  }
}

function scheduleIdleClose(conn: SharedConnection): void {
  clearIdleTimer(conn);
  if (conn.active || conn.queue.length > 0) return;
  conn.idleTimer = setTimeout(() => {
    conn.idleTimer = null;
    closeConnection(conn);
  }, IRC_IDLE_CLOSE_MS);
}

function processQueue(conn: SharedConnection): void {
  if (!conn.registered || conn.active || conn.queue.length === 0) {
    if (!conn.active && conn.queue.length === 0) scheduleIdleClose(conn);
    return;
  }
  clearIdleTimer(conn);
  const action = conn.queue.shift()!;
  conn.active = action;
  action.timer = setTimeout(() => {
    closeConnection(conn, new Error("Timed out sending Twitch action message"));
  }, IRC_ACTION_TIMEOUT_MS);

  if (conn.joinedChannels.has(action.channel)) {
    sendActiveAction(conn, action);
    return;
  }
  conn.ws.send(`JOIN #${action.channel}`);
}

function handleMessage(conn: SharedConnection, rawData: unknown): void {
  const data = typeof rawData === "string" ? rawData : String(rawData ?? "");
  const lines = data.split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    if (line.startsWith("PING")) {
      conn.ws.send(`PONG ${line.slice(5)}`);
      continue;
    }
    if (isAuthFailureLine(line, conn.registered)) {
      closeConnection(conn, new Error("Twitch IRC authentication failed"));
      return;
    }
    if (!conn.registered && line.includes(" 001 ")) {
      conn.registered = true;
      processQueue(conn);
      continue;
    }
    const action = conn.active;
    if (!action) continue;

    if (!action.sent) {
      // Twitch sends USERSTATE to the joining client as soon as the channel
      // join succeeds, so it confirms readiness without needing the
      // membership capability. Notices before sending are unrelated to the
      // pending action (the PRIVMSG has not been issued yet).
      if (isUserStateForChannel(line, action.channel)) {
        conn.joinedChannels.add(action.channel);
        sendActiveAction(conn, action);
      }
      continue;
    }
    const failure = getNoticeFailure(line, action.channel);
    if (failure) {
      finishAction(conn, action, new Error(failure));
      continue;
    }
    const echoedPayload = getEchoedActionPayload(
      line,
      conn.nick,
      action.channel,
    );
    if (echoedPayload === `\x01ACTION ${action.text}\x01`) {
      finishAction(conn, action);
      continue;
    }
  }
}

function createConnection(
  key: string,
  token: string,
  nick: string,
): SharedConnection {
  const ws = new WebSocket(TWITCH_IRC_WS_URL);
  const conn: SharedConnection = {
    key,
    nick,
    ws,
    registered: false,
    joinedChannels: new Set(),
    queue: [],
    active: null,
    idleTimer: null,
  };

  ws.onopen = () => {
    ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
    ws.send(`PASS oauth:${token}`);
    ws.send(`NICK ${nick}`);
  };
  ws.onmessage = (event) => handleMessage(conn, event.data);
  ws.onerror = () => {
    closeConnection(conn, new Error("Failed to connect to Twitch chat"));
  };
  ws.onclose = (event) => {
    if (sharedConnection === conn) sharedConnection = null;
    clearIdleTimer(conn);
    const action = conn.active;
    if (action?.sent && event.code === 1000) {
      clearActionTimer(action);
      conn.active = null;
      action.resolve();
    }
    const error = new Error(
      action?.sent
        ? "Connection closed before Twitch confirmed the action message"
        : `Twitch chat connection closed${event.code ? ` (${event.code})` : ""}`,
    );
    rejectAllPending(conn, error);
  };

  return conn;
}

export function __resetTwitchIrcActionConnectionForTests(): void {
  if (sharedConnection) {
    closeConnection(sharedConnection, new Error("Connection reset"));
  }
}

/**
 * Send a /me action message over Twitch IRC. Twitch only supports /me as an
 * IRC command, and the browser's Helix proxy does not process slash commands.
 * Connections are pooled per session to avoid per-message connection churn.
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

  const key = `${nick}\0${token}`;
  if (sharedConnection && sharedConnection.key !== key) {
    closeConnection(sharedConnection, new Error("Twitch session changed"));
  }
  if (
    sharedConnection &&
    sharedConnection.ws.readyState !== WebSocket.CLOSED &&
    sharedConnection.ws.readyState !== WebSocket.CLOSING
  ) {
    clearIdleTimer(sharedConnection);
  } else {
    sharedConnection = createConnection(key, token, nick);
  }

  return new Promise((resolve, reject) => {
    sharedConnection!.queue.push({
      channel,
      text,
      replyParentMessageId,
      resolve,
      reject,
      timer: null,
      sent: false,
    });
    processQueue(sharedConnection!);
  });
}
