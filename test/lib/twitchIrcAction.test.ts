import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetTwitchIrcActionConnectionForTests,
  sendTwitchIrcAction,
} from "../../src/lib/twitchIrcAction";

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  url: string;
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code?: number }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code: 1000 });
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  emit(data: string) {
    this.onmessage?.({ data });
  }
}

let sockets: MockWebSocket[] = [];

function echoAction(
  ws: MockWebSocket,
  text: string,
  options?: { channel?: string; nick?: string; tags?: string },
): void {
  const channel = options?.channel ?? "channel";
  const nick = options?.nick ?? "viewer";
  const tags = options?.tags ? `@${options.tags} ` : "";
  ws.emit(
    `${tags}:${nick}!${nick}@${nick}.tmi.twitch.tv PRIVMSG #${channel} :\x01ACTION ${text}\x01\r\n`,
  );
}

describe("sendTwitchIrcAction", () => {
  beforeEach(() => {
    sockets = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
    __resetTwitchIrcActionConnectionForTests();
  });

  afterEach(() => {
    __resetTwitchIrcActionConnectionForTests();
    vi.unstubAllGlobals();
  });

  it("sends an authenticated /me message over IRC with reply context", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "Viewer",
      accessToken: "token",
      message: "waves",
      replyParentMessageId: "parent-1",
    });

    const ws = sockets[0];
    expect(ws.url).toBe("wss://irc-ws.chat.twitch.tv:443");

    ws.open();
    expect(ws.sent).toEqual([
      "CAP REQ :twitch.tv/tags twitch.tv/commands",
      "PASS oauth:token",
      "NICK viewer",
    ]);

    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    expect(ws.sent[3]).toBe("JOIN #channel");
    ws.emit(":viewer!viewer@viewer.tmi.twitch.tv JOIN #channel\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");

    expect(ws.sent[ws.sent.length - 1]).toBe(
      "@reply-parent-msg-id=parent-1 PRIVMSG #channel :\x01ACTION waves\x01",
    );

    let resolved = false;
    void promise.then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);

    // Unrelated USERSTATE updates do not confirm the action.
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    echoAction(ws, "other", { nick: "someone" });
    echoAction(ws, "other");
    await Promise.resolve();
    expect(resolved).toBe(false);

    echoAction(ws, "waves", { tags: "color=#ffffff;display-name=Viewer" });
    await expect(promise).resolves.toBeUndefined();
  });

  it("rejects when Twitch returns a NOTICE failure for the message", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":viewer!viewer@viewer.tmi.twitch.tv JOIN #channel\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    ws.emit(
      "@msg-id=msg_slowmode :tmi.twitch.tv NOTICE #channel :This room is in slow mode.\r\n",
    );

    await expect(promise).rejects.toThrow(
      "Message not sent: This room is in slow mode.",
    );
  });

  it("reuses the pooled connection for subsequent actions", async () => {
    const first = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "first",
    });
    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":viewer!viewer@viewer.tmi.twitch.tv JOIN #channel\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    echoAction(ws, "first");
    await first;

    const second = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "second",
    });
    expect(sockets).toHaveLength(1);
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION second\x01",
    );
    echoAction(ws, "second");
    await second;
  });

  it("resolves on a clean close after sending the action", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":viewer!viewer@viewer.tmi.twitch.tv JOIN #channel\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION waves\x01",
    );

    ws.close();
    await expect(promise).resolves.toBeUndefined();
  });

  it("sends after USERSTATE without requiring a JOIN echo", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION waves\x01",
    );

    echoAction(ws, "waves");
    await expect(promise).resolves.toBeUndefined();
  });

  it("does not match lines for a longer channel name", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "a",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #ab\r\n");
    ws.emit("@msg-id=msg_slowmode :tmi.twitch.tv NOTICE #ab :slow\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe("JOIN #a");

    ws.emit(":tmi.twitch.tv USERSTATE #a\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #a :\x01ACTION waves\x01",
    );

    ws.emit(":tmi.twitch.tv USERSTATE #ab\r\n");
    echoAction(ws, "waves", { channel: "ab" });
    let resolved = false;
    void promise.then(
      () => {
        resolved = true;
      },
      () => {},
    );
    await Promise.resolve();
    expect(resolved).toBe(false);

    ws.emit("@msg-id=msg_slowmode :tmi.twitch.tv NOTICE #a :slow mode\r\n");
    await expect(promise).rejects.toThrow("Message not sent: slow mode");
  });

  it("strips CTCP delimiters from the action body", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "wa\x01ves\x00",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION waves\x01",
    );

    echoAction(ws, "waves");
    await expect(promise).resolves.toBeUndefined();
  });

  it("ignores auth-failure phrases in chat messages", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    ws.emit(
      ":chatter!chatter@chatter.tmi.twitch.tv PRIVMSG #channel :invalid nick\r\n",
    );
    ws.emit(
      "@msg-id=announcement :tmi.twitch.tv USERNOTICE #channel :login authentication failed\r\n",
    );
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION waves\x01",
    );

    echoAction(ws, "waves");
    await expect(promise).resolves.toBeUndefined();
  });

  it("ignores channel notices received before the action is sent", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(
      "@msg-id=msg_followersonly :tmi.twitch.tv NOTICE #channel :This room is followers-only.\r\n",
    );
    expect(ws.sent[ws.sent.length - 1]).toBe("JOIN #channel");

    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    expect(ws.sent[ws.sent.length - 1]).toBe(
      "PRIVMSG #channel :\x01ACTION waves\x01",
    );

    echoAction(ws, "waves");
    await expect(promise).resolves.toBeUndefined();
  });

  it("ignores unrelated room-state notices after the action is sent", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    ws.emit(
      "@msg-id=slow_on :tmi.twitch.tv NOTICE #channel :This room is now in slow mode.\r\n",
    );
    ws.emit(
      ":tmi.twitch.tv NOTICE #channel :This room is now in subscribers-only mode.\r\n",
    );

    echoAction(ws, "waves");
    await expect(promise).resolves.toBeUndefined();
  });

  it("processes remaining lines after a failure notice resolves the action", async () => {
    const first = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "first",
    });
    const second = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "second",
    });
    const firstError = first.catch((error: Error) => error.message);

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    ws.emit(
      "@msg-id=msg_slowmode :tmi.twitch.tv NOTICE #channel :This room is in slow mode.\r\n" +
        ":viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #channel :\x01ACTION second\x01\r\n",
    );

    expect(await firstError).toBe(
      "Message not sent: This room is in slow mode.",
    );
    await expect(second).resolves.toBeUndefined();
  });

  it("processes remaining lines after an echoed action confirms", async () => {
    const first = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "first",
    });
    const second = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "token",
      message: "second",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv 001 viewer :Welcome\r\n");
    ws.emit(":tmi.twitch.tv USERSTATE #channel\r\n");
    ws.emit(
      ":viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #channel :\x01ACTION first\x01\r\n" +
        ":viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #channel :\x01ACTION second\x01\r\n",
    );

    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBeUndefined();
  });

  it("rejects when Twitch rejects the IRC login", async () => {
    const promise = sendTwitchIrcAction({
      channelName: "channel",
      username: "viewer",
      accessToken: "bad-token",
      message: "waves",
    });

    const ws = sockets[0];
    ws.open();
    ws.emit(":tmi.twitch.tv NOTICE * :Login authentication failed\r\n");

    await expect(promise).rejects.toThrow("Twitch IRC authentication failed");
  });
});
