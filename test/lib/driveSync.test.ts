import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  backupSettingsToDrive,
  restoreSettingsFromDrive,
} from "../../src/lib/driveSync";
import * as googleDrive from "../../src/lib/googleDrive";
import * as eventSoundStorage from "../../src/lib/eventSoundStorage";
import * as notesIdb from "../../src/lib/notes/idb";

vi.mock("../../src/lib/googleDrive", () => ({
  saveSettingsToDrive: vi.fn(),
  loadSettingsFromDrive: vi.fn(),
}));

vi.mock("../../src/lib/eventSoundStorage", () => ({
  loadEventSounds: vi.fn().mockResolvedValue(null),
  saveEventSounds: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/lib/notes/idb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/notes/idb")>();
  return {
    ...actual,
    loadAllNotesStrict: vi.fn().mockResolvedValue([]),
  };
});

const mockSave = vi.mocked(googleDrive.saveSettingsToDrive);
const mockLoad = vi.mocked(googleDrive.loadSettingsFromDrive);
const mockLoadSounds = vi.mocked(eventSoundStorage.loadEventSounds);
const mockSaveSounds = vi.mocked(eventSoundStorage.saveEventSounds);
const mockLoadNotes = vi.mocked(notesIdb.loadAllNotesStrict);

// Helper: parse the JSON that backupSettingsToDrive passes to saveSettingsToDrive
function parseBackup(json: string) {
  return JSON.parse(json) as {
    _version: number;
    _app: string;
    _exportedAt: string;
    settings: Record<string, string>;
  };
}

describe("driveSync", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockSave.mockResolvedValue({ fileId: "abc" });
    mockSaveSounds.mockResolvedValue(undefined);
    mockLoadNotes.mockResolvedValue([]);
  });

  // ─── backupSettingsToDrive ──────────────────────────────────────────────

  describe("backupSettingsToDrive", () => {
    it("reads settings from versioned :v1 keys", async () => {
      localStorage.setItem(
        "mixchat_favorite_channels:v1",
        JSON.stringify(["channel1"]),
      );
      localStorage.setItem("mixchat_font_size", "20");
      localStorage.setItem(
        "mixchat_watched_streamers:v1",
        JSON.stringify(["streamer1"]),
      );
      localStorage.setItem(
        "mixchat_youtube_links:v1",
        JSON.stringify([{ id: "abc" }]),
      );

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(true);
      expect(mockSave).toHaveBeenCalledTimes(1);

      const backup = parseBackup(mockSave.mock.calls[0][0]);
      expect(backup._app).toBe("mixchat");
      expect(backup.settings["mixchat_favorite_channels:v1"]).toBe(
        JSON.stringify(["channel1"]),
      );
      expect(backup.settings["mixchat_font_size"]).toBe("20");
      expect(backup.settings["mixchat_watched_streamers:v1"]).toBe(
        JSON.stringify(["streamer1"]),
      );
      expect(backup.settings["mixchat_youtube_links:v1"]).toBe(
        JSON.stringify([{ id: "abc" }]),
      );
    });

    it("includes event sounds when present", async () => {
      mockLoadSounds.mockResolvedValue({
        subscription: "data:audio/mp3;base64,abc123",
      });

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(true);
      const backup = parseBackup(mockSave.mock.calls[0][0]);
      expect(backup.settings["mixchat_event_sounds"]).toBe(
        JSON.stringify({ subscription: "data:audio/mp3;base64,abc123" }),
      );
    });

    it("does not include event sounds when empty", async () => {
      mockLoadSounds.mockResolvedValue({});

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(true);
      const backup = parseBackup(mockSave.mock.calls[0][0]);
      expect(backup.settings["mixchat_event_sounds"]).toBeUndefined();
    });

    it("does not read from old unversioned keys", async () => {
      // Data only at old key, app should not find it
      localStorage.setItem(
        "mixchat_favorite_channels",
        JSON.stringify(["old"]),
      );

      await backupSettingsToDrive();

      const backup = parseBackup(mockSave.mock.calls[0][0]);
      // Neither the old key nor the :v1 key should be in the backup
      expect(backup.settings["mixchat_favorite_channels"]).toBeUndefined();
      expect(
        backup.settings["mixchat_favorite_channels:v1"],
      ).toBeUndefined();
    });

    it("includes newly-added backup keys (giveaway_history, past_playlists, notified_streamers)", async () => {
      localStorage.setItem(
        "mixchat_giveaway_history:v1",
        JSON.stringify([{ winner: "alice" }]),
      );
      localStorage.setItem(
        "mixchat_song_queue_past_playlists:v1",
        JSON.stringify([{ name: "playlist1" }]),
      );
      localStorage.setItem(
        "mixchat_notified_streamers:v1",
        JSON.stringify(["streamerX"]),
      );

      await backupSettingsToDrive();

      const backup = parseBackup(mockSave.mock.calls[0][0]);
      expect(backup.settings["mixchat_giveaway_history:v1"]).toBe(
        JSON.stringify([{ winner: "alice" }]),
      );
      expect(backup.settings["mixchat_song_queue_past_playlists:v1"]).toBe(
        JSON.stringify([{ name: "playlist1" }]),
      );
      expect(backup.settings["mixchat_notified_streamers:v1"]).toBe(
        JSON.stringify(["streamerX"]),
      );
    });

    it("returns error on Drive permission failure", async () => {
      mockSave.mockRejectedValue(
        new Error("Drive permission insufficient scope"),
      );

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("Re-auth with Drive");
      }
    });

    it("returns error on generic failure", async () => {
      mockSave.mockRejectedValue(new Error("Network down"));

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toBe("Network down");
      }
    });

    it("returns webViewLink from Drive result", async () => {
      mockSave.mockResolvedValue({
        fileId: "abc",
        webViewLink: "https://drive.google.com/file/abc",
      });

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.webViewLink).toBe(
          "https://drive.google.com/file/abc",
        );
      }
    });
  });

  // ─── restoreSettingsFromDrive ───────────────────────────────────────────

  describe("restoreSettingsFromDrive", () => {
    it("restores settings and writes to resolved :v1 keys", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          "mixchat_favorite_channels:v1": JSON.stringify(["ch1"]),
          "mixchat_watched_streamers:v1": JSON.stringify(["s1"]),
          "mixchat_youtube_links:v1": JSON.stringify([{ id: "link1" }]),
          mixchat_font_size: "18",
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.count).toBe(4);
      }
      expect(localStorage.getItem("mixchat_favorite_channels:v1")).toBe(
        JSON.stringify(["ch1"]),
      );
      expect(localStorage.getItem("mixchat_watched_streamers:v1")).toBe(
        JSON.stringify(["s1"]),
      );
      expect(localStorage.getItem("mixchat_youtube_links:v1")).toBe(
        JSON.stringify([{ id: "link1" }]),
      );
      expect(localStorage.getItem("mixchat_font_size")).toBe("18");
    });

    it("maps old unversioned key names to :v1 on restore", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          mixchat_favorite_channels: JSON.stringify(["old_channel"]),
          mixchat_watched_streamers: JSON.stringify(["old_streamer"]),
          mixchat_youtube_links: JSON.stringify([{ id: "old" }]),
          mixchat_giveaway_history: JSON.stringify([{ winner: "bob" }]),
          mixchat_song_queue_past_playlists: JSON.stringify([
            { name: "pl" },
          ]),
          mixchat_notified_streamers: JSON.stringify(["ns1"]),
          mixchat_font_size: "22",
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.count).toBe(7);
      }
      // All mapped to :v1 keys
      expect(localStorage.getItem("mixchat_favorite_channels:v1")).toBe(
        JSON.stringify(["old_channel"]),
      );
      expect(localStorage.getItem("mixchat_watched_streamers:v1")).toBe(
        JSON.stringify(["old_streamer"]),
      );
      expect(localStorage.getItem("mixchat_youtube_links:v1")).toBe(
        JSON.stringify([{ id: "old" }]),
      );
      expect(localStorage.getItem("mixchat_giveaway_history:v1")).toBe(
        JSON.stringify([{ winner: "bob" }]),
      );
      expect(
        localStorage.getItem("mixchat_song_queue_past_playlists:v1"),
      ).toBe(JSON.stringify([{ name: "pl" }]));
      expect(
        localStorage.getItem("mixchat_notified_streamers:v1"),
      ).toBe(JSON.stringify(["ns1"]));
      // Unversioned keys should NOT be written
      expect(
        localStorage.getItem("mixchat_favorite_channels"),
      ).toBeNull();
      expect(
        localStorage.getItem("mixchat_watched_streamers"),
      ).toBeNull();
    });

    it("saves event sounds from backup (old key name)", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          mixchat_event_sounds: JSON.stringify({
            sub: "data:audio/mp3;base64,xyz",
          }),
          mixchat_font_size: "16",
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      expect(mockSaveSounds).toHaveBeenCalledWith({
        sub: "data:audio/mp3;base64,xyz",
      });
      // font_size should also be restored
      expect(localStorage.getItem("mixchat_font_size")).toBe("16");
    });

    it("saves event sounds from backup (:v1 key name)", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          "mixchat_event_sounds:v1": JSON.stringify({
            sub: "data:audio/mp3;base64,v1data",
          }),
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      expect(mockSaveSounds).toHaveBeenCalledWith({
        sub: "data:audio/mp3;base64,v1data",
      });
    });

    it("ignores malformed event sounds in backup", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          mixchat_event_sounds: "not-valid-json",
          mixchat_font_size: "14",
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        // event sounds parse failure skips it, font_size still restored
        expect(result.count).toBe(1);
      }
      expect(mockSaveSounds).not.toHaveBeenCalled();
      expect(localStorage.getItem("mixchat_font_size")).toBe("14");
    });

    it("returns error on Drive permission failure", async () => {
      mockLoad.mockRejectedValue(
        new Error("sign in again to continue"),
      );

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("Re-auth with Drive");
      }
    });

    it("returns error on generic failure", async () => {
      mockLoad.mockRejectedValue(new Error("File not found"));

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toBe("File not found");
      }
    });

    it("handles backup with no settings gracefully", async () => {
      mockLoad.mockResolvedValue({
        settings: {},
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.count).toBe(0);
      }
    });

    it("handles backup with mix of old and :v1 keys without double-writing", async () => {
      mockLoad.mockResolvedValue({
        settings: {
          // Both old and new for the same logical key
          mixchat_favorite_channels: JSON.stringify(["from_old"]),
          "mixchat_favorite_channels:v1": JSON.stringify(["from_new"]),
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.count).toBe(2);
      }
      // The :v1 key is written twice, first from the old key mapping,
      // then overwritten by the :v1 key itself. Final value is "from_new".
      expect(localStorage.getItem("mixchat_favorite_channels:v1")).toBe(
        JSON.stringify(["from_new"]),
      );
    });
  });

  describe("backupSettingsToDrive dedupe and upload queue", () => {
    it("skips the upload when the payload is unchanged", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "31");

      const first = await backupSettingsToDrive({ skipIfUnchanged: true });
      const second = await backupSettingsToDrive({ skipIfUnchanged: true });

      expect(first.ok).toBe(true);
      if (first.ok) expect(first.unchanged).toBeUndefined();
      expect(second.ok).toBe(true);
      if (second.ok) expect(second.unchanged).toBe(true);
      expect(mockSave).toHaveBeenCalledTimes(1);
    });

    it("uploads again when the payload changes", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "32");
      await backupSettingsToDrive({ skipIfUnchanged: true });

      localStorage.setItem("mixchat_font_size", "33");
      await backupSettingsToDrive({ skipIfUnchanged: true });

      expect(mockSave).toHaveBeenCalledTimes(2);
    });

    it("skips automatic uploads when the opt-in is off", async () => {
      localStorage.setItem("mixchat_font_size", "36");

      const result = await backupSettingsToDrive({ skipIfUnchanged: true });

      expect(result.ok).toBe(true);
      if (result.ok) expect(result.skipped).toBe(true);
      expect(mockSave).not.toHaveBeenCalled();
    });

    it("re-uploads when the Google account changes", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "37");
      localStorage.setItem(
        "mixchat_sessions:v1",
        JSON.stringify({ youtube: { userId: "account-a" } }),
      );
      await backupSettingsToDrive({ skipIfUnchanged: true });

      localStorage.setItem(
        "mixchat_sessions:v1",
        JSON.stringify({ youtube: { userId: "account-b" } }),
      );
      const second = await backupSettingsToDrive({ skipIfUnchanged: true });

      expect(second.ok).toBe(true);
      if (second.ok) expect(second.unchanged).toBeUndefined();
      expect(mockSave).toHaveBeenCalledTimes(2);
    });

    it("keeps dedupe within the same Google account", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "38");
      localStorage.setItem(
        "mixchat_sessions:v1",
        JSON.stringify({ youtube: { userId: "account-c" } }),
      );
      await backupSettingsToDrive({ skipIfUnchanged: true });
      const second = await backupSettingsToDrive({ skipIfUnchanged: true });

      expect(second.ok).toBe(true);
      if (second.ok) expect(second.unchanged).toBe(true);
      expect(mockSave).toHaveBeenCalledTimes(1);
    });

    it("never skips an explicit manual save", async () => {
      localStorage.setItem("mixchat_font_size", "34");

      await backupSettingsToDrive();
      await backupSettingsToDrive();

      expect(mockSave).toHaveBeenCalledTimes(2);
    });

    it("aborts before uploading when notes cannot be read", async () => {
      localStorage.setItem("mixchat_font_size", "39");
      mockLoadNotes.mockRejectedValue(new Error("IndexedDB blocked"));

      const result = await backupSettingsToDrive();

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("local notes");
      }
      expect(mockSave).not.toHaveBeenCalled();
    });

    it("serializes concurrent uploads", async () => {
      localStorage.setItem("mixchat_font_size", "35");
      let active = 0;
      let maxActive = 0;
      mockSave.mockImplementation(async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 0));
        active--;
        return { fileId: "abc" };
      });

      await Promise.all([
        backupSettingsToDrive(),
        backupSettingsToDrive(),
      ]);

      expect(maxActive).toBe(1);
      expect(mockSave).toHaveBeenCalledTimes(2);
    });
  });

  describe("backup and restore coordination", () => {
    it("drops auto-save snapshots queued before a restore starts", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "41");
      mockLoad.mockResolvedValue({
        settings: { mixchat_font_size: "12" },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const pendingBackup = backupSettingsToDrive({ skipIfUnchanged: true });
      const restore = restoreSettingsFromDrive();
      const [backupResult, restoreResult] = await Promise.all([
        pendingBackup,
        restore,
      ]);

      expect(backupResult.ok).toBe(true);
      if (backupResult.ok) expect(backupResult.skipped).toBe(true);
      expect(restoreResult.ok).toBe(true);
      expect(mockSave).not.toHaveBeenCalled();
      expect(localStorage.getItem("mixchat_font_size")).toBe("12");
    });

    it("drops an auto-save when a restore starts during the local reads", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "43");
      mockLoad.mockResolvedValue({
        settings: { mixchat_font_size: "14" },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      let releaseNotes: (() => void) | undefined;
      let notesStarted: () => void = () => {};
      const started = new Promise<void>((resolve) => {
        notesStarted = resolve;
      });
      mockLoadNotes.mockImplementation(
        () =>
          new Promise<
            Awaited<ReturnType<typeof notesIdb.loadAllNotesStrict>>
          >((resolve) => {
            notesStarted();
            releaseNotes = () => resolve([]);
          }),
      );

      const pendingBackup = backupSettingsToDrive({ skipIfUnchanged: true });
      await started;
      const restore = restoreSettingsFromDrive();
      releaseNotes?.();
      const backupResult = await pendingBackup;
      await restore;

      expect(backupResult.ok).toBe(true);
      if (backupResult.ok) expect(backupResult.skipped).toBe(true);
      expect(mockSave).not.toHaveBeenCalled();
      expect(localStorage.getItem("mixchat_font_size")).toBe("14");
    });

    it("runs an auto-save queued after a restore against restored settings", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "true");
      localStorage.setItem("mixchat_font_size", "42");
      mockLoad.mockResolvedValue({
        settings: { mixchat_font_size: "13" },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const restore = restoreSettingsFromDrive();
      const pendingBackup = backupSettingsToDrive({ skipIfUnchanged: true });
      await Promise.all([restore, pendingBackup]);

      expect(mockSave).toHaveBeenCalledTimes(1);
      const backup = parseBackup(mockSave.mock.calls[0][0]);
      expect(backup.settings["mixchat_font_size"]).toBe("13");
    });

    it("ignores unknown keys and keeps local consent on restore", async () => {
      localStorage.setItem("mixchat_auto_backup_drive", "false");
      mockLoad.mockResolvedValue({
        settings: {
          mixchat_auto_backup_drive: "true",
          mixchat_font_size: "15",
          unknown_key: "x",
        },
        exportedAt: new Date().toISOString(),
        version: 1,
      });

      const result = await restoreSettingsFromDrive();

      expect(result.ok).toBe(true);
      if (result.ok) expect(result.count).toBe(1);
      expect(localStorage.getItem("mixchat_font_size")).toBe("15");
      expect(localStorage.getItem("mixchat_auto_backup_drive")).toBe("false");
      expect(localStorage.getItem("unknown_key")).toBeNull();
    });
  });
});
