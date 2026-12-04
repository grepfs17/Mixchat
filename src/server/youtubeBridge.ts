import { Parser, YTNodes } from "youtubei.js";

/**
 * In-memory bridge between the YouTube popup webview and the chat UI.
 *
 * The webview is the signed-in browser. It posts the chat responses it already
 * receives and polls for commands. Nothing here stores YouTube credentials.
 */

const IDLE_MS = 15_000;
const MAX_SEEN = 2_000;

export interface BridgeCommand {
  id: string;
  type: string;
  [key: string]: unknown;
}

interface BridgeSession {
  lastSeen: number;
  href?: string;
  title?: string;
  /** Signed-in YouTube display name, from a chat response or the page. */
  viewerName?: string;
  seen: Set<string>;
}

const sessions = new Map<string, BridgeSession>();
const queues = new Map<string, BridgeCommand[]>();
const results = new Map<string, unknown>();
const waiters = new Map<string, (result: unknown) => void>();
let nextId = 1;

export function bridgeToken(): string {
  if (process.env.MIXCHAT_BRIDGE_TOKEN) {
    return process.env.MIXCHAT_BRIDGE_TOKEN;
  }
  // Packaged builds always receive a generated token. Refuse the public dev
  // fallback in production so a sidecar started without the shell stays locked.
  if (process.env.NODE_ENV === "production") return "";
  return "mixchat-dev-bridge";
}

export function bridgeAuthorized(token: unknown): boolean {
  const expected = bridgeToken();
  return (
    expected.length > 0 &&
    typeof token === "string" &&
    token === expected
  );
}

export function registerBridge(
  videoId: string,
  info: { href?: string; title?: string; viewerName?: string } = {},
): void {
  const existing = sessions.get(videoId);
  if (existing) {
    existing.lastSeen = Date.now();
    if (info.href) existing.href = info.href;
    if (info.title) existing.title = info.title;
    if (info.viewerName) existing.viewerName = info.viewerName;
    return;
  }
  sessions.set(videoId, {
    lastSeen: Date.now(),
    href: info.href,
    title: info.title,
    viewerName: info.viewerName,
    seen: new Set(),
  });
}

/** Viewer name the bridge page reported for this video, if any. */
export function bridgeViewer(videoId: string): string | undefined {
  return sessions.get(videoId)?.viewerName;
}

export function isBridgeConnected(videoId: string): boolean {
  const session = sessions.get(videoId);
  return !!session && Date.now() - session.lastSeen < IDLE_MS;
}

/** Video ids with a bridge heartbeat inside the idle window. */
export function connectedBridgeVideos(): string[] {
  const now = Date.now();
  return [...sessions.entries()]
    .filter(([, session]) => now - session.lastSeen < IDLE_MS)
    .map(([videoId]) => videoId);
}

/**
 * Waits a moment for the bridge heartbeat. A dev restart or a poll gap would
 * otherwise reject a valid action for no reason.
 */
export function waitForBridgeConnection(
  videoId: string,
  timeoutMs = 4000,
): Promise<boolean> {
  if (isBridgeConnected(videoId)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (isBridgeConnected(videoId)) {
        clearInterval(timer);
        resolve(true);
      } else if (Date.now() - started >= timeoutMs) {
        clearInterval(timer);
        resolve(false);
      }
    }, 250);
  });
}

export function enqueueBridgeCommand(
  videoId: string,
  type: string,
  payload: Record<string, unknown> = {},
): BridgeCommand {
  const command: BridgeCommand = { id: `br-${nextId++}`, type, ...payload };
  const queue = queues.get(videoId) || [];
  queue.push(command);
  queues.set(videoId, queue);
  return command;
}

export function takeBridgeCommands(
  videoId: string,
): BridgeCommand[] {
  const session = sessions.get(videoId);
  if (session) session.lastSeen = Date.now();
  const queue = queues.get(videoId) || [];
  queues.set(videoId, []);
  return queue;
}

export function recordBridgeResult(
  commandId: string,
  result: unknown,
): void {
  results.set(commandId, result);
  const waiter = waiters.get(commandId);
  if (waiter) waiter(result);
  console.log(
    "[YouTube Bridge] command result:",
    commandId,
    JSON.stringify(result).slice(0, 800),
  );
}

/**
 * Drops a timed-out command that the bridge has not polled yet, so it cannot
 * be delivered later. Command ids are globally unique. Returns true when a
 * poll already took the command, which leaves the outcome unknown.
 */
function expireQueuedCommand(commandId: string): boolean {
  for (const [videoId, queue] of queues) {
    const index = queue.findIndex((command) => command.id === commandId);
    if (index === -1) continue;
    queue.splice(index, 1);
    if (queue.length === 0) queues.delete(videoId);
    return false;
  }
  return true;
}

export type BridgeResultOutcome =
  | { status: "result"; result: unknown }
  | { status: "timeout"; delivered: boolean };

/** Resolves with the bridge's result, or a timeout with delivery state. */
export function waitForBridgeResult(
  commandId: string,
  timeoutMs = 8000,
): Promise<BridgeResultOutcome> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiters.delete(commandId);
      resolve({
        status: "timeout",
        delivered: expireQueuedCommand(commandId),
      });
    }, timeoutMs);
    waiters.set(commandId, (result) => {
      clearTimeout(timer);
      waiters.delete(commandId);
      resolve({ status: "result", result });
    });
  });
}

/**
 * Parses one raw `get_live_chat` response and logs only messages not seen
 * before. The webview sends the full response on every poll, so dedupe is
 * required.
 */
export function logBridgeChat(videoId: string, raw: unknown): number {
  const session = sessions.get(videoId);
  if (!session) return 0;
  let parsed: any;
  try {
    parsed = Parser.parseResponse(raw as any);
  } catch (error) {
    console.warn(
      "[YouTube Bridge] could not parse chat response:",
      error instanceof Error ? error.message : String(error),
    );
    return 0;
  }
  const contents = parsed?.continuation_contents;
  if (!contents) return 0;
  if (contents.viewer_name) {
    session.viewerName = String(contents.viewer_name);
  }
  let added = 0;
  for (const action of contents.actions || []) {
    if (!action?.is?.(YTNodes.AddChatItemAction)) continue;
    const item = action.as(YTNodes.AddChatItemAction)?.item;
    if (!item) continue;
    const id = item.id || `${item.type}:${item.timestamp}:${item.author?.name}`;
    if (!id || session.seen.has(id)) continue;
    session.seen.add(id);
    if (session.seen.size > MAX_SEEN) {
      const oldest = session.seen.values().next().value;
      if (oldest) session.seen.delete(oldest);
    }
    added++;
  }
  if (added > 0) {
    console.log(`[YouTube Bridge] ${added} new chat message(s) for ${videoId}`);
  }
  return added;
}
