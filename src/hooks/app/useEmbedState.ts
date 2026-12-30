import { useEffect, useRef, useState } from "react";
import { getStreamStatus } from "../../lib/twitch";

const VIDEO_RATIO_KEY = "mixchat_video_ratio";
const VIDEO_RATIO_DEFAULT = 70;
const VIDEO_RATIO_MIN = 30;
const VIDEO_RATIO_MAX = 80;
const VIEWER_COUNT_REFRESH_MS = 30000;

export type PlayerType = "embed" | "m3u8" | "youtube" | "kick";

export type HlsQuality = { label: string; url: string };

export type UseEmbedStateOptions = {
  selectedTwitchChannel: string;
  selectedTwitchChannelName: string;
  twitchAccessToken: string | undefined;
  /** Resolved linked YouTube URL. When the player is in YouTube mode and this
   * goes away we have to fall back to the Twitch embed. */
  linkedYoutubeUrl: string | null;
  linkedKickSlug?: string | null;
  defaultPlayerType?: "embed" | "m3u8";
  defaultResolution?: string;
};

export type UseEmbedStateResult = {
  videoRatio: number;
  setVideoRatio: React.Dispatch<React.SetStateAction<number>>;
  isDragging: boolean;
  setIsDragging: React.Dispatch<React.SetStateAction<boolean>>;
  embedRef: React.RefObject<HTMLDivElement | null>;
  playerType: PlayerType;
  setPlayerType: React.Dispatch<React.SetStateAction<PlayerType>>;
  hlsQualities: HlsQuality[];
  setHlsQualities: React.Dispatch<React.SetStateAction<HlsQuality[]>>;
  selectedHlsQualityIdx: number;
  setSelectedHlsQualityIdx: React.Dispatch<React.SetStateAction<number>>;
  showHlsQualityMenu: boolean;
  setShowHlsQualityMenu: React.Dispatch<React.SetStateAction<boolean>>;
  viewerCount: number | null;
  /** Whether the selected Twitch channel is live. `null` while unknown. */
  channelIsLive: boolean | null;
};

export function useEmbedState(
  options: UseEmbedStateOptions,
): UseEmbedStateResult {
  const {
    selectedTwitchChannel,
    selectedTwitchChannelName,
    twitchAccessToken,
    linkedYoutubeUrl,
    linkedKickSlug,
    defaultPlayerType,
    defaultResolution,
  } = options;

  const [videoRatio, setVideoRatioRaw] = useState<number>(() => {
    if (typeof localStorage === "undefined") return VIDEO_RATIO_DEFAULT;
    const saved = localStorage.getItem(VIDEO_RATIO_KEY);
    if (!saved) return VIDEO_RATIO_DEFAULT;
    const parsed = Number(saved);
    return Number.isFinite(parsed) ? parsed : VIDEO_RATIO_DEFAULT;
  });
  useEffect(() => {
    localStorage.setItem(VIDEO_RATIO_KEY, String(videoRatio));
  }, [videoRatio]);
  const setVideoRatio = setVideoRatioRaw;

  const [isDragging, setIsDragging] = useState(false);
  const [playerType, setPlayerType] = useState<PlayerType>(
    defaultPlayerType ?? "embed",
  );
  const [hlsQualities, setHlsQualities] = useState<HlsQuality[]>([]);
  const [selectedHlsQualityIdx, setSelectedHlsQualityIdx] = useState(0);
  const [showHlsQualityMenu, setShowHlsQualityMenu] = useState(false);
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [channelIsLive, setChannelIsLive] = useState<boolean | null>(null);

  const embedRef = useRef<HTMLDivElement | null>(null);

  // Reset HLS state on channel/player change. Qualities are per-source and
  // stale indices would point at missing URLs. Intentional state adjustment.
  // eslint-disable-next-line no-adjust-state-on-prop-change
  useEffect(() => {
    setHlsQualities([]);
    setSelectedHlsQualityIdx(0);
    setShowHlsQualityMenu(false);
  }, [selectedTwitchChannelName, playerType]);

  // Apply the default quality once per channel change (the reset above empties
  // the list). Manual changes are respected until the next channel change.
  const prevQualitiesLenRef = useRef(0);
  useEffect(() => {
    if (hlsQualities.length === 0) {
      prevQualitiesLenRef.current = 0;
      return;
    }
    // Only apply on initial load, not on internal hls.js playlist refreshes
    if (prevQualitiesLenRef.current > 0) return;
    prevQualitiesLenRef.current = hlsQualities.length;

    if (!defaultResolution) {
      setSelectedHlsQualityIdx(0);
      return;
    }

    const target = defaultResolution;
    let idx = 0;

    if (target === "audio_only") {
      const found = hlsQualities.findIndex((q) => q.label === "audio_only");
      if (found >= 0) idx = found;
    } else {
      for (let i = 0; i < hlsQualities.length; i++) {
        if (hlsQualities[i].label.includes(target)) {
          idx = i;
          break;
        }
      }
    }

    setSelectedHlsQualityIdx(idx);
  }, [hlsQualities, defaultResolution]);

  // Fall back to the Twitch embed if the YouTube link disappears while in
  // YouTube mode (channel change, link deleted). Intentional state adjustment.
  /* eslint-disable no-adjust-state-on-prop-change */
  useEffect(() => {
    if (playerType === "youtube" && !linkedYoutubeUrl) {
      setPlayerType("embed");
    }
    if (playerType === "kick" && !linkedKickSlug) {
      setPlayerType("embed");
    }
  }, [linkedYoutubeUrl, linkedKickSlug, playerType]);
  /* eslint-enable no-adjust-state-on-prop-change */

  // Reset the live state immediately on channel switch so the previous
  // channel's status cannot drive the offline VOD list. Intentional state
  // adjustment on prop change.
  // eslint-disable-next-line no-adjust-state-on-prop-change
  useEffect(() => {
    setChannelIsLive(null);
  }, [selectedTwitchChannel]);

  // Fetch live viewer count for the selected channel every 30s. 30s (vs the
  // previous 15s) cuts Helix query volume in half while still feeling live.
  useEffect(() => {
    if (!selectedTwitchChannel || !twitchAccessToken) {
      setViewerCount(null);
      setChannelIsLive(null);
      return;
    }

    let cancelled = false;
    const fetchViewerCount = async () => {
      try {
        const clientId = import.meta.env.PUBLIC_TWITCH_CLIENT_ID;
        const status = await getStreamStatus(
          twitchAccessToken,
          clientId,
          selectedTwitchChannel,
        );
        if (cancelled) return;
        if (status) {
          setViewerCount(status.viewerCount || 0);
          setChannelIsLive(status.isLive);
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to fetch viewer count:", error);
      }
    };

    fetchViewerCount();
    const interval = setInterval(fetchViewerCount, VIEWER_COUNT_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [selectedTwitchChannel, twitchAccessToken]);

  // Resize-handle drag listener. Attached only while isDragging is true so
  // the global mouseup/mousemove handlers don't churn on every render.
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const container = document.querySelector(
        "[data-app-grid]",
      ) as HTMLElement | null;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const newX = e.clientX - rect.left;
      const newRatio = Math.max(
        VIDEO_RATIO_MIN,
        Math.min(VIDEO_RATIO_MAX, (newX / rect.width) * 100),
      );
      setVideoRatio(newRatio);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging]);

  return {
    videoRatio,
    setVideoRatio,
    isDragging,
    setIsDragging,
    embedRef,
    playerType,
    setPlayerType,
    hlsQualities,
    setHlsQualities,
    selectedHlsQualityIdx,
    setSelectedHlsQualityIdx,
    showHlsQualityMenu,
    setShowHlsQualityMenu,
    viewerCount,
    channelIsLive,
  };
}
