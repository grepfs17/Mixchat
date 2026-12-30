import { useCallback, useEffect, useState } from "react";
import type { KickChannelInfo } from "../../lib/kick";
import {
  clearKickChannelCache,
  getKickChannelInfo,
} from "../../lib/kickClient";

export interface UseKickChannelResult {
  kickChannel: KickChannelInfo | null;
  kickChannelLoading: boolean;
  kickChannelError: string | null;
  retryKickChannel: () => void;
}

/**
 * Resolves the linked Kick channel metadata for the current Twitch channel.
 * Cached briefly in the client helper so the emote loader, moderation hook,
 * and chat connection share one fetch.
 */
export function useKickChannel(
  slug: string | null | undefined,
): UseKickChannelResult {
  const [state, setState] = useState<{
    slug: string | null;
    channel: KickChannelInfo | null;
    loading: boolean;
    error: string | null;
  }>({
    slug: slug ?? null,
    channel: null,
    loading: Boolean(slug),
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!slug) {
      setState({
        slug: null,
        channel: null,
        loading: false,
        error: null,
      });
      return;
    }
    let cancelled = false;
    setState((prev) => ({
      slug,
      channel: prev.slug === slug ? prev.channel : null,
      loading: true,
      error: null,
    }));
    getKickChannelInfo(slug)
      .then((channel) => {
        if (cancelled) return;
        setState({ slug, channel, loading: false, error: null });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({
          slug,
          channel: null,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to load Kick channel",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, reloadKey]);

  const retryKickChannel = useCallback(() => {
    if (!slug) return;
    clearKickChannelCache(slug);
    setReloadKey((key) => key + 1);
  }, [slug]);

  if ((slug ?? null) !== state.slug) {
    return {
      kickChannel: null,
      kickChannelLoading: Boolean(slug),
      kickChannelError: null,
      retryKickChannel,
    };
  }

  return {
    kickChannel: state.channel,
    kickChannelLoading: state.loading,
    kickChannelError: state.error,
    retryKickChannel,
  };
}
