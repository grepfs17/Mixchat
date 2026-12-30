import TimeoutDialog, { type TimeoutDialogConfig } from "./TimeoutDialog";
import {
  KICK_MAX_TIMEOUT_SECONDS_VALUE,
  KICK_MIN_TIMEOUT_SECONDS_VALUE,
  KICK_TIMEOUT_PRESETS,
  formatKickTimeoutDuration,
} from "../../../lib/kickTimeoutPresets";

interface KickTimeoutDialogProps {
  userId: string;
  username: string;
  onConfirm: (userId: string, seconds: number, username: string) => void;
  onClose: () => void;
}

const KICK_CONFIG: TimeoutDialogConfig = {
  presets: KICK_TIMEOUT_PRESETS,
  minSeconds: KICK_MIN_TIMEOUT_SECONDS_VALUE,
  maxSeconds: KICK_MAX_TIMEOUT_SECONDS_VALUE,
  formatDuration: formatKickTimeoutDuration,
  subtitle: "Applies to this Kick channel. Max 7 days.",
  defaultPresetIndex: 1, // 5 minutes
};

export default function KickTimeoutDialog(props: KickTimeoutDialogProps) {
  return <TimeoutDialog {...props} config={KICK_CONFIG} />;
}
