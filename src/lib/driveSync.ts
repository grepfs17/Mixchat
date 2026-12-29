import { loadEventSounds, saveEventSounds } from "./eventSoundStorage";
import { importNotes, loadAllNotesStrict } from "./notes/idb";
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
  | {
      ok: true;
      webViewLink?: string;
      unchanged?: boolean;
      /** Set when the queued snapshot was dropped before upload. */
      skipped?: boolean;
    }
  | { ok: false; message: string };

export type RestoreResult =
  { ok: true; count: number } | { ok: false; message: string };

export interface BackupOptions {
  /** Auto-save passes this to avoid re-uploading an unchanged payload. */
  skipIfUnchanged?: boolean;
}

/** Serializes Drive writes and restores so they cannot interleave. */
let driveOperationQueue: Promise<unknown> = Promise.resolve();

function queueDriveOperation<T>(task: () => Promise<T>): Promise<T> {
  const result = driveOperationQueue.then(task, task);
  driveOperationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

let autoBackupGeneration = 0;

/**
 * Withdraw automatic snapshots queued before this point. Called when the
 * scheduler stops or a restore takes over the Drive file.
 */
export function cancelPendingAutoBackups(): void {
  autoBackupGeneration += 1;
}

function getDriveAccountKey(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    const raw = localStorage.getItem("mixchat_sessions:v1");
    if (!raw) return "";
    const parsed = JSON.parse(raw) as {
      youtube?: { userId?: string };
    };
    return parsed.youtube?.userId ?? "";
  } catch {
    return "";
  }
}

function hasAutoBackupConsent(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem("mixchat_auto_backup_drive") === "true";
}

/** Consent, account, and restore generation can change while reads await. */
function isAutoDispatchValid(
  generation: number,
  boundAccount: string,
): boolean {
  return (
    generation === autoBackupGeneration &&
    hasAutoBackupConsent() &&
    getDriveAccountKey() === boundAccount
  );
}

let lastUploadedPayload: string | null = null;
let lastUploadedWebViewLink: string | undefined;
let lastUploadedAccountKey: string | null = null;

function syncUploadCacheAccount(accountKey: string) {
  if (accountKey === lastUploadedAccountKey) return;
  lastUploadedPayload = null;
  lastUploadedWebViewLink = undefined;
  lastUploadedAccountKey = accountKey;
}

export async function backupSettingsToDrive(
  options: BackupOptions = {},
): Promise<BackupResult> {
  const isAuto = options.skipIfUnchanged === true;
  const generation = autoBackupGeneration;
  const boundAccount = getDriveAccountKey();

  return queueDriveOperation(async () => {
    // A queued auto snapshot may predate an opt-out, a restore, or an account
    // switch. Drop it before it can write under the new state.
    if (isAuto && !isAutoDispatchValid(generation, boundAccount)) {
      return { ok: true, skipped: true };
    }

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

      let streamNotes: Awaited<ReturnType<typeof loadAllNotesStrict>>;
      try {
        streamNotes = await loadAllNotesStrict();
      } catch (err) {
        console.warn("[drive-sync] failed to read notes for backup", err);
        return {
          ok: false,
          message:
            "Failed to read local notes. The Drive backup was not updated.",
        };
      }
      if (streamNotes.length > 0) {
        settings["mixchat_stream_notes"] = JSON.stringify(streamNotes);
      }

      // A restore or opt-out can start while the local reads above await.
      if (isAuto && !isAutoDispatchValid(generation, boundAccount)) {
        return { ok: true, skipped: true };
      }

      // Compare and upload inside the same queued operation so the cache
      // reflects the payload that actually remains in Drive.
      const accountKey = getDriveAccountKey();
      syncUploadCacheAccount(accountKey);

      const payload = JSON.stringify(settings);
      if (isAuto && payload === lastUploadedPayload) {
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

      const result = await saveSettingsToDrive(JSON.stringify(backup, null, 2));
      // An account switch during the request must not mark the new account
      // as already covered by this payload.
      if (getDriveAccountKey() === accountKey) {
        lastUploadedPayload = payload;
        lastUploadedWebViewLink = result.webViewLink;
      }
      return { ok: true, webViewLink: result.webViewLink };
    } catch (err) {
      return {
        ok: false,
        message: driveErrorMessage(err, "Failed to save to Drive"),
      };
    }
  });
}

export async function restoreSettingsFromDrive(): Promise<RestoreResult> {
  // Withdraw automatic snapshots queued before the restore. The restore then
  // runs after any earlier writes, and nothing can run between its find and
  // get requests.
  cancelPendingAutoBackups();

  return queueDriveOperation(async () => {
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
              saveEventSounds(sounds).then(() => {
                count++;
              }),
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
        } else if (
          SETTINGS_KEYS.includes(key as (typeof SETTINGS_KEYS)[number])
        ) {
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
  });
}
