import { useCallback, useMemo, useState } from "react";
import {
  getTikTokLinkForChannel,
  getTikTokLinks,
} from "../../lib/tiktokLinks";
import { IS_TWITCH_ONLY } from "../../lib/constants";

export type UseTikTokLinkOptions = {
  selectedTwitchChannel: string;
};

export type UseTikTokLinkResult = {
  linkedTikTokUsername: string | null;
  linkedTikTokChannelIds: string[];
  notifyTikTokLinksChanged: () => void;
};

/**
 * Resolves the TikTok username linked to the selected Twitch channel.
 */
export function useTikTokLink(
  options: UseTikTokLinkOptions,
): UseTikTokLinkResult {
  const { selectedTwitchChannel } = options;
  const [ttLinksVersion, setTtLinksVersion] = useState(0);

  const linkedTikTokUsername = useMemo(() => {
    if (!selectedTwitchChannel || IS_TWITCH_ONLY) return null;
    return getTikTokLinkForChannel(selectedTwitchChannel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTwitchChannel, ttLinksVersion]);

  const linkedTikTokChannelIds = useMemo(
    () =>
      IS_TWITCH_ONLY
        ? []
        : getTikTokLinks()
            .flatMap((l) =>
              l.active !== false ? [l.twitchChannelId] : [],
            ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ttLinksVersion],
  );

  const notifyTikTokLinksChanged = useCallback(() => {
    setTtLinksVersion((v) => v + 1);
  }, []);

  return {
    linkedTikTokUsername,
    linkedTikTokChannelIds,
    notifyTikTokLinksChanged,
  };
}
