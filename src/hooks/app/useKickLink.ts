import { useCallback, useMemo, useState } from "react";
import { getKickLinkForChannel, getKickLinks } from "../../lib/kickLinks";
import { IS_TWITCH_ONLY } from "../../lib/constants";

export type UseKickLinkOptions = {
  selectedTwitchChannel: string;
};

export type UseKickLinkResult = {
  linkedKickSlug: string | null;
  linkedKickChannelIds: string[];
  notifyKickLinksChanged: () => void;
};

/**
 * Resolves the Kick channel slug linked to the selected Twitch channel.
 */
export function useKickLink(options: UseKickLinkOptions): UseKickLinkResult {
  const { selectedTwitchChannel } = options;
  const [kickLinksVersion, setKickLinksVersion] = useState(0);

  const linkedKickSlug = useMemo(() => {
    if (!selectedTwitchChannel || IS_TWITCH_ONLY) return null;
    return getKickLinkForChannel(selectedTwitchChannel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTwitchChannel, kickLinksVersion]);

  const linkedKickChannelIds = useMemo(
    () =>
      IS_TWITCH_ONLY
        ? []
        : getKickLinks().flatMap((l) =>
            l.active !== false ? [l.twitchChannelId] : [],
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kickLinksVersion],
  );

  const notifyKickLinksChanged = useCallback(() => {
    setKickLinksVersion((v) => v + 1);
  }, []);

  return {
    linkedKickSlug,
    linkedKickChannelIds,
    notifyKickLinksChanged,
  };
}
