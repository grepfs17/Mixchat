import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChatFont,
  ChatTheme,
  EmoteAutocompleteMode,
} from "../../lib/types";
import {
  MAX_DISPLAYED_MESSAGES,
  MAX_DISPLAYED_MESSAGES_STORAGE_KEY,
} from "../../lib/types";
import { applyTheme } from "../../lib/themes";
import { loadEventSounds, saveEventSounds } from "../../lib/eventSoundStorage";
import type { MentionSoundType } from "../chat/useTwitchChat";
import type { ModModeTarget } from "../../contexts/ModerationContext";
import {
  normalizeChatLayoutChannelOverrides,
  type ChatLayoutChannelOverride,
  type ChatLayoutChannelOverrides,
} from "../../lib/chatLayout";

function useLocalStorageState<T>(
  key: string,
  defaultValue: T,
  parse?: (value: unknown) => T | null,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (typeof localStorage === "undefined") return defaultValue;
    const saved = localStorage.getItem(key);
    if (saved === null) return defaultValue;
    try {
      const parsed = JSON.parse(saved) as unknown;
      if (parse) return parse(parsed) ?? defaultValue;
      return parsed as T;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

// 1080p is intentionally the highest option for now: Twitch serves 1440p
// through HEVC/AV1 renditions that are unreliable in the browser players.
const DEFAULT_EMBED_RESOLUTIONS = [
  "1080p",
  "720p",
  "480p",
  "360p",
  "160p",
  "audio_only",
] as const;

export type DefaultEmbedResolution = (typeof DEFAULT_EMBED_RESOLUTIONS)[number];

function isDefaultEmbedResolution(
  value: unknown,
): value is DefaultEmbedResolution {
  return (
    typeof value === "string" &&
    (DEFAULT_EMBED_RESOLUTIONS as readonly string[]).includes(value)
  );
}

/** Read the retired HLS-only quality key so a manual choice survives the rename. */
function readLegacyDefaultResolution(): DefaultEmbedResolution {
  if (typeof localStorage === "undefined") return "1080p";
  try {
    const saved = localStorage.getItem("mixchat_default_hls_quality");
    if (saved === null) return "1080p";
    const parsed = JSON.parse(saved) as unknown;
    return isDefaultEmbedResolution(parsed) ? parsed : "1080p";
  } catch {
    return "1080p";
  }
}

export type UseChatSettingsResult = {
  embedDefaultOpen: boolean;
  setEmbedDefaultOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showStreamEmbed: boolean;
  setShowStreamEmbed: React.Dispatch<React.SetStateAction<boolean>>;
  unifyChatEnabled: boolean;
  setUnifyChatEnabled: (value: boolean) => void;
  chatLayoutChannelOverrides: ChatLayoutChannelOverrides;
  setChatLayoutChannelOverride: (
    channelName: string,
    layout: ChatLayoutChannelOverride | null,
  ) => void;
  useYoutubeEmbed: boolean;
  setUseYoutubeEmbed: (value: boolean) => void;
  fontSize: number;
  setFontSize: React.Dispatch<React.SetStateAction<number>>;
  chatFont: ChatFont;
  setChatFont: React.Dispatch<React.SetStateAction<ChatFont>>;
  mentionSoundEnabled: boolean;
  setMentionSoundEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  mentionVolume: number;
  setMentionVolume: React.Dispatch<React.SetStateAction<number>>;
  mentionSoundType: MentionSoundType;
  setMentionSoundType: React.Dispatch<React.SetStateAction<MentionSoundType>>;
  showDeletedMessages: boolean;
  setShowDeletedMessages: React.Dispatch<React.SetStateAction<boolean>>;
  markFirstMessages: boolean;
  setMarkFirstMessages: React.Dispatch<React.SetStateAction<boolean>>;
  markFirstMessageChannels: string[];
  setMarkFirstMessageChannels: React.Dispatch<React.SetStateAction<string[]>>;
  maxDisplayedMessages: number;
  setMaxDisplayedMessages: React.Dispatch<React.SetStateAction<number>>;
  compactActions: boolean;
  setCompactActions: React.Dispatch<React.SetStateAction<boolean>>;
  keepModActionsVisible: boolean;
  setKeepModActionsVisible: React.Dispatch<React.SetStateAction<boolean>>;
  modActionsFirst: boolean;
  setModActionsFirst: React.Dispatch<React.SetStateAction<boolean>>;
  doubleClickConfirmModActions: boolean;
  setDoubleClickConfirmModActions: React.Dispatch<
    React.SetStateAction<boolean>
  >;
  splitChatEnabled: boolean;
  setSplitChatEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  chatTheme: ChatTheme;
  setChatTheme: React.Dispatch<React.SetStateAction<ChatTheme>>;
  hideViewerCount: boolean;
  setHideViewerCount: React.Dispatch<React.SetStateAction<boolean>>;
  hideChatTimestamps: boolean;
  setHideChatTimestamps: React.Dispatch<React.SetStateAction<boolean>>;
  eventSounds: Record<string, string>;
  eventSoundVolume: number;
  setEventSoundVolume: React.Dispatch<React.SetStateAction<number>>;
  ignoredUsers: string[];
  setIgnoredUsers: React.Dispatch<React.SetStateAction<string[]>>;
  handleEventSoundChange: (eventType: string, soundData: string | null) => void;
  modModeTargets: Record<string, ModModeTarget>;
  setModModeTargetForChannel: (
    channelId: string,
    target: ModModeTarget,
  ) => void;
  streamerToolsEnabled: boolean;
  setStreamerToolsEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  defaultPlayerType: "embed" | "m3u8";
  setDefaultPlayerType: React.Dispatch<React.SetStateAction<"embed" | "m3u8">>;
  defaultResolution: DefaultEmbedResolution;
  setDefaultResolution: React.Dispatch<
    React.SetStateAction<DefaultEmbedResolution>
  >;
  renderThirdPartyEmotesOnYoutube: boolean;
  setRenderThirdPartyEmotesOnYoutube: React.Dispatch<
    React.SetStateAction<boolean>
  >;
  showEmoteAutocompleteOnYoutube: boolean;
  setShowEmoteAutocompleteOnYoutube: React.Dispatch<
    React.SetStateAction<boolean>
  >;
  autoFoldSidebar: boolean;
  setAutoFoldSidebar: React.Dispatch<React.SetStateAction<boolean>>;
  emoteAutocompleteMode: EmoteAutocompleteMode;
  setEmoteAutocompleteMode: React.Dispatch<
    React.SetStateAction<EmoteAutocompleteMode>
  >;
  autoBackupDrive: boolean;
  setAutoBackupDrive: React.Dispatch<React.SetStateAction<boolean>>;
};

export function useChatSettings(): UseChatSettingsResult {
  // Embed default open is the persisted preference. The runtime embed-visible
  // toggle is initialised from it on first render and then lives independently.
  const [embedDefaultOpen, setEmbedDefaultOpen] = useLocalStorageState<boolean>(
    "mixchat_embed_default_open",
    false,
  );
  const [showStreamEmbed, setShowStreamEmbed] = useState(embedDefaultOpen);

  const [unifyChatEnabled, setUnifyChatEnabledRaw] =
    useLocalStorageState<boolean>("mixchat_unify_chat", true);
  const [chatLayoutChannelOverrides, setChatLayoutChannelOverrides] =
    useLocalStorageState<ChatLayoutChannelOverrides>(
      "mixchat_unify_chat_channels",
      {},
      normalizeChatLayoutChannelOverrides,
    );
  const [useYoutubeEmbed, setUseYoutubeEmbedRaw] =
    useLocalStorageState<boolean>("mixchat_use_youtube_embed", true);
  // unifyChat and youtubeEmbed are mutually exclusive. Turning one on forces
  // the other off so the user can't end up with conflicting embed modes.
  const setUnifyChatEnabled = useCallback((value: boolean) => {
    setUnifyChatEnabledRaw(value);
    if (value) setUseYoutubeEmbedRaw(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setUseYoutubeEmbed = useCallback((value: boolean) => {
    setUseYoutubeEmbedRaw(value);
    if (value) setUnifyChatEnabledRaw(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setChatLayoutChannelOverride = useCallback(
    (channelName: string, layout: ChatLayoutChannelOverride | null) => {
      const key = channelName.trim().toLowerCase();
      if (!key) return;
      setChatLayoutChannelOverrides((prev) => {
        if (layout === null) {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        if (prev[key] === layout) return prev;
        return { ...prev, [key]: layout };
      });
    },
    [setChatLayoutChannelOverrides],
  );

  const [fontSize, setFontSize] = useLocalStorageState<number>(
    "mixchat_font_size",
    14,
  );
  const [chatFont, setChatFont] = useLocalStorageState<ChatFont>(
    "mixchat_chat_font",
    "inter",
  );
  const [mentionSoundEnabled, setMentionSoundEnabled] =
    useLocalStorageState<boolean>("mixchat_mention_sound", false);
  const [mentionVolume, setMentionVolume] = useLocalStorageState<number>(
    "mixchat_mention_volume",
    0.2,
  );
  const [mentionSoundType, setMentionSoundType] =
    useLocalStorageState<MentionSoundType>(
      "mixchat_mention_sound_type",
      "ding",
    );
  const [showDeletedMessages, setShowDeletedMessages] =
    useLocalStorageState<boolean>("mixchat_show_deleted_messages", true);
  const [markFirstMessages, setMarkFirstMessages] =
    useLocalStorageState<boolean>(
      "mixchat_mark_first_messages_per_stream",
      false,
    );
  const [markFirstMessageChannels, setMarkFirstMessageChannels] =
    useLocalStorageState<string[]>(
      "mixchat_mark_first_messages_channels",
      [],
      (value) => (isStringArray(value) ? value : null),
    );
  const [maxDisplayedMessages, setMaxDisplayedMessages] =
    useLocalStorageState<number>(
      MAX_DISPLAYED_MESSAGES_STORAGE_KEY,
      MAX_DISPLAYED_MESSAGES,
    );
  const [compactActions, setCompactActions] = useLocalStorageState<boolean>(
    "mixchat_compact_actions",
    false,
  );
  const [keepModActionsVisible, setKeepModActionsVisible] =
    useLocalStorageState<boolean>("mixchat_keep_mod_actions_visible", false);
  const [modActionsFirst, setModActionsFirst] = useLocalStorageState<boolean>(
    "mixchat_mod_actions_first",
    false,
  );
  const [doubleClickConfirmModActions, setDoubleClickConfirmModActions] =
    useLocalStorageState<boolean>(
      "mixchat_double_click_confirm_mod_actions",
      false,
    );
  const [splitChatEnabled, setSplitChatEnabled] = useLocalStorageState<boolean>(
    "mixchat_split_chat",
    false,
  );
  const [chatTheme, setChatTheme] = useLocalStorageState<ChatTheme>(
    "mixchat_chat_theme",
    "default",
  );
  const [hideViewerCount, setHideViewerCount] = useLocalStorageState<boolean>(
    "mixchat_hide_viewer_count",
    false,
  );
  const [hideChatTimestamps, setHideChatTimestamps] =
    useLocalStorageState<boolean>("mixchat_hide_chat_timestamps", false);

  // Event sounds are stored in IndexedDB (with a one-time localStorage
  // migration performed inside loadEventSounds). The loadedRef guards
  // against persisting the empty initial value back before the first load
  // completes, which would wipe the user's sounds on hard reloads.
  const [eventSounds, setEventSounds] = useState<Record<string, string>>({});
  const loadedEventSoundsRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadEventSounds()
      .then((sounds) => {
        if (!cancelled) {
          setEventSounds(sounds || {});
          loadedEventSoundsRef.current = true;
        }
      })
      .catch(() => {
        loadedEventSoundsRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loadedEventSoundsRef.current) return;
    saveEventSounds(eventSounds).catch(() => {});
  }, [eventSounds]);

  const [eventSoundVolume, setEventSoundVolume] = useLocalStorageState<number>(
    "mixchat_event_sound_volume",
    1,
  );
  const [ignoredUsers, setIgnoredUsers] = useLocalStorageState<string[]>(
    "mixchat_ignored_users",
    [],
  );
  const [modModeTargets, setModModeTargets] = useLocalStorageState<
    Record<string, ModModeTarget>
  >("mixchat_mod_mode_targets", {});
  const [streamerToolsEnabled, setStreamerToolsEnabled] =
    useLocalStorageState<boolean>("mixchat_streamer_tools_enabled", true);
  const [defaultPlayerType, setDefaultPlayerType] = useLocalStorageState<
    "embed" | "m3u8"
  >("mixchat_default_player_type", "embed");
  // Read the retired key once instead of on every render.
  const [initialDefaultResolution] = useState(readLegacyDefaultResolution);
  const [defaultResolution, setDefaultResolution] =
    useLocalStorageState<DefaultEmbedResolution>(
      "mixchat_default_resolution",
      initialDefaultResolution,
      (value) => (isDefaultEmbedResolution(value) ? value : null),
    );

  useEffect(() => {
    if (localStorage.getItem("mixchat_default_resolution") !== null) {
      localStorage.removeItem("mixchat_default_hls_quality");
    }
  }, []);
  const [renderThirdPartyEmotesOnYoutube, setRenderThirdPartyEmotesOnYoutube] =
    useLocalStorageState<boolean>(
      "mixchat_render_thirdparty_on_youtube",
      false,
    );
  const [showEmoteAutocompleteOnYoutube, setShowEmoteAutocompleteOnYoutube] =
    useLocalStorageState<boolean>(
      "mixchat_emote_autocomplete_on_youtube",
      false,
    );
  const [autoFoldSidebar, setAutoFoldSidebar] = useLocalStorageState<boolean>(
    "mixchat_auto_fold_sidebar",
    false,
  );
  const [emoteAutocompleteMode, setEmoteAutocompleteMode] =
    useLocalStorageState<EmoteAutocompleteMode>(
      "mixchat_emote_autocomplete",
      "default",
    );
  const [autoBackupDrive, setAutoBackupDrive] = useLocalStorageState<boolean>(
    "mixchat_auto_backup_drive",
    false,
  );

  useEffect(() => {
    applyTheme(chatTheme);
  }, [chatTheme]);

  // The YouTube autocomplete suboption only makes sense while third-party
  // emote rendering on YouTube is enabled. Reset it when the parent turns off
  // so re-enabling the parent does not silently reactivate autocomplete.
  useEffect(() => {
    if (renderThirdPartyEmotesOnYoutube) return;
    setShowEmoteAutocompleteOnYoutube(false);
  }, [renderThirdPartyEmotesOnYoutube, setShowEmoteAutocompleteOnYoutube]);

  const handleEventSoundChange = useCallback(
    (eventType: string, soundData: string | null) => {
      setEventSounds((prev) => {
        const updated = { ...prev };
        if (soundData === null) {
          delete updated[eventType];
        } else {
          updated[eventType] = soundData;
        }
        return updated;
      });
    },
    [],
  );

  const setModModeTargetForChannel = useCallback(
    (channelId: string, target: ModModeTarget) => {
      setModModeTargets((prev) => ({ ...prev, [channelId]: target }));
    },
    [setModModeTargets],
  );

  // Stable context value so unrelated AppContainer re-renders (viewer polls,
  // sidebar toggles) don't re-render every settings consumer.
  return useMemo(
    () => ({
      embedDefaultOpen,
      setEmbedDefaultOpen,
      showStreamEmbed,
      setShowStreamEmbed,
      unifyChatEnabled,
      setUnifyChatEnabled,
      chatLayoutChannelOverrides,
      setChatLayoutChannelOverride,
      useYoutubeEmbed,
      setUseYoutubeEmbed,
      fontSize,
      setFontSize,
      chatFont,
      setChatFont,
      mentionSoundEnabled,
      setMentionSoundEnabled,
      mentionVolume,
      setMentionVolume,
      mentionSoundType,
      setMentionSoundType,
      showDeletedMessages,
      setShowDeletedMessages,
      markFirstMessages,
      setMarkFirstMessages,
      markFirstMessageChannels,
      setMarkFirstMessageChannels,
      maxDisplayedMessages,
      setMaxDisplayedMessages,
      compactActions,
      setCompactActions,
      keepModActionsVisible,
      setKeepModActionsVisible,
      modActionsFirst,
      setModActionsFirst,
      doubleClickConfirmModActions,
      setDoubleClickConfirmModActions,
      splitChatEnabled,
      setSplitChatEnabled,
      chatTheme,
      setChatTheme,
      hideViewerCount,
      setHideViewerCount,
      hideChatTimestamps,
      setHideChatTimestamps,
      eventSounds,
      eventSoundVolume,
      setEventSoundVolume,
      ignoredUsers,
      setIgnoredUsers,
      handleEventSoundChange,
      modModeTargets,
      setModModeTargetForChannel,
      streamerToolsEnabled,
      setStreamerToolsEnabled,
      defaultPlayerType,
      setDefaultPlayerType,
      defaultResolution,
      setDefaultResolution,
      renderThirdPartyEmotesOnYoutube,
      setRenderThirdPartyEmotesOnYoutube,
      showEmoteAutocompleteOnYoutube,
      setShowEmoteAutocompleteOnYoutube,
      autoFoldSidebar,
      setAutoFoldSidebar,
      emoteAutocompleteMode,
      setEmoteAutocompleteMode,
      autoBackupDrive,
      setAutoBackupDrive,
    }),
    [
      embedDefaultOpen,
      setEmbedDefaultOpen,
      showStreamEmbed,
      setShowStreamEmbed,
      unifyChatEnabled,
      setUnifyChatEnabled,
      chatLayoutChannelOverrides,
      setChatLayoutChannelOverride,
      useYoutubeEmbed,
      setUseYoutubeEmbed,
      fontSize,
      setFontSize,
      chatFont,
      setChatFont,
      mentionSoundEnabled,
      setMentionSoundEnabled,
      mentionVolume,
      setMentionVolume,
      mentionSoundType,
      setMentionSoundType,
      showDeletedMessages,
      setShowDeletedMessages,
      markFirstMessages,
      setMarkFirstMessages,
      markFirstMessageChannels,
      setMarkFirstMessageChannels,
      maxDisplayedMessages,
      setMaxDisplayedMessages,
      compactActions,
      setCompactActions,
      keepModActionsVisible,
      setKeepModActionsVisible,
      modActionsFirst,
      setModActionsFirst,
      doubleClickConfirmModActions,
      setDoubleClickConfirmModActions,
      splitChatEnabled,
      setSplitChatEnabled,
      chatTheme,
      setChatTheme,
      hideViewerCount,
      setHideViewerCount,
      hideChatTimestamps,
      setHideChatTimestamps,
      eventSounds,
      eventSoundVolume,
      setEventSoundVolume,
      ignoredUsers,
      setIgnoredUsers,
      handleEventSoundChange,
      modModeTargets,
      setModModeTargetForChannel,
      streamerToolsEnabled,
      setStreamerToolsEnabled,
      defaultPlayerType,
      setDefaultPlayerType,
      defaultResolution,
      setDefaultResolution,
      renderThirdPartyEmotesOnYoutube,
      setRenderThirdPartyEmotesOnYoutube,
      showEmoteAutocompleteOnYoutube,
      setShowEmoteAutocompleteOnYoutube,
      autoFoldSidebar,
      setAutoFoldSidebar,
      emoteAutocompleteMode,
      setEmoteAutocompleteMode,
      autoBackupDrive,
      setAutoBackupDrive,
    ],
  );
}
