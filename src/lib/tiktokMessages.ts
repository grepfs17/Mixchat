import type { TikTokMessage } from "./tiktokTypes";

type MessageTextShape = Pick<TikTokMessage, "parts">;
type MessageKeyShape = Pick<
  TikTokMessage,
  "author" | "authorChannelId" | "parts" | "messageType"
>;

export function getTikTokMessageText(msg: MessageTextShape): string {
  return msg.parts.map((p) => p.text || "").join("");
}

export function getTikTokMessageKey(msg: MessageKeyShape): string {
  const normalize = (value: string) =>
    value.normalize("NFKC").trim().toLowerCase();
  const identity = normalize(msg.authorChannelId || msg.author);
  return `${identity}|${normalize(getTikTokMessageText(msg))}|${msg.messageType ?? ""}`;
}

export function getUnmatchedTikTokOptimistic(
  real: TikTokMessage[],
  optimistic: TikTokMessage[],
): TikTokMessage[] {
  if (!optimistic.length) return optimistic;
  const realKeys = new Set(real.map(getTikTokMessageKey));
  return optimistic.filter(
    (item) => !realKeys.has(getTikTokMessageKey(item)),
  );
}
