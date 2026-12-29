import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  TwitchApiError,
  getTwitchAdSchedule,
  snoozeTwitchNextAd,
  startTwitchCommercial,
  type CommercialLength,
  type TwitchAdSchedule,
} from "../../lib/twitch";

const NOTICE_LEAD_MS = 5 * 60_000;
/** Treat a next_ad_at more than 2 minutes in the past as stale. */
const NOTICE_GRACE_MS = 2 * 60_000;
const SCHEDULE_POLL_MS = 30_000;

function isAuthError(err: unknown): boolean {
  return (
    err instanceof TwitchApiError && (err.status === 401 || err.status === 403)
  );
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export interface AdBreakNotice {
  nextAdAt: Date;
  snoozeCount: number;
}

export interface UseAdBreakNoticeResult {
  /** Present when an ad break is within the 5-minute notice window. */
  notice: AdBreakNotice | null;
  /** Full latest schedule, regardless of the notice window. */
  schedule: TwitchAdSchedule | null;
  /** Last poll/action error, if any. */
  error: string | null;
  /** Force an immediate schedule refresh. */
  refresh: () => void;
  /** Resolves true when the snooze succeeded. */
  snooze: () => Promise<boolean>;
  snoozing: boolean;
  /** Resolves true when the commercial started. */
  runCommercial: (length: CommercialLength) => Promise<boolean>;
  runningLength: CommercialLength | null;
  dismiss: () => void;
}

/**
 * Replicates Twitch's chat ad-break warning: the broadcaster sees a
 * snoozeable notice above chat shortly before an automatic ad break.
 *
 * Twitch's own notification is first-party; publicly the only way to know
 * an ad break is incoming is polling `next_ad_at` from Get Ad Schedule
 * (EventSub only has channel.ad_break.begin, which fires when ads are
 * already running). The schedule requires the broadcaster token, so the
 * hook is only active on own channel; unauthorized responses stop the
 * polling until reconnect.
 */
export function useAdBreakNotice({
  broadcasterId,
  enabled,
}: {
  broadcasterId: string;
  enabled: boolean;
}): UseAdBreakNoticeResult {
  const [schedule, setSchedule] = useState<TwitchAdSchedule | null>(null);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snoozing, setSnoozing] = useState(false);
  const [runningLength, setRunningLength] = useState<CommercialLength | null>(
    null,
  );
  const [dismissedNextAdAt, setDismissedNextAdAt] = useState<string | null>(
    null,
  );
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  // Latest poll function, so actions can force a refresh from outside the
  // polling effect.
  const loadRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    setSchedule(null);
    setAuthError(false);
    setError(null);
    if (!enabled || !broadcasterId) return;
    let cancelled = false;

    const stopPolling = () => {
      if (pollTimer.current) {
        clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    };

    const load = async () => {
      try {
        const next = await getTwitchAdSchedule(broadcasterId);
        if (cancelled) return;
        setSchedule(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(errorMessage(err, "Failed to load ad schedule"));
        if (isAuthError(err)) {
          // Missing or expired ad scopes: stop polling, reconnecting grants them.
          setAuthError(true);
          stopPolling();
          setSchedule(null);
        } else if (err instanceof TwitchApiError && err.status === 429) {
          // Rate limited: keep the last schedule and retry on the next tick.
        } else {
          console.error("useAdBreakNotice poll failed:", err);
          setSchedule(null);
        }
      }
    };

    loadRef.current = load;
    void load();
    pollTimer.current = setInterval(() => void load(), SCHEDULE_POLL_MS);
    return () => {
      cancelled = true;
      loadRef.current = async () => {};
      stopPolling();
    };
  }, [enabled, broadcasterId]);

  // Stop the interval when an action surfaces an auth error. The main effect
  // restarts polling when the channel or enabled state changes.
  useEffect(() => {
    if (!authError) return;
    loadRef.current = async () => {};
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }, [authError]);

  const notice = useMemo<AdBreakNotice | null>(() => {
    if (!schedule?.nextAdAt) return null;
    if (dismissedNextAdAt === schedule.nextAdAt) return null;
    const ms = new Date(schedule.nextAdAt).getTime() - Date.now();
    if (ms > NOTICE_LEAD_MS || ms < -NOTICE_GRACE_MS) return null;
    return {
      nextAdAt: new Date(schedule.nextAdAt),
      snoozeCount: schedule.snoozeCount,
    };
  }, [schedule, dismissedNextAdAt]);

  const snooze = useCallback(async (): Promise<boolean> => {
    if (snoozing) return false;
    setSnoozing(true);
    setError(null);
    try {
      const next = await snoozeTwitchNextAd(
        broadcasterId,
        schedule ?? undefined,
      );
      setSchedule(next);
      // The new timestamp is outside the dismissed key, so the banner stays.
      setDismissedNextAdAt(null);
      return true;
    } catch (err) {
      setError(errorMessage(err, "Failed to snooze ad"));
      if (isAuthError(err)) setAuthError(true);
      else console.error("useAdBreakNotice snooze failed:", err);
      return false;
    } finally {
      setSnoozing(false);
    }
  }, [broadcasterId, snoozing, schedule]);

  const runCommercial = useCallback(
    async (length: CommercialLength): Promise<boolean> => {
      if (runningLength) return false;
      setRunningLength(length);
      setError(null);
      try {
        await startTwitchCommercial(broadcasterId, length);
        // Refresh the schedule so the countdown reflects the reset.
        setTimeout(() => void loadRef.current(), 2_000);
        return true;
      } catch (err) {
        setError(errorMessage(err, "Failed to run ad break"));
        if (isAuthError(err)) setAuthError(true);
        else console.error("useAdBreakNotice runCommercial failed:", err);
        return false;
      } finally {
        setRunningLength(null);
      }
    },
    [broadcasterId, runningLength],
  );

  const refresh = useCallback(() => {
    void loadRef.current();
  }, []);

  const dismiss = useCallback(() => {
    if (schedule?.nextAdAt) setDismissedNextAdAt(schedule.nextAdAt);
  }, [schedule?.nextAdAt]);

  return {
    notice: authError ? null : notice,
    schedule: authError ? null : schedule,
    error,
    refresh,
    snooze,
    snoozing,
    runCommercial,
    runningLength,
    dismiss,
  };
}
