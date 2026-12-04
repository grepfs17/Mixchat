import { useEffect } from "react";
import type { PlatformSession } from "../../lib/types";

/** Longest the loading gate may hold the first paint while channels load. */
const REVEAL_TIMEOUT_MS = 1200;

/**
 * Marks app-level loading complete once the followed-channel fetch for the
 * restored session settles. Without a session there is nothing to wait for,
 * so the landing page can render immediately.
 *
 * The fetch is capped: past REVEAL_TIMEOUT_MS the app renders anyway and the
 * channel list streams into the already visible shell.
 */
export function useInitialLoading(
  channelsReady: boolean,
  twitchSession: PlatformSession | undefined,
  isRestoringSession: boolean,
  setIsLoading: (value: boolean) => void,
) {
  useEffect(() => {
    if (isRestoringSession) return;
    if (!twitchSession || channelsReady) {
      setIsLoading(false);
      return;
    }
    const timer = setTimeout(() => setIsLoading(false), REVEAL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [channelsReady, twitchSession, isRestoringSession, setIsLoading]);
}
