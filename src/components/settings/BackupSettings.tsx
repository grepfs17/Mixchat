import React from "react";
import {
  FaDownload,
  FaUpload,
  FaCloudUploadAlt,
  FaCloudDownloadAlt,
  FaLink,
  FaCheck,
} from "react-icons/fa";
import { exportSettings } from "../../lib/settingsBackup";
import { IS_TWITCH_ONLY } from "../../lib/constants";
import { useAutoDriveBackupStatus } from "../../hooks/app/useAutoDriveBackup";
import type { SettingsItemDef } from "./types";

export interface BackupSettingsProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
  importMessage: string | null;
  handleDriveSave: () => void;
  handleDriveLoad: () => void;
  handleCopyLink: () => void;
  driveLoading: "save" | "load" | null;
  driveMessage: string | null;
  shareLink: string | null;
  linkCopied: boolean;
  hasYoutubeSession: boolean;
  hasDriveScope: boolean;
  onReauthYoutube: () => void;
  onYoutubeDriveLogin: () => void;
  autoBackupDrive: boolean;
  onAutoBackupDriveChange: (v: boolean) => void;
}


function ExportImportSetting({
  fileInputRef,
  handleImport,
  importMessage,
}: Pick<
  BackupSettingsProps,
  "fileInputRef" | "handleImport" | "importMessage"
>) {
  return (
    <div className="embed-config-backup-section">
      <p className="embed-config-backup-description">
        Export your settings, favorites, and linked YouTube and TikTok channels to a json
        file. Import them later to restore everything, even on a different device.
      </p>
      <div className="embed-config-backup-buttons">
        <button
          type="button"
          onClick={() => exportSettings()}
          className="embed-config-backup-btn"
        >
          <FaDownload size={13} /> Export
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="embed-config-backup-btn"
        >
          <FaUpload size={13} /> Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          onChange={handleImport}
          style={{ display: "none" }}
        />
      </div>
      {importMessage && (
        <p
          className={`embed-config-backup-message ${importMessage.includes("Restored") ? "embed-config-backup-message--success" : "embed-config-backup-message--error"}`}
        >
          {importMessage}
        </p>
      )}
    </div>
  );
}

function getDriveDescription(
  hasYoutubeSession: boolean,
  hasDriveScope: boolean,
): string {
  if (hasYoutubeSession && hasDriveScope) {
    return "Save and load your settings directly from your Google Drive. Requires Google sign-in with Drive access.";
  }
  if (hasYoutubeSession) {
    return "Grant Drive access to save and load settings from Google Drive.";
  }
  return "Sign in with Google to save and load settings from Google Drive.";
}

function formatStatusTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function DriveButton({
  onClick,
  disabled,
  loading,
  loadingLabel,
  icon,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  loading: boolean;
  loadingLabel: string;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="embed-config-backup-btn embed-config-drive-btn"
      disabled={disabled}
    >
      {loading ? (
        <>
          <span className="embed-config-spinner" /> {loadingLabel}
        </>
      ) : (
        <>
          {icon} {label}
        </>
      )}
    </button>
  );
}

function AutoBackupStatusLine({ enabled }: { enabled: boolean }) {
  const status = useAutoDriveBackupStatus();
  if (!enabled || status.state === "idle") return null;

  if (status.state === "saving") {
    return (
      <p className="embed-config-backup-message" role="status">
        Saving settings to Drive...
      </p>
    );
  }

  if (status.state === "saved") {
    return (
      <p
        className="embed-config-backup-message embed-config-backup-message--success"
        role="status"
      >
        {status.unchanged
          ? `No changes; last checked at ${formatStatusTime(status.at)}`
          : `Auto-saved to Drive at ${formatStatusTime(status.at)}`}
      </p>
    );
  }

  return (
    <p
      className="embed-config-backup-message embed-config-backup-message--error"
      role="status"
    >
      Auto-save failed: {status.message}
    </p>
  );
}

function GoogleDriveSetting({
  hasYoutubeSession,
  hasDriveScope,
  onReauthYoutube,
  onYoutubeDriveLogin,
  handleDriveSave,
  handleDriveLoad,
  handleCopyLink,
  driveLoading,
  driveMessage,
  shareLink,
  linkCopied,
  autoBackupDrive,
  onAutoBackupDriveChange,
}: Omit<BackupSettingsProps, "fileInputRef" | "handleImport" | "importMessage">) {
  const driveDisabled =
    driveLoading !== null || !hasYoutubeSession || !hasDriveScope;
  const driveMessageIsSuccess =
    driveMessage !== null &&
    (driveMessage.includes("saved") || driveMessage.includes("Loaded"));

  return (
    <div className="embed-config-backup-section">
      <p className="embed-config-backup-description">
        {getDriveDescription(hasYoutubeSession, hasDriveScope)}
      </p>
      <div className="embed-config-backup-buttons">
        <DriveButton
          onClick={handleDriveSave}
          disabled={driveDisabled}
          loading={driveLoading === "save"}
          loadingLabel="Saving..."
          icon={<FaCloudUploadAlt size={13} />}
          label="Save to Drive"
        />
        <DriveButton
          onClick={handleDriveLoad}
          disabled={driveDisabled}
          loading={driveLoading === "load"}
          loadingLabel="Loading..."
          icon={<FaCloudDownloadAlt size={13} />}
          label="Load from Drive"
        />
      </div>
      <label className="embed-config-checkbox-label embed-config-backup-autosave">
        <input
          type="checkbox"
          checked={autoBackupDrive}
          onChange={(e) => onAutoBackupDriveChange(e.target.checked)}
          disabled={!autoBackupDrive && (!hasYoutubeSession || !hasDriveScope)}
          aria-describedby="embed-drive-autosave-description"
        />
        <span>Auto-save to Drive every 5 minutes</span>
      </label>
      <p
        id="embed-drive-autosave-description"
        className="embed-config-description embed-config-description--indented"
      >
        Saves your settings to Google Drive automatically every 5 minutes while
        Drive access is available.
      </p>
      <AutoBackupStatusLine enabled={autoBackupDrive} />
      {driveMessage && (
        <p
          className={`embed-config-backup-message ${driveMessageIsSuccess ? "embed-config-backup-message--success" : "embed-config-backup-message--error"}`}
        >
          {driveMessage}
        </p>
      )}
      {shareLink && (
        <div className="embed-config-share-link">
          <span
            className="embed-config-share-link-url"
            title={shareLink}
          >
            {shareLink}
          </span>
          <button
            type="button"
            onClick={handleCopyLink}
            className="embed-config-share-link-copy"
            title="Copy link"
          >
            {linkCopied ? <FaCheck size={12} /> : <FaLink size={12} />}
          </button>
        </div>
      )}
      {!hasYoutubeSession && (
        <button
          type="button"
          onClick={onReauthYoutube}
          className="embed-config-backup-btn embed-config-reauth-btn"
        >
          Sign in with Google
        </button>
      )}
      {hasYoutubeSession && !hasDriveScope && (
        <button
          type="button"
          onClick={onYoutubeDriveLogin}
          className="embed-config-backup-btn embed-config-reauth-btn"
        >
          Grant Drive Access
        </button>
      )}
    </div>
  );
}

export function getBackupSettings(
  props: BackupSettingsProps,
): SettingsItemDef[] {
  return [
    {
      id: "export-import",
      group: "backup",
      label: "Export / Import settings",
      description:
        "Export your settings to a json file or import from one",
      render: () => (
        <ExportImportSetting
          fileInputRef={props.fileInputRef}
          handleImport={props.handleImport}
          importMessage={props.importMessage}
        />
      ),
    },
    ...(IS_TWITCH_ONLY
      ? []
      : [
          {
            id: "google-drive",
            group: "backup" as const,
            label: "Google Drive backup",
            description:
              "Save and load your settings directly from your Google Drive",
            render: () => (
              <GoogleDriveSetting
                hasYoutubeSession={props.hasYoutubeSession}
                hasDriveScope={props.hasDriveScope}
                onReauthYoutube={props.onReauthYoutube}
                onYoutubeDriveLogin={props.onYoutubeDriveLogin}
                handleDriveSave={props.handleDriveSave}
                handleDriveLoad={props.handleDriveLoad}
                handleCopyLink={props.handleCopyLink}
                driveLoading={props.driveLoading}
                driveMessage={props.driveMessage}
                shareLink={props.shareLink}
                linkCopied={props.linkCopied}
                autoBackupDrive={props.autoBackupDrive}
                onAutoBackupDriveChange={props.onAutoBackupDriveChange}
              />
            ),
          },
        ]),
  ];
}
