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
 * Resolve the layout for a channel. Channels without an override follow the
 * global "Unify chats" setting.
 */
export function resolveUnifyChatEnabled(
  defaultEnabled: boolean,
  overrides: UnifyChatChannelOverrides,
  channelName: string | undefined,
): boolean {
  const key = (channelName ?? "").trim().toLowerCase();
  if (!key) return defaultEnabled;
  const override = overrides[key];
  return typeof override === "boolean" ? override : defaultEnabled;
}
