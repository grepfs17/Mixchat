/** Per-channel layout overrides: channel login -> unified chat enabled. */
export type UnifyChatChannelOverrides = Record<string, boolean>;

export function isUnifyChatChannelOverrides(
  value: unknown,
): value is UnifyChatChannelOverrides {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === "boolean")
  );
}

/**
 * Validate a saved channel map and normalize its keys to the trimmed lowercase
 * logins the setter writes, so imported or hand-edited maps still resolve and
 * can be removed. Returns null when the map is invalid.
 */
export function normalizeUnifyChatChannelOverrides(
  value: unknown,
): UnifyChatChannelOverrides | null {
  if (!isUnifyChatChannelOverrides(value)) return null;
  const entries: Array<[string, boolean]> = [];
  for (const [rawKey, enabled] of Object.entries(value)) {
    const key = rawKey.trim().toLowerCase();
    if (key) entries.push([key, enabled]);
  }
  return Object.fromEntries(entries);
}

/**
 * Resolve the layout for a channel. Channels without an override follow the
 * global "Unify chats" setting. An explicit per-channel "Unified" choice yields
 * to the official YouTube embed, which replaces the custom YouTube chat.
 */
export function resolveUnifyChatEnabled(
  defaultEnabled: boolean,
  overrides: UnifyChatChannelOverrides,
  channelName: string | undefined,
  youtubeEmbedEnabled = false,
): boolean {
  const key = (channelName ?? "").trim().toLowerCase();
  if (!key) return defaultEnabled;
  const override = overrides[key];
  if (typeof override !== "boolean") return defaultEnabled;
  return youtubeEmbedEnabled && override ? false : override;
}
