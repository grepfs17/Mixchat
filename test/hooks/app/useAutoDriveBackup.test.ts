import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  AUTO_DRIVE_BACKUP_INTERVAL_MS,
  getAutoDriveBackupStatus,
  setAutoDriveBackupStatus,
  useAutoDriveBackup,
} from "../../../src/hooks/app/useAutoDriveBackup";
import {
  backupSettingsToDrive,
  cancelPendingAutoBackups,
} from "../../../src/lib/driveSync";

vi.mock("../../../src/lib/driveSync", () => ({
  backupSettingsToDrive: vi.fn(),
  cancelPendingAutoBackups: vi.fn(),
}));

const mockBackup = vi.mocked(backupSettingsToDrive);
const mockCancelAutoBackups = vi.mocked(cancelPendingAutoBackups);

function renderAutoBackup(
  options: Partial<Parameters<typeof useAutoDriveBackup>[0]> = {},
) {
  return renderHook(() =>
    useAutoDriveBackup({
      enabled: true,
      hasYoutubeSession: true,
      hasDriveScope: true,
      ...options,
    }),
  );
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useAutoDriveBackup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    setAutoDriveBackupStatus({ state: "idle" });
    mockBackup.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    setAutoDriveBackupStatus({ state: "idle" });
  });

  it("saves every 5 minutes when enabled with Drive access", async () => {
    renderAutoBackup();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).toHaveBeenCalledTimes(1);

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).toHaveBeenCalledTimes(2);
  });

  it("asks driveSync to skip unchanged payloads", async () => {
    renderAutoBackup();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).toHaveBeenCalledWith({ skipIfUnchanged: true });
  });

  it("does not save when disabled", async () => {
    renderAutoBackup({ enabled: false });

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS * 3);
    expect(mockBackup).not.toHaveBeenCalled();
    expect(getAutoDriveBackupStatus()).toEqual({ state: "idle" });
    expect(mockCancelAutoBackups).toHaveBeenCalled();
  });

  it("does not save without a YouTube session", async () => {
    renderAutoBackup({ hasYoutubeSession: false });

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).not.toHaveBeenCalled();
  });

  it("does not save without Drive scope", async () => {
    renderAutoBackup({ hasDriveScope: false });

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).not.toHaveBeenCalled();
  });

  it("skips a tick while the previous upload is still running", async () => {
    mockBackup.mockReturnValue(new Promise(() => {}));
    renderAutoBackup();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(getAutoDriveBackupStatus()).toEqual({ state: "saving" });
  });

  it("publishes a saved status after a successful upload", async () => {
    renderAutoBackup();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    const status = getAutoDriveBackupStatus();
    expect(status.state).toBe("saved");
    if (status.state === "saved") {
      expect(status.unchanged).toBe(false);
      expect(status.at).toBeGreaterThan(0);
    }
  });

  it("publishes an error status when the upload fails", async () => {
    mockBackup.mockResolvedValue({
      ok: false,
      message: "Drive permission required",
    });
    renderAutoBackup();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(getAutoDriveBackupStatus()).toEqual({
      state: "error",
      message: "Drive permission required",
    });
  });

  it("stops the interval and withdraws queued snapshots on unmount", async () => {
    const { unmount } = renderAutoBackup();
    unmount();

    await advance(AUTO_DRIVE_BACKUP_INTERVAL_MS);
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockCancelAutoBackups).toHaveBeenCalled();
  });
});
