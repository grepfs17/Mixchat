import React from "react";
import type { SettingsItemDef } from "./types";
import type { EmoteAutocompleteMode } from "../../lib/types";
import { EMOTE_AUTOCOMPLETE_OPTIONS } from "../../lib/types";
import type {
  ChatLayoutChannelOverride,
  ChatLayoutChannelOverrides,
} from "../../lib/chatLayout";

/**
 * Minimal projection of a followed channel (structurally satisfied by the
 * app's `TwitchChannel`), so the settings UI does not depend on AppContainer.
 */
export interface FollowingChannelOption {
  name: string;
  displayName: string;
}

export interface ChatSettingsProps {
  unifyChatEnabled: boolean;
  onUnifyChatEnabledChange: (v: boolean) => void;
  chatLayoutChannelOverrides: ChatLayoutChannelOverrides;
  onChatLayoutChannelOverrideChange: (
    channelName: string,
    layout: ChatLayoutChannelOverride | null,
  ) => void;
  useYoutubeEmbed: boolean;
  onUseYoutubeEmbedChange: (v: boolean) => void;
  showDeletedMessages: boolean;
  onShowDeletedMessagesChange: (v: boolean) => void;
  markFirstMessages: boolean;
  onMarkFirstMessagesChange: (v: boolean) => void;
  markFirstMessageChannels: string[];
  onMarkFirstMessageChannelsChange: (v: string[]) => void;
  /** The user's Twitch following list, for the per-channel scope picker. */
  followingChannels: FollowingChannelOption[];
  maxDisplayedMessages: number;
  onMaxDisplayedMessagesChange: (v: number) => void;
  emoteAutocompleteMode: EmoteAutocompleteMode;
  onEmoteAutocompleteModeChange: (v: EmoteAutocompleteMode) => void;
  renderThirdPartyEmotesOnYoutube: boolean;
  onRenderThirdPartyEmotesOnYoutubeChange: (v: boolean) => void;
  showEmoteAutocompleteOnYoutube: boolean;
  onShowEmoteAutocompleteOnYoutubeChange: (v: boolean) => void;
  compactActions: boolean;
  onCompactActionsChange: (v: boolean) => void;
  keepModActionsVisible: boolean;
  onKeepModActionsVisibleChange: (v: boolean) => void;
  modActionsFirst: boolean;
  onModActionsFirstChange: (v: boolean) => void;
  doubleClickConfirmModActions: boolean;
  onDoubleClickConfirmModActionsChange: (v: boolean) => void;
}

function UnifyChatsSetting({
  unifyChatEnabled,
  onUnifyChatEnabledChange,
  chatLayoutChannelOverrides,
  onChatLayoutChannelOverrideChange,
  useYoutubeEmbed,
  followingChannels,
}: Pick<
  ChatSettingsProps,
  | "unifyChatEnabled"
  | "onUnifyChatEnabledChange"
  | "chatLayoutChannelOverrides"
  | "onChatLayoutChannelOverrideChange"
  | "useYoutubeEmbed"
  | "followingChannels"
>) {
  const hasOverrides = Object.keys(chatLayoutChannelOverrides).length > 0;
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={unifyChatEnabled}
          onChange={(e) => onUnifyChatEnabledChange(e.target.checked)}
        />
        <span>Unify chats</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, Twitch messages and chats from linked YouTube and TikTok
        channels appear together in a single chronological feed. Each platform
        keeps its own styling and features.
      </p>
      {(followingChannels.length > 0 || hasOverrides) && (
        <div className="embed-config-channel-picker">
          <p className="embed-config-description">
            Override the layout for individual channels. Channels left on
            "Default" follow the settings above.
          </p>
          <FollowingChannelList
            followingChannels={followingChannels}
            extraChannels={Object.keys(chatLayoutChannelOverrides)}
            searchPlaceholder="Search by name or login..."
            searchLabel="Search followed channels for chat layout"
            listLabel="Per-channel chat layout overrides"
            emptyFollowingMessage="No followed channels found. Log in with Twitch to load your following list."
            renderRow={(name, label, staleRow) => (
              <ChatLayoutChannelRow
                key={name}
                name={name}
                label={label}
                stale={staleRow}
                defaultEnabled={unifyChatEnabled}
                defaultUseYoutubeEmbed={useYoutubeEmbed}
                override={chatLayoutChannelOverrides[name.toLowerCase()]}
                onChange={onChatLayoutChannelOverrideChange}
              />
            )}
          />
        </div>
      )}
    </div>
  );
}

function ChatLayoutChannelRow({
  name,
  label,
  stale,
  defaultEnabled,
  defaultUseYoutubeEmbed,
  override,
  onChange,
}: {
  name: string;
  label: string;
  stale: boolean;
  defaultEnabled: boolean;
  defaultUseYoutubeEmbed: boolean;
  override: ChatLayoutChannelOverride | undefined;
  onChange: (
    channelName: string,
    layout: ChatLayoutChannelOverride | null,
  ) => void;
}) {
  const value = override ?? "";
  const defaultLabel = defaultEnabled
    ? "Unified"
    : defaultUseYoutubeEmbed
      ? "Official embed"
      : "Split";
  return (
    <div
      className={`embed-config-channel-option embed-config-channel-option--layout${stale ? " embed-config-channel-option--stale" : ""}`}
    >
      <span className="embed-config-channel-name">
        {label}
        {!stale && label.toLowerCase() !== name.toLowerCase() && (
          <span className="embed-config-channel-login">@{name}</span>
        )}
        {stale && (
          <span className="embed-config-channel-stale-note">not followed</span>
        )}
      </span>
      <select
        className="embed-config-select embed-config-channel-layout-select"
        aria-label={`Chat layout for ${label}`}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          onChange(
            name,
            next === "" ? null : (next as ChatLayoutChannelOverride),
          );
        }}
      >
        <option value="">Default ({defaultLabel})</option>
        <option value="unified">Unified</option>
        <option value="split">Split (custom YouTube chat)</option>
        <option value="embed">Official YouTube embed</option>
      </select>
    </div>
  );
}

function YoutubeEmbedSetting({
  useYoutubeEmbed,
  onUseYoutubeEmbedChange,
}: Pick<ChatSettingsProps, "useYoutubeEmbed" | "onUseYoutubeEmbedChange">) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={useYoutubeEmbed}
          onChange={(e) => onUseYoutubeEmbedChange(e.target.checked)}
        />
        <span>Use official YouTube chat embed</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        Replaces the custom YouTube chat with the official iframe embed. Note:
        This disables some features like custom emotes and unified chat for
        YouTube.
      </p>
    </div>
  );
}

function ShowDeletedSetting({
  showDeletedMessages,
  onShowDeletedMessagesChange,
}: Pick<
  ChatSettingsProps,
  "showDeletedMessages" | "onShowDeletedMessagesChange"
>) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={showDeletedMessages}
          onChange={(e) => onShowDeletedMessagesChange(e.target.checked)}
        />
        <span>Show deleted messages</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, deleted messages are hidden behind a click-to-reveal
        link. When disabled, they are removed from chat entirely.
      </p>
    </div>
  );
}

interface FollowingChannelListProps {
  followingChannels: FollowingChannelOption[];
  /** Saved channels that must stay listed even when no longer followed. */
  extraChannels: string[];
  searchPlaceholder: string;
  searchLabel: string;
  listLabel: string;
  emptyFollowingMessage: string;
  renderRow: (
    name: string,
    label: string,
    stale: boolean,
  ) => React.ReactNode;
}

function FollowingChannelList({
  followingChannels,
  extraChannels,
  searchPlaceholder,
  searchLabel,
  listLabel,
  emptyFollowingMessage,
  renderRow,
}: FollowingChannelListProps) {
  const [query, setQuery] = React.useState("");
  const listRef = React.useRef<HTMLDivElement>(null);
  const listedSet = React.useMemo(
    () => new Set(followingChannels.map((c) => c.name.toLowerCase())),
    [followingChannels],
  );

  // Search by login or display name. A leading @ is ignored so pasted
  // mentions still match.
  const trimmedQuery = query.trim().toLowerCase().replace(/^@+/, "");
  const filtered = trimmedQuery
    ? followingChannels.filter(
        (c) =>
          c.name.toLowerCase().includes(trimmedQuery) ||
          (c.displayName || c.name).toLowerCase().includes(trimmedQuery),
      )
    : followingChannels;
  // Saved channels that are no longer followed. They are rendered even when
  // the following list is empty (logged out / expired token) so saved choices
  // can always be cleared, and filtered by the search like every other row.
  const stale = extraChannels.filter((c) => !listedSet.has(c.toLowerCase()));
  const visibleStale = trimmedQuery
    ? stale.filter((c) =>
        c.toLowerCase().replace(/^@+/, "").includes(trimmedQuery),
      )
    : stale;

  const hasRows = filtered.length > 0 || visibleStale.length > 0;
  const hasChannels = followingChannels.length > 0 || extraChannels.length > 0;

  // A previous scroll position can hide the new, shorter result set.
  React.useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);

  return (
    <>
      {followingChannels.length === 0 && (
        <p className="embed-config-description embed-config-description--indented">
          {emptyFollowingMessage}
        </p>
      )}
      {hasChannels && (
        <input
          type="search"
          className="embed-config-select embed-config-channel-picker-search"
          placeholder={searchPlaceholder}
          aria-label={searchLabel}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {hasRows ? (
        <div
          ref={listRef}
          className="embed-config-channel-list"
          role="group"
          aria-label={listLabel}
        >
          {visibleStale.map((name) => renderRow(name, name, true))}
          {filtered.map((c) =>
            renderRow(c.name, c.displayName || c.name, false),
          )}
        </div>
      ) : (
        hasChannels && (
          <p className="embed-config-description embed-config-description--indented">
            No channels match your search.
          </p>
        )
      )}
    </>
  );
}

function MarkFirstChannelsPicker({
  followingChannels,
  selected,
  onSelectedChange,
}: {
  followingChannels: FollowingChannelOption[];
  selected: string[];
  onSelectedChange: (v: string[]) => void;
}) {
  const selectedSet = React.useMemo(
    () => new Set(selected.map((c) => c.toLowerCase())),
    [selected],
  );

  const toggle = (name: string, checked: boolean) => {
    const lower = name.toLowerCase();
    if (checked) {
      if (selectedSet.has(lower)) return;
      onSelectedChange([...selected, lower]);
    } else {
      onSelectedChange(selected.filter((c) => c.toLowerCase() !== lower));
    }
  };

  return (
    <div className="embed-config-channel-picker">
      <p className="embed-config-description embed-config-description--indented">
        Optionally limit the badge to channels from your Twitch following list.
        Leave all unchecked to apply on every channel.
      </p>
      <FollowingChannelList
        followingChannels={followingChannels}
        extraChannels={selected}
        searchPlaceholder="Search followed channels..."
        searchLabel="Search followed channels"
        listLabel="Allowed channels for first-message marks"
        emptyFollowingMessage="No followed channels found. Log in with Twitch to load your following list."
        renderRow={(name, label, staleRow) => (
          <label
            key={name}
            className={`embed-config-channel-option${staleRow ? " embed-config-channel-option--stale" : ""}`}
          >
            <input
              type="checkbox"
              checked={selectedSet.has(name.toLowerCase())}
              onChange={(e) => toggle(name, e.target.checked)}
            />
            <span>{label}</span>
            {staleRow && (
              <span className="embed-config-channel-stale-note">
                not followed
              </span>
            )}
          </label>
        )}
      />
    </div>
  );
}

function MarkFirstMessagesSetting({
  markFirstMessages,
  onMarkFirstMessagesChange,
  markFirstMessageChannels,
  onMarkFirstMessageChannelsChange,
  followingChannels,
}: Pick<
  ChatSettingsProps,
  | "markFirstMessages"
  | "onMarkFirstMessagesChange"
  | "markFirstMessageChannels"
  | "onMarkFirstMessageChannelsChange"
  | "followingChannels"
>) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={markFirstMessages}
          onChange={(e) => onMarkFirstMessagesChange(e.target.checked)}
        />
        <span>Mark first messages per stream</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, the first message each user sends in the current stream
        gets a distinct indigo "First message on stream" badge on Twitch and YouTube.
      </p>
      {markFirstMessages && (
        <MarkFirstChannelsPicker
          followingChannels={followingChannels}
          selected={markFirstMessageChannels}
          onSelectedChange={onMarkFirstMessageChannelsChange}
        />
      )}
    </div>
  );
}

function MaxDisplayedMessagesSetting({
  maxDisplayedMessages,
  onMaxDisplayedMessagesChange,
}: Pick<
  ChatSettingsProps,
  "maxDisplayedMessages" | "onMaxDisplayedMessagesChange"
>) {
  return (
    <div className="embed-config-section">
      <div className="embed-config-inline-row">
        <label
          className="embed-config-label"
          htmlFor="chat-max-displayed-messages"
        >
          Max messages in chat
        </label>
        <input
          id="chat-max-displayed-messages"
          type="number"
          min="1"
          step="1"
          value={maxDisplayedMessages}
          onChange={(e) => {
            const parsed = e.currentTarget.valueAsNumber;
            if (Number.isFinite(parsed) && parsed > 0) {
              onMaxDisplayedMessagesChange(parsed);
            }
          }}
          className="embed-config-select"
        />
      </div>
      <p className="embed-config-description">
        How many messages to keep loaded in chat. Older messages are dropped
        once this limit is reached. Higher values use more memory.
      </p>
    </div>
  );
}

function ThirdPartyEmotesSetting({
  renderThirdPartyEmotesOnYoutube,
  onRenderThirdPartyEmotesOnYoutubeChange,
  showEmoteAutocompleteOnYoutube,
  onShowEmoteAutocompleteOnYoutubeChange,
}: Pick<
  ChatSettingsProps,
  | "renderThirdPartyEmotesOnYoutube"
  | "onRenderThirdPartyEmotesOnYoutubeChange"
  | "showEmoteAutocompleteOnYoutube"
  | "onShowEmoteAutocompleteOnYoutubeChange"
>) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={renderThirdPartyEmotesOnYoutube}
          onChange={(e) =>
            onRenderThirdPartyEmotesOnYoutubeChange(e.target.checked)
          }
        />
        <span>Render 7TV / BTTV / FFZ emotes in YouTube chat</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, any word in a YouTube chat message that matches a 7TV,
        BTTV, or FFZ emote name is rendered as an image. Uses the same emote
        set as the currently selected Twitch channel, so the scope is global +
        channel-specific just like Twitch chat. Only Mixchat users will see
        the emotes. The message is still sent as plain text on YouTube and
        other viewers see the raw names.
      </p>
      {renderThirdPartyEmotesOnYoutube && (
        <>
          <label className="embed-config-checkbox-label embed-config-checkbox-label--suboption">
            <input
              type="checkbox"
              checked={showEmoteAutocompleteOnYoutube}
              onChange={(e) =>
                onShowEmoteAutocompleteOnYoutubeChange(e.target.checked)
              }
            />
            <span>Show emote autocomplete on YouTube</span>
          </label>
          <p className="embed-config-description embed-config-description--indented">
            When enabled, typing in the YouTube chat input suggests the same
            7TV, BTTV, FFZ, and Twitch emotes as Twitch chat. Works when
            sending only to YouTube and when sending to both platforms.
          </p>
        </>
      )}
    </div>
  );
}

function EmoteAutocompleteSetting({
  emoteAutocompleteMode,
  onEmoteAutocompleteModeChange,
}: Pick<
  ChatSettingsProps,
  "emoteAutocompleteMode" | "onEmoteAutocompleteModeChange"
>) {
  return (
    <div className="embed-config-section">
      <div className="embed-config-inline-row">
        <label
          className="embed-config-label"
          htmlFor="chat-emote-autocomplete"
        >
          Emote autocomplete
        </label>
        <select
          id="chat-emote-autocomplete"
          value={emoteAutocompleteMode}
          onChange={(e) =>
            onEmoteAutocompleteModeChange(
              e.target.value as EmoteAutocompleteMode,
            )
          }
          className="embed-config-select"
        >
          {EMOTE_AUTOCOMPLETE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <p className="embed-config-description">
        Controls when the emote autocomplete menu appears while typing. With
        "Default", suggestions show as soon as you start typing. With "Require
        the : prefix", you must type a colon (:) first to start seeing
        suggestions.
      </p>
    </div>
  );
}

function HideActionsSetting({
  compactActions,
  onCompactActionsChange,
  keepModActionsVisible,
  onKeepModActionsVisibleChange,
}: Pick<
  ChatSettingsProps,
  | "compactActions"
  | "onCompactActionsChange"
  | "keepModActionsVisible"
  | "onKeepModActionsVisibleChange"
>) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={compactActions}
          onChange={(e) => onCompactActionsChange(e.target.checked)}
        />
        <span>Hide inline action buttons</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, the small reply/copy/mod buttons are hidden from each
        message. You can still access all actions by right-clicking (long press
        on mobile) a message to open the context menu.
      </p>
      {compactActions && (
        <label className="embed-config-checkbox-label embed-config-checkbox-label--suboption">
          <input
            type="checkbox"
            checked={keepModActionsVisible}
            onChange={(e) =>
              onKeepModActionsVisibleChange(e.target.checked)
            }
          />
          <span>Keep mod actions visible</span>
        </label>
      )}
      {compactActions && (
        <p className="embed-config-description embed-config-description--indented">
          When enabled, moderator action buttons (delete, timeout, ban, warn)
          remain visible even when inline action buttons are hidden.
        </p>
      )}
    </div>
  );
}

function ModActionsFirstSetting({
  modActionsFirst,
  onModActionsFirstChange,
}: Pick<ChatSettingsProps, "modActionsFirst" | "onModActionsFirstChange">) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={modActionsFirst}
          onChange={(e) => onModActionsFirstChange(e.target.checked)}
        />
        <span>Show mod actions at the start of the message</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, the mod action buttons (delete, timeout, ban, warn)
        appear at the <strong>start</strong> of each message instead of the
        end, putting them before the timestamp, badges and author. Reply and
        copy buttons stay at the end. Only visible while moderator mode is on.
      </p>
    </div>
  );
}

function DoubleClickConfirmSetting({
  doubleClickConfirmModActions,
  onDoubleClickConfirmModActionsChange,
}: Pick<
  ChatSettingsProps,
  | "doubleClickConfirmModActions"
  | "onDoubleClickConfirmModActionsChange"
>) {
  return (
    <div className="embed-config-section">
      <label className="embed-config-checkbox-label">
        <input
          type="checkbox"
          checked={doubleClickConfirmModActions}
          onChange={(e) =>
            onDoubleClickConfirmModActionsChange(e.target.checked)
          }
        />
        <span>Double-click to confirm mod actions</span>
      </label>
      <p className="embed-config-description embed-config-description--indented">
        When enabled, you must double-click moderator action buttons (delete,
        timeout, ban, warn) to confirm the action. This helps prevent
        accidental moderation actions.
      </p>
    </div>
  );
}

export function getChatSettings(props: ChatSettingsProps): SettingsItemDef[] {
  return [
    {
      id: "unify-chats",
      group: "chat",
      label: "Unify chats",
      description:
        "Twitch and linked YouTube and TikTok chats appear together in a single chronological feed, with optional per-channel overrides",
      render: () => (
        <UnifyChatsSetting
          unifyChatEnabled={props.unifyChatEnabled}
          onUnifyChatEnabledChange={props.onUnifyChatEnabledChange}
          chatLayoutChannelOverrides={props.chatLayoutChannelOverrides}
          onChatLayoutChannelOverrideChange={
            props.onChatLayoutChannelOverrideChange
          }
          useYoutubeEmbed={props.useYoutubeEmbed}
          followingChannels={props.followingChannels}
        />
      ),
    },
    {
      id: "youtube-embed",
      group: "chat",
      label: "Use official YouTube chat embed",
      description:
        "Replaces the custom YouTube chat with the official iframe embed",
      render: () => (
        <YoutubeEmbedSetting
          useYoutubeEmbed={props.useYoutubeEmbed}
          onUseYoutubeEmbedChange={props.onUseYoutubeEmbedChange}
        />
      ),
    },
    {
      id: "show-deleted",
      group: "chat",
      label: "Show deleted messages",
      description:
        "Deleted messages are hidden behind a click-to-reveal link",
      render: () => (
        <ShowDeletedSetting
          showDeletedMessages={props.showDeletedMessages}
          onShowDeletedMessagesChange={props.onShowDeletedMessagesChange}
        />
      ),
    },
    {
      id: "mark-first-messages",
      group: "chat",
      label: "Mark first messages per stream",
      description:
        "Highlight each user's first message in the current stream on Twitch and YouTube",
      render: () => (
        <MarkFirstMessagesSetting
          markFirstMessages={props.markFirstMessages}
          onMarkFirstMessagesChange={props.onMarkFirstMessagesChange}
          markFirstMessageChannels={props.markFirstMessageChannels}
          onMarkFirstMessageChannelsChange={
            props.onMarkFirstMessageChannelsChange
          }
          followingChannels={props.followingChannels}
        />
      ),
    },
    {
      id: "render-third-party-emotes-on-youtube",
      group: "chat",
      label: "Render 7TV / BTTV / FFZ emotes in YouTube chat",
      description:
        "Resolve third-party emote names inside YouTube live chat messages as images, with optional emote autocomplete",
      render: () => (
        <ThirdPartyEmotesSetting
          renderThirdPartyEmotesOnYoutube={
            props.renderThirdPartyEmotesOnYoutube
          }
          onRenderThirdPartyEmotesOnYoutubeChange={
            props.onRenderThirdPartyEmotesOnYoutubeChange
          }
          showEmoteAutocompleteOnYoutube={
            props.showEmoteAutocompleteOnYoutube
          }
          onShowEmoteAutocompleteOnYoutubeChange={
            props.onShowEmoteAutocompleteOnYoutubeChange
          }
        />
      ),
    },
    {
      id: "emote-autocomplete",
      group: "chat",
      label: "Emote autocomplete",
      description:
        "Control when the emote autocomplete menu appears while typing",
      render: () => (
        <EmoteAutocompleteSetting
          emoteAutocompleteMode={props.emoteAutocompleteMode}
          onEmoteAutocompleteModeChange={
            props.onEmoteAutocompleteModeChange
          }
        />
      ),
    },
    {
      id: "hide-inline-actions",
      group: "chat",
      label: "Hide inline action buttons",
      description:
        "The small reply/copy/mod buttons are hidden from each message",
      render: () => (
        <HideActionsSetting
          compactActions={props.compactActions}
          onCompactActionsChange={props.onCompactActionsChange}
          keepModActionsVisible={props.keepModActionsVisible}
          onKeepModActionsVisibleChange={props.onKeepModActionsVisibleChange}
        />
      ),
    },
    {
      id: "mod-actions-first",
      group: "chat",
      label: "Show mod actions at the start of the message",
      description:
        "Move the moderator action buttons (delete, timeout, ban, warn) to the start of the message, before the timestamp and badges",
      render: () => (
        <ModActionsFirstSetting
          modActionsFirst={props.modActionsFirst}
          onModActionsFirstChange={props.onModActionsFirstChange}
        />
      ),
    },
    {
      id: "double-click-confirm-mod-actions",
      group: "chat",
      label: "Double-click to confirm mod actions",
      description:
        "Require a double-click to confirm moderator actions (delete, timeout, ban, warn)",
      render: () => (
        <DoubleClickConfirmSetting
          doubleClickConfirmModActions={props.doubleClickConfirmModActions}
          onDoubleClickConfirmModActionsChange={
            props.onDoubleClickConfirmModActionsChange
          }
        />
      ),
    },
    {
      id: "max-displayed-messages",
      group: "chat",
      label: "Max messages in chat",
      description: "How many messages to keep loaded in chat",
      render: () => (
        <MaxDisplayedMessagesSetting
          maxDisplayedMessages={props.maxDisplayedMessages}
          onMaxDisplayedMessagesChange={props.onMaxDisplayedMessagesChange}
        />
      ),
    },
  ];
}
