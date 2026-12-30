import { useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  getActiveTwitchHypeTrain,
  getActiveTwitchPoll,
  getActiveTwitchPrediction,
} from "../../../lib/twitch";
import type {
  HypeTrainState,
  PollState,
  PredictionState,
} from "../../../components/chat/shared/bannerTypes";

interface UseLiveEventHydrationOptions {
  /** True only for the broadcaster on their own channel. */
  enabled: boolean;
  channelId: string;
  setPoll: Dispatch<SetStateAction<PollState | null>>;
  setPrediction: Dispatch<SetStateAction<PredictionState | null>>;
  setHypeTrain: Dispatch<SetStateAction<HypeTrainState | null>>;
}

/**
 * Restores an in-progress poll, prediction, or Hype Train after the
 * broadcaster reloads or joins their channel mid-event. EventSub only reports
 * events that happen while the subscription is live, so without this the
 * banner stays empty until the next event. Helix only serves this data to the
 * broadcaster, so hydration is deliberately streamer-only.
 *
 * Live events always win: the updaters keep any state that already exists.
 */
export function useLiveEventHydration({
  enabled,
  channelId,
  setPoll,
  setPrediction,
  setHypeTrain,
}: UseLiveEventHydrationOptions) {
  useEffect(() => {
    if (!enabled || !channelId) return;
    let cancelled = false;

    void (async () => {
      const [poll, prediction, hypeTrain] = await Promise.all([
        getActiveTwitchPoll(channelId),
        getActiveTwitchPrediction(channelId),
        getActiveTwitchHypeTrain(channelId),
      ]);
      if (cancelled) return;
      if (poll) setPoll((prev) => prev ?? poll);
      if (prediction) setPrediction((prev) => prev ?? prediction);
      if (hypeTrain) setHypeTrain((prev) => prev ?? hypeTrain);
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, channelId, setPoll, setPrediction, setHypeTrain]);
}
