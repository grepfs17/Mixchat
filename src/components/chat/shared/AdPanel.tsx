import { useCallback, useState } from "react";
import { FaAd, FaForward } from "react-icons/fa";
import type { CommercialLength, TwitchAdSchedule } from "../../../lib/twitch";
import type { UseAdBreakNoticeResult } from "../../../hooks/chat/useAdBreakNotice";
import { useCountdownTimer } from "../../../hooks/ui/useCountdownTimer";

interface AdPanelProps {
  /** Broadcaster ID of the channel being watched. Empty when not own channel. */
  broadcasterId: string;
  /**
   * Live schedule and actions from useAdBreakNotice. The hook owns polling so
   * the panel and the minimized pill cannot disagree.
   */
  adBreakNotice?: UseAdBreakNoticeResult;
  /**
   * Dev-preview mode: renders with fabricated schedule data and simulates
   * snooze/run actions without calling the API.
   */
  preview?: boolean;
}

interface AdPanelViewProps {
  broadcasterId: string;
  preview: boolean;
  schedule: TwitchAdSchedule | null;
  error: string | null;
  snoozing: boolean;
  runningLength: CommercialLength | null;
  onRefresh: () => void;
  onSnooze: () => Promise<boolean>;
  onRun: (length: CommercialLength) => Promise<boolean>;
}

const COMMERCIAL_LENGTHS: Array<{
  value: CommercialLength;
  label: string;
}> = [
  { value: 30, label: "30s" },
  { value: 60, label: "60s" },
  { value: 90, label: "90s" },
  { value: 120, label: "120s" },
  { value: 150, label: "150s" },
  { value: 180, label: "180s" },
];

/** Fabricated schedule for the dev preview page (no network calls). */
function makePreviewSchedule(): TwitchAdSchedule {
  return {
    snoozeCount: 2,
    snoozeRefreshAt: null,
    nextAdAt: new Date(Date.now() + 7 * 60_000 + 32_000).toISOString(),
    lastAdAt: new Date(Date.now() - 23 * 60_000).toISOString(),
    prerollFreeTimeSeconds: 322,
  };
}

function formatClock(iso: string | null): string {
  if (!iso) return "never";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

/** Live countdown to the next scheduled ad break. Remounted via key when the schedule changes. */
function NextAdCountdown({
  nextAdAt,
  onExpire,
}: {
  nextAdAt: string | null;
  onExpire: () => void;
}) {
  const { timeDisplay, isExpired } = useCountdownTimer(
    nextAdAt ? new Date(nextAdAt) : null,
    { onExpire },
  );
  if (!nextAdAt) return <span>No ad break scheduled</span>;
  return (
    <span>
      {isExpired ? "Ad break due" : `Next ad break in ${timeDisplay}`}
    </span>
  );
}

function AdPanelView({
  broadcasterId,
  preview,
  schedule,
  error,
  snoozing,
  runningLength,
  onRefresh,
  onSnooze,
  onRun,
}: AdPanelViewProps) {
  const [selectedLength, setSelectedLength] = useState<CommercialLength>(90);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSnooze = async () => {
    if (snoozing) return;
    setNotice(null);
    if (await onSnooze()) {
      setNotice("Snoozed. Next ad break pushed back by 5 minutes.");
    }
  };

  const handleRun = async () => {
    if (runningLength !== null) return;
    setNotice(null);
    if (await onRun(selectedLength)) {
      setNotice(`Running a ${selectedLength} second ad break.`);
    }
  };

  const noSnoozes = !schedule || schedule.snoozeCount <= 0;

  return (
    <div className="poll-panel">
      {error && <p className="poll-error">{error}</p>}
      {!preview && !broadcasterId && (
        <p className="poll-hint">
          Connect to Twitch as the broadcaster to manage ads.
        </p>
      )}
      {!error && broadcasterId && !schedule && (
        <p className="poll-hint">Loading ad schedule...</p>
      )}

      {schedule && (
        <div className="poll-form">
          <div className="poll-field">
            <span className="poll-field-label">Ad break</span>
            <NextAdCountdown
              key={schedule.nextAdAt ?? "none"}
              nextAdAt={schedule.nextAdAt}
              onExpire={onRefresh}
            />
          </div>

          {schedule.prerollFreeTimeSeconds > 0 && (
            <p className="poll-hint">
              Pre-roll free for {formatSeconds(schedule.prerollFreeTimeSeconds)}
            </p>
          )}

          <div className="poll-field">
            <span className="poll-field-label">
              Snoozes available: {schedule.snoozeCount}
            </span>
            <button
              type="button"
              className="poll-btn poll-btn--primary"
              onClick={() => void handleSnooze()}
              disabled={snoozing || noSnoozes}
              title="Pushes back your next ad break by 5 minutes"
            >
              <FaForward size={12} />
              {snoozing ? "Snoozing..." : "Snooze"}
            </button>
            <span className="poll-field-hint">
              Snoozing pushes your next ad break back by 5 minutes.
            </span>
          </div>

          <div className="poll-field">
            <span className="poll-field-label">Ad length</span>
            <div className="poll-duration-presets">
              {COMMERCIAL_LENGTHS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`poll-preset${selectedLength === preset.value ? " poll-preset--active" : ""}`}
                  onClick={() => setSelectedLength(preset.value)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="poll-btn poll-btn--primary"
              onClick={() => void handleRun()}
              disabled={runningLength !== null}
            >
              <FaAd size={12} />
              {runningLength !== null ? "Running..." : "Run Ad Break"}
            </button>
            <span className="poll-field-hint">
              Last ad break at {formatClock(schedule.lastAdAt)}. Twitch allows a
              new ad break 8 minutes after the previous one.
            </span>
          </div>

          {notice && <p className="poll-hint">{notice}</p>}
        </div>
      )}
    </div>
  );
}

function LiveAdPanel({
  broadcasterId,
  adBreakNotice,
}: Pick<AdPanelProps, "broadcasterId" | "adBreakNotice">) {
  return (
    <AdPanelView
      broadcasterId={broadcasterId}
      preview={false}
      schedule={adBreakNotice?.schedule ?? null}
      error={adBreakNotice?.error ?? null}
      snoozing={adBreakNotice?.snoozing ?? false}
      runningLength={adBreakNotice?.runningLength ?? null}
      onRefresh={() => adBreakNotice?.refresh()}
      onSnooze={() => adBreakNotice?.snooze() ?? Promise.resolve(false)}
      onRun={(length) =>
        adBreakNotice?.runCommercial(length) ?? Promise.resolve(false)
      }
    />
  );
}

function PreviewAdPanel() {
  const [schedule, setSchedule] =
    useState<TwitchAdSchedule>(makePreviewSchedule);
  const [snoozing, setSnoozing] = useState(false);
  const [runningLength, setRunningLength] =
    useState<CommercialLength | null>(null);

  const handleSnooze = useCallback(async () => {
    setSnoozing(true);
    setSchedule((prev) => ({
      ...prev,
      snoozeCount: Math.max(0, prev.snoozeCount - 1),
      nextAdAt: new Date(
        (prev.nextAdAt ? new Date(prev.nextAdAt).getTime() : Date.now()) +
          5 * 60_000,
      ).toISOString(),
    }));
    setSnoozing(false);
    return true;
  }, []);

  const handleRun = useCallback(async (length: CommercialLength) => {
    setRunningLength(length);
    setSchedule((prev) => ({
      ...prev,
      lastAdAt: new Date().toISOString(),
      nextAdAt: null,
      prerollFreeTimeSeconds: length * 10,
    }));
    setRunningLength(null);
    return true;
  }, []);

  return (
    <AdPanelView
      broadcasterId=""
      preview
      schedule={schedule}
      error={null}
      snoozing={snoozing}
      runningLength={runningLength}
      onRefresh={() => {}}
      onSnooze={handleSnooze}
      onRun={handleRun}
    />
  );
}

/**
 * Broadcaster ad controls, mirroring Twitch's Ads Manager: the next
 * scheduled ad break, snoozes, and running a manual ad break.
 * Only the broadcaster's token can call these endpoints, so this panel
 * is only reachable on own channel.
 */
export default function AdPanel({
  broadcasterId,
  adBreakNotice,
  preview = false,
}: AdPanelProps) {
  if (preview) return <PreviewAdPanel />;
  return (
    <LiveAdPanel
      broadcasterId={broadcasterId}
      adBreakNotice={adBreakNotice}
    />
  );
}
