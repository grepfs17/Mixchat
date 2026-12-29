import type { TikTokMessage } from "./tiktokTypes";

type MessageTextShape = Pick<TikTokMessage, "parts">;
type MessageKeyShape = Pick<
  TikTokMessage,
  "author" | "authorChannelId" | "parts" | "messageType"
>;

const OPTIMISTIC_MATCH_WINDOW_MS = 60_000;
const OPTIMISTIC_TTL_MS = 60_000;

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function getTikTokMessageText(msg: MessageTextShape): string {
  return msg.parts.map((p) => p.text || "").join("");
}

export function getTikTokMessageKey(msg: MessageKeyShape): string {
  const identity = normalizeText(msg.authorChannelId || msg.author);
  return `${identity}|${normalizeText(getTikTokMessageText(msg))}|${msg.messageType ?? ""}`;
}

function isApproximateMatch(
  optimistic: TikTokMessage,
  real: TikTokMessage,
): boolean {
  if ((optimistic.messageType ?? "") !== (real.messageType ?? "")) {
    return false;
  }
  if (
    normalizeText(getTikTokMessageText(optimistic)) !==
    normalizeText(getTikTokMessageText(real))
  ) {
    return false;
  }
  const optimisticTime = optimistic.timestamp?.getTime();
  const realTime = real.timestamp?.getTime();
  if (
    !Number.isFinite(optimisticTime) ||
    !Number.isFinite(realTime)
  ) {
    return false;
  }
  return Math.abs(realTime - optimisticTime) <= OPTIMISTIC_MATCH_WINDOW_MS;
}

export function getUnmatchedTikTokOptimistic(
  real: TikTokMessage[],
  optimistic: TikTokMessage[],
): TikTokMessage[] {
  if (!optimistic.length) return optimistic;

  const usedReal = new Set<number>();
  const unmatched: TikTokMessage[] = [];

  // Prefer exact author identity matches so a same-text message from another
  // viewer does not clear the optimistic row.
  for (const item of optimistic) {
    const key = getTikTokMessageKey(item);
    const exactIndex = real.findIndex(
      (candidate, index) =>
        !usedReal.has(index) && getTikTokMessageKey(candidate) === key,
    );
    if (exactIndex !== -1) {
      usedReal.add(exactIndex);
    } else {
      unmatched.push(item);
    }
  }

  // The sending TikTok account may differ from the linked channel handle, so
  // the echo will not share authorChannelId. Reconcile those rows by text and
  // approximate timestamp instead.
  const now = Date.now();
  const remaining: TikTokMessage[] = [];
  for (const item of unmatched) {
    const approximateIndex = real.findIndex(
      (candidate, index) =>
        !usedReal.has(index) && isApproximateMatch(item, candidate),
    );
    if (approximateIndex !== -1) {
      usedReal.add(approximateIndex);
      continue;
    }
    const itemTime = item.timestamp?.getTime();
    if (Number.isFinite(itemTime) && now - itemTime > OPTIMISTIC_TTL_MS) {
      continue;
    }
    remaining.push(item);
  }

  return remaining;
}
