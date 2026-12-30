import { KICK_MAX_TIMEOUT_SECONDS, KICK_MIN_TIMEOUT_SECONDS } from "./kick";

export const KICK_TIMEOUT_PRESETS: ReadonlyArray<{
  label: string;
  seconds: number;
}> = [
  { label: "1 minute", seconds: 60 },
  { label: "5 minutes", seconds: 300 },
  { label: "10 minutes", seconds: 600 },
  { label: "1 hour", seconds: 3600 },
  { label: "24 hours", seconds: 86400 },
  { label: "7 days", seconds: KICK_MAX_TIMEOUT_SECONDS },
];

export const KICK_MIN_TIMEOUT_SECONDS_VALUE = KICK_MIN_TIMEOUT_SECONDS;
export const KICK_MAX_TIMEOUT_SECONDS_VALUE = KICK_MAX_TIMEOUT_SECONDS;

export function formatKickTimeoutDuration(seconds: number): string {
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${Math.round(seconds / 86400)}d`;
}
