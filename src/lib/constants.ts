export const YT_USER_AGENT =
  (typeof process !== "undefined" && process.env?.YT_USER_AGENT) ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** When set to "true", disables all non-Twitch integrations (YouTube, TikTok, Google Drive). */
export const IS_TWITCH_ONLY = import.meta.env.PUBLIC_TWITCH_ONLY === "true";

/**
 * App platform that this bundle was built for. The desktop build sets
 * `PUBLIC_APP_PLATFORM=desktop`, which selects public-client OAuth flows
 * (Twitch Device Code Grant, Google PKCE) so no client secrets are shipped.
 * Unset/`web` keeps the hosted site's confidential-client flows unchanged.
 */
export const IS_DESKTOP = import.meta.env.PUBLIC_APP_PLATFORM === "desktop";

/**
 * Development-only desktop routes. The Tauri shell can run against the web dev
 * server, but those routes (`/api/desktop/open` and the Google handoff) must
 * not be live in every `bun run dev` session. Set `MIXCHAT_DESKTOP_DEV=1` in the
 * Mixchat dev server only when the shell is using it.
 */
export const IS_DESKTOP_DEV =
  !IS_DESKTOP &&
  typeof process !== "undefined" &&
  process.env?.MIXCHAT_DESKTOP_DEV === "1";

/** Twitch caps chat messages at 500 characters on both Helix and IRC. */
export const TWITCH_CHAT_MESSAGE_LIMIT = 500;

/** Twitch OAuth scopes requested by both the web and desktop login flows. */
export const TWITCH_SCOPES =
  "chat:read chat:edit user:read:email user:read:follows user:read:emotes user:read:subscriptions channel:read:redemptions channel:read:hype_train channel:read:polls channel:manage:polls channel:read:predictions channel:manage:predictions bits:read moderator:manage:chat_messages moderator:manage:banned_users moderator:manage:announcements moderator:manage:shoutouts moderator:manage:warnings moderator:manage:automod moderator:manage:chat_settings moderator:read:blocked_terms moderator:read:chat_settings moderator:read:unban_requests moderator:read:moderators moderator:read:vips user:read:moderated_channels user:write:chat channel:manage:broadcast channel:manage:raids channel:manage:moderators channel:manage:vips moderator:read:followers moderation:read channel:read:ads channel:manage:ads channel:edit:commercial";

export type TwitchScopeRole = "viewer" | "moderator" | "broadcaster";

const TWITCH_SCOPE_LIST = TWITCH_SCOPES.split(/\s+/).filter(Boolean);
const BROADCASTER_ONLY_SCOPES = new Set([
  "channel:read:redemptions",
  "channel:manage:polls",
  "channel:manage:predictions",
  "channel:manage:broadcast",
  "channel:manage:raids",
  "channel:manage:moderators",
  "channel:manage:vips",
  "channel:read:ads",
  "channel:manage:ads",
  "channel:edit:commercial",
]);
const MODERATOR_ONLY_SCOPES = new Set([
  "moderator:manage:chat_messages",
  "moderator:manage:banned_users",
  "moderator:manage:announcements",
  "moderator:manage:shoutouts",
  "moderator:manage:warnings",
  "moderator:manage:automod",
  "moderator:manage:chat_settings",
  "moderator:read:blocked_terms",
  "moderator:read:chat_settings",
  "moderator:read:unban_requests",
  "moderator:read:moderators",
  "moderator:read:vips",
  "moderator:read:followers",
  "moderation:read",
]);

export const TWITCH_REQUIRED_SCOPES: Record<TwitchScopeRole, string[]> = {
  viewer: TWITCH_SCOPE_LIST.filter(
    (scope) =>
      !BROADCASTER_ONLY_SCOPES.has(scope) && !MODERATOR_ONLY_SCOPES.has(scope),
  ),
  moderator: TWITCH_SCOPE_LIST.filter(
    (scope) => !BROADCASTER_ONLY_SCOPES.has(scope),
  ),
  broadcaster: TWITCH_SCOPE_LIST,
};

export function normalizeTwitchScopeRole(value: unknown): TwitchScopeRole {
  return value === "moderator" || value === "broadcaster" ? value : "viewer";
}

/** Returns a 403 Response for disabled non-Twitch API endpoints. */
export function twitchOnlyResponse(platform = "YouTube"): Response {
  return new Response(
    JSON.stringify({
      error: `${platform} integrations are disabled on this instance`,
    }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  );
}

export interface ModCommand {
  name: string;
  description: string;
  usage: string;
  /** Shown in autocomplete for regular viewers too. */
  allowNonMods?: boolean;
}

export const MOD_COMMANDS: ModCommand[] = [
  {
    name: "/announce",
    description: "Highlight a message with an optional color",
    usage: "/announce [color] <message>",
  },
  {
    name: "/me",
    description: "Send an action message",
    usage: "/me <message>",
    allowNonMods: true,
  },
  {
    name: "/title",
    description: "Set the stream title",
    usage: "/title <title>",
  },
  {
    name: "/game",
    description: "Set the stream category",
    usage: "/game <name>",
  },
  {
    name: "/pin",
    description: "Send a message and pin it to chat",
    usage: "/pin <message>",
  },
  {
    name: "/unpin",
    description: "Unpin the currently pinned chat message",
    usage: "/unpin",
  },
  {
    name: "/shoutout",
    description: "Promote another channel",
    usage: "/shoutout <username>",
  },
  {
    name: "/mod",
    description: "Add a moderator to the channel",
    usage: "/mod <username>",
  },
  {
    name: "/unmod",
    description: "Remove a moderator from the channel",
    usage: "/unmod <username>",
  },
  {
    name: "/vip",
    description: "Add a VIP to the channel",
    usage: "/vip <username>",
  },
  {
    name: "/unvip",
    description: "Remove a VIP from the channel",
    usage: "/unvip <username>",
  },
  {
    name: "/slow",
    description: "Enable slow mode",
    usage: "/slow [seconds]",
  },
  {
    name: "/slowoff",
    description: "Disable slow mode",
    usage: "/slowoff",
  },
  {
    name: "/subscribers",
    description: "Enable subscribers-only mode",
    usage: "/subscribers",
  },
  {
    name: "/subscribersoff",
    description: "Disable subscribers-only mode",
    usage: "/subscribersoff",
  },
  {
    name: "/commercial",
    description: "Run a commercial break",
    usage: "/commercial [seconds]",
  },
  { name: "/clear", description: "Clear the chat history", usage: "/clear" },
  {
    name: "/ban",
    description: "Permanently ban a user",
    usage: "/ban <username> [reason]",
  },
  {
    name: "/timeout",
    description: "Temporarily ban a user",
    usage: "/timeout <username> <duration> [reason]",
  },
  { name: "/unban", description: "Unban a user", usage: "/unban <username>" },
  {
    name: "/untimeout",
    description: "Remove a timeout from a user",
    usage: "/untimeout <username>",
  },
  {
    name: "/warn",
    description: "Send a formal warning to a user",
    usage: "/warn <username> <reason>",
  },
  {
    name: "/raid",
    description: "Start a raid to another channel",
    usage: "/raid <username>",
  },
  { name: "/unraid", description: "Cancel the current raid", usage: "/unraid" },
  {
    name: "/createpoll",
    description: "Create a Twitch poll from the stream tools menu",
    usage: "/createpoll",
  },
  {
    name: "/endpoll",
    description: "End the active Twitch poll",
    usage: "/endpoll",
  },
  {
    name: "/createprediction",
    description: "Create a Twitch prediction from the stream tools menu",
    usage: "/createprediction",
  },
  {
    name: "/lockprediction",
    description: "Lock the active Twitch prediction",
    usage: "/lockprediction",
  },
  {
    name: "/cancelprediction",
    description: "Cancel the active Twitch prediction",
    usage: "/cancelprediction",
  },
];
