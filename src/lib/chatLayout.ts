/** Per-channel layout overrides: channel login -> layout mode. */
export type ChatLayoutChannelOverride = "unified" | "split" | "embed";

export type ChatLayoutChannelOverrides = Record<
  string,
  ChatLayoutChannelOverride
>;

const LAYOUT_OVERRIDES: readonly ChatLayoutChannelOverride[] = [
  "unified",
  "split",
  "embed",
];

function isChatLayoutChannelOverride(
  value: unknown,
): value is ChatLayoutChannelOverride {
  return (
    typeof value === "string" &&
    (LAYOUT_OVERRIDES as readonly string[]).includes(value)
  );
}

/**
 * Validate a saved channel map and normalize its keys to the trimmed lowercase
 * logins the setter writes, so imported or hand-edited maps still resolve and
 * can be removed. Legacy boolean values are migrated (`true` unified, `false`
 * split). Invalid entries are dropped so one typo cannot wipe the rest of the
 * map. Returns null only when the stored value is not an object.
 */
export function normalizeChatLayoutChannelOverrides(
  value: unknown,
): ChatLayoutChannelOverrides | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const entries: Array<[string, ChatLayoutChannelOverride]> = [];
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = rawKey.trim().toLowerCase();
    if (!key) continue;
    if (typeof rawValue === "boolean") {
      entries.push([key, rawValue ? "unified" : "split"]);
      continue;
    }
    if (!isChatLayoutChannelOverride(rawValue)) continue;
    entries.push([key, rawValue]);
  }
  return Object.fromEntries(entries);
}

export interface ResolvedChatLayout {
  unifyChatEnabled: boolean;
  useYoutubeEmbed: boolean;
}

/**
 * Resolve the layout for a channel. Channels without an override follow the
 * global settings: unified chat keeps the custom YouTube chat, otherwise the
 * official embed setting decides. Explicit per-channel choices win in both
 * directions, including switching the official embed on or off for one
 * channel.
 */
export function resolveChatLayout(
  defaultUnifyChatEnabled: boolean,
  defaultUseYoutubeEmbed: boolean,
  overrides: ChatLayoutChannelOverrides,
  channelName: string | undefined,
): ResolvedChatLayout {
  const key = (channelName ?? "").trim().toLowerCase();
  const override = key ? overrides[key] : undefined;

  if (override === "unified") {
    return { unifyChatEnabled: true, useYoutubeEmbed: false };
  }
  if (override === "split") {
    return { unifyChatEnabled: false, useYoutubeEmbed: false };
  }
  if (override === "embed") {
    return { unifyChatEnabled: false, useYoutubeEmbed: true };
  }

  // Unified chat renders the custom YouTube feed, so it takes precedence.
  if (defaultUnifyChatEnabled) {
    return { unifyChatEnabled: true, useYoutubeEmbed: false };
  }
  return {
    unifyChatEnabled: false,
    useYoutubeEmbed: defaultUseYoutubeEmbed,
  };
}
