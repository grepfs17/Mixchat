import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  backupSettingsToDrive,
  cancelPendingAutoBackups,
} from "../../lib/driveSync";

/** How often the enabled auto-backup writes to Google Drive. */
export const AUTO_DRIVE_BACKUP_INTERVAL_MS = 5 * 60 * 1000;

export type AutoDriveBackupStatus =
  | { state: "idle" }
  | { state: "saving" }
  | { state: "saved"; at: number; unchanged: boolean }
  | { state: "error"; message: string };

const IDLE_STATUS: AutoDriveBackupStatus = { state: "idle" };

// Module-level store so the settings modal can show the timer's outcome
// without threading state from AppContainer through the component tree.
let currentStatus: AutoDriveBackupStatus = IDLE_STATUS;
const statusListeners = new Set<() => void>();

export function getAutoDriveBackupStatus(): AutoDriveBackupStatus {
  return currentStatus;
}

export function setAutoDriveBackupStatus(next: AutoDriveBackupStatus) {
  const normalized = next.state === "idle" ? IDLE_STATUS : next;
  if (normalized === currentStatus) return;
  currentStatus = normalized;
  for (const listener of statusListeners) listener();
}

function subscribeToStatus(listener: () => void) {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function useAutoDriveBackupStatus(): AutoDriveBackupStatus {
  return useSyncExternalStore(
    subscribeToStatus,
    getAutoDriveBackupStatus,
    () => IDLE_STATUS,
  );
}

interface UseAutoDriveBackupOptions {
  enabled: boolean;
  hasYoutubeSession: boolean;
  hasDriveScope: boolean;
  intervalMs?: number;
}

/**
 * Periodically writes the settings backup to Google Drive while the user
 * opted in and their Google session still has Drive access.
 */
export function useAutoDriveBackup({
  enabled,
  hasYoutubeSession,
  hasDriveScope,
  intervalMs = AUTO_DRIVE_BACKUP_INTERVAL_MS,
}: UseAutoDriveBackupOptions) {
  const runningRef = useRef(false);

  useEffect(() => {
    if (!enabled || !hasYoutubeSession || !hasDriveScope) {
      cancelPendingAutoBackups();
      setAutoDriveBackupStatus(IDLE_STATUS);
      return;
    }

    let cancelled = false;

    const run = async () => {
      // A slow upload must not overlap the next tick.
      if (cancelled || runningRef.current) return;
      runningRef.current = true;
      setAutoDriveBackupStatus({ state: "saving" });
      try {
        const result = await backupSettingsToDrive({ skipIfUnchanged: true });
        if (cancelled) return;
        if (result.ok) {
          if (result.skipped) {
            setAutoDriveBackupStatus(IDLE_STATUS);
            return;
          }
          setAutoDriveBackupStatus({
            state: "saved",
            at: Date.now(),
            unchanged: result.unchanged === true,
          });
        } else {
          setAutoDriveBackupStatus({
            state: "error",
            message: result.message,
          });
        }
      } finally {
        runningRef.current = false;
      }
    };

    const interval = setInterval(run, intervalMs);

    return () => {
      cancelled = true;
      clearInterval(interval);
      cancelPendingAutoBackups();
    };
  }, [enabled, hasYoutubeSession, hasDriveScope, intervalMs]);
}
