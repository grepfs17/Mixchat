/**
 * Settings backup/restore utility: exports user settings as a JSON file and
 * imports them back. No server-side storage. The user owns their data.
 */

import { loadEventSounds, saveEventSounds } from "./eventSoundStorage";
import { importNotes, loadAllNotes } from "./notes/idb";

const BACKUP_VERSION = 1;

/** Keys that represent user preferences (not auth tokens, not caches). */
export const SETTINGS_KEYS = [
  "mixchat_video_ratio",
  "mixchat_favorite_channels:v1",
  "mixchat_embed_default_open",
  "mixchat_unify_chat",
  "mixchat_unify_chat_channels",
  "mixchat_split_chat",
  "mixchat_use_youtube_embed",
  "mixchat_font_size",
  "mixchat_chat_font",
  "mixchat_chat_theme",
  "mixchat_mention_sound",
  "mixchat_mention_volume",
  "mixchat_mention_sound_type",
  "mixchat_show_deleted_messages",
  "mixchat_mark_first_messages_per_stream",
  "mixchat_mark_first_messages_channels",
  "mixchat_compact_actions",
  "mixchat_keep_mod_actions_visible",
  "mixchat_mod_actions_first",
  "mixchat_double_click_confirm_mod_actions",
  "mixchat_hide_viewer_count",
  "mixchat_hide_chat_timestamps",
  "mixchat_event_sound_volume",
  "mixchat_chat_split_ratio",
  "mixchat_watched_streamers:v1",
  "mixchat_youtube_links:v1",
  "mixchat_tiktok_links:v1",
  "mixchat_kick_links:v1",
  "mixchat_streamer_tools_enabled",
  "mixchat_ignored_users",
  "mixchat_mod_mode_targets",
  "mixchat_default_player_type",
  "mixchat_default_resolution",
  "mixchat_render_thirdparty_on_youtube",
  "mixchat_auto_fold_sidebar",
  "mixchat_emote_autocomplete",
  "mixchat_emote_autocomplete_on_youtube",
  "disabled_emotes_v1",
  "disabled_emote_channels:v1",
  "emote_aliases:v1",
  "mixchat_giveaway_history:v1",
  "mixchat_song_queue_past_playlists:v1",
  "mixchat_notified_streamers:v1",
  "mixchat_system_notifications",
] as const;

interface SettingsBackup {
  _version: number;
  _app: string;
  _exportedAt: string;
  settings: Record<string, string>;
}

function readSettings(): Record<string, string> {
  const data: Record<string, string> = {};
  for (const key of SETTINGS_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) {
      data[key] = value;
    }
  }
  return data;
}

/**
 * Maps old (pre-v1) key names to their current versioned equivalents.
 * Used during import so that backups created before the key migration
 * still restore correctly.
 */
const BACKUP_KEY_COMPAT_MAP: Record<string, string> = {
  mixchat_favorite_channels: "mixchat_favorite_channels:v1",
  mixchat_watched_streamers: "mixchat_watched_streamers:v1",
  mixchat_youtube_links: "mixchat_youtube_links:v1",
  mixchat_giveaway_history: "mixchat_giveaway_history:v1",
  mixchat_song_queue_past_playlists: "mixchat_song_queue_past_playlists:v1",
  mixchat_event_sounds: "mixchat_event_sounds:v1",
  mixchat_notified_streamers: "mixchat_notified_streamers:v1",
  mixchat_default_hls_quality: "mixchat_default_resolution",
};

/**
 * Resolve a backup key to its current canonical name, falling back to the key
 * itself when no mapping exists.
 */
export function resolveBackupKey(key: string): string {
  return BACKUP_KEY_COMPAT_MAP[key] ?? key;
}

function writeSettings(settings: Record<string, string>): number {
  let count = 0;
  for (const [rawKey, value] of Object.entries(settings)) {
    const key = resolveBackupKey(rawKey);
    if (SETTINGS_KEYS.includes(key as (typeof SETTINGS_KEYS)[number])) {
      localStorage.setItem(key, value);
      count++;
    }
  }
  return count;
}

/**
 * Exports all user settings to a downloadable JSON file. Event sounds and
 * stream notes are read from IndexedDB and included in the backup.
 */
export async function exportSettings(): Promise<void> {
  const settings = readSettings();
  const eventSounds = await loadEventSounds();
  if (eventSounds && Object.keys(eventSounds).length > 0) {
    settings["mixchat_event_sounds"] = JSON.stringify(eventSounds);
  }
  const streamNotes = await loadAllNotes();
  if (streamNotes.length > 0) {
    settings["mixchat_stream_notes"] = JSON.stringify(streamNotes);
  }

  const backup: SettingsBackup = {
    _version: BACKUP_VERSION,
    _app: "mixchat",
    _exportedAt: new Date().toISOString(),
    settings,
  };

  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `mixchat-settings-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Imports settings from a JSON file and resolves with the number restored.
 * Event sounds are written to IndexedDB.
 */
export function importSettings(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result as string) as SettingsBackup;

        if (parsed._app !== "mixchat") {
          reject(new Error("This file is not a Mixchat settings backup."));
          return;
        }

        if (!parsed.settings || typeof parsed.settings !== "object") {
          reject(new Error("Invalid backup file format."));
          return;
        }

        let count = writeSettings(parsed.settings);

        // Event sounds are stored in IndexedDB, not plain localStorage.
        // Check both old and :v1 key names for backward compatibility.
        const eventSoundsRaw =
          parsed.settings["mixchat_event_sounds"] ??
          parsed.settings["mixchat_event_sounds:v1"];
        if (eventSoundsRaw) {
          try {
            const sounds = JSON.parse(eventSoundsRaw);
            await saveEventSounds(sounds);
            count++;
          } catch {
            // ignore malformed event sounds
          }
        }

        // Stream notes are stored in IndexedDB, not plain localStorage.
        const streamNotesRaw = parsed.settings["mixchat_stream_notes"];
        if (streamNotesRaw) {
          try {
            const notes = JSON.parse(streamNotesRaw);
            const imported = await importNotes(notes);
            if (imported > 0) count++;
          } catch {
            // ignore malformed stream notes
          }
        }

        resolve(count);
      } catch (e) {
        reject(new Error("Failed to parse settings file."));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file);
  });
}
