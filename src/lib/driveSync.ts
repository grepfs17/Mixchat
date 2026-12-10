import { loadEventSounds, saveEventSounds } from "./eventSoundStorage";
import { importNotes, loadAllNotes } from "./notes/idb";
import { loadSettingsFromDrive, saveSettingsToDrive } from "./googleDrive";
import { SETTINGS_KEYS, resolveBackupKey } from "./settingsBackup";

const DRIVE_PERMISSION_HINT =
  'Drive access required. Click "Re-auth with Drive" below.';

function isDrivePermissionError(err: unknown): boolean {
  const message =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? "")
      : "";
  return (
    message.includes("Drive permission") ||
    message.includes("insufficient") ||
    message.includes("sign in again")
  );
}

function driveErrorMessage(err: unknown, fallback: string): string {
  if (isDrivePermissionError(err)) return DRIVE_PERMISSION_HINT;
  return err instanceof Error ? err.message : fallback;
}

export type BackupResult =
  | { ok: true; webViewLink?: string; unchanged?: boolean }
  | { ok: false; message: string };

export type RestoreResult =
  { ok: true; count: number } | { ok: false; message: string };

export interface BackupOptions {
  /** Auto-save passes this to avoid re-uploading an unchanged payload. */
  skipIfUnchanged?: boolean;
}

/** Serializes Drive uploads so a manual save can't race the auto-save timer
 * into creating two settings files on the first-ever save. */
let uploadQueue: Promise<unknown> = Promise.resolve();

function queueUpload<T>(task: () => Promise<T>): Promise<T> {
  const result = uploadQueue.then(task, task);
  uploadQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

let lastUploadedPayload: string | null = null;
let lastUploadedWebViewLink: string | undefined;

export async function backupSettingsToDrive(
  options: BackupOptions = {},
): Promise<BackupResult> {
  try {
    const eventSoundsData = await loadEventSounds();
    const settings: Record<string, string> = {};

    for (const k of SETTINGS_KEYS) {
      const v = localStorage.getItem(k);
      if (v !== null) settings[k] = v;
    }

    if (eventSoundsData && Object.keys(eventSoundsData).length > 0) {
      settings["mixchat_event_sounds"] = JSON.stringify(eventSoundsData);
    }

    const streamNotes = await loadAllNotes();
    if (streamNotes.length > 0) {
      settings["mixchat_stream_notes"] = JSON.stringify(streamNotes);
    }

    const payload = JSON.stringify(settings);
    if (options.skipIfUnchanged && payload === lastUploadedPayload) {
      return {
        ok: true,
        webViewLink: lastUploadedWebViewLink,
        unchanged: true,
      };
    }

    const backup = {
      _version: 1,
      _app: "mixchat",
      _exportedAt: new Date().toISOString(),
      settings,
    };

    const result = await queueUpload(() =>
      saveSettingsToDrive(JSON.stringify(backup, null, 2)),
    );
    lastUploadedPayload = payload;
    lastUploadedWebViewLink = result.webViewLink;
    return { ok: true, webViewLink: result.webViewLink };
  } catch (err) {
    return {
      ok: false,
      message: driveErrorMessage(err, "Failed to save to Drive"),
    };
  }
}

export async function restoreSettingsFromDrive(): Promise<RestoreResult> {
  try {
    const result = await loadSettingsFromDrive();
    let count = 0;
    // Collect async saveEventSounds calls for parallel execution
    const soundPromises: Promise<void>[] = [];
    const notePromises: Promise<void>[] = [];
    for (const [rawKey, value] of Object.entries(result.settings)) {
      const key = resolveBackupKey(rawKey);
      if (
        key === "mixchat_event_sounds:v1" ||
        rawKey === "mixchat_event_sounds"
      ) {
        try {
          const sounds = JSON.parse(value);
          soundPromises.push(
            saveEventSounds(sounds).then(() => { count++; }),
          );
        } catch {
          /* ignore */
        }
      } else if (key === "mixchat_stream_notes") {
        try {
          const notes = JSON.parse(value);
          notePromises.push(
            importNotes(notes).then((imported) => {
              if (imported > 0) count++;
            }),
          );
        } catch {
          /* ignore */
        }
      } else {
        localStorage.setItem(key, value);
        count++;
      }
    }
    await Promise.all([...soundPromises, ...notePromises]);
    return { ok: true, count };
  } catch (err) {
    return {
      ok: false,
      message: driveErrorMessage(err, "Failed to load from Drive"),
    };
  }
}
