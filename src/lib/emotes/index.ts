import {
  bumpEmoteMapVersion,
  notifyEmotesReloaded,
  setEmotes7tv,
  setEmotesBttv,
  setEmotesFfz,
  setEmotesTwitch,
  setEmotesTwitchGlobal,
  setEmotesTwitchByChannel,
  setEmoteAuthors,
  setLastUserId,
  lastUserId,
  emotes7tv,
  emotesBttv,
  emotesFfz,
  emotesTwitch,
  emotesTwitchGlobal,
  emotesTwitchByChannel,
  CACHE_DURATION,
} from "./state";
import type { EmoteMap } from "./types";
import { fetch7TVGlobalEmotes, fetch7TVEmotes, authors7tv } from "./7tv";
import { fetchBTTVGlobalEmotes, fetchBTTVEmotes, authorsBttv } from "./bttv";
import { fetchFFZGlobalEmotes, fetchFFZEmotes, authorsFfz } from "./ffz";
import {
  fetchTwitchGlobalEmotes,
  fetchTwitchChannelEmotes,
  fetchUserEmotesByChannel,
} from "./twitch";
import { subscribeTo7TVChannelUpdates } from "./7tv";
import {
  migrateEmoteCachesFromLocalStorage,
  pruneExpiredEmoteCaches,
} from "./emoteStorage";

export type { EmotesBySource } from "./types";

export { parseMessageWithEmotes } from "./parser";
export { applyMentionColors } from "./parser";
export { tokenizeThirdPartyEmotesForYoutube } from "./parser";
export type { YoutubeEmoteToken } from "./parser";

export {
  describeEffects,
  normalizeEffects,
  isFfzEffectWord,
} from "./modifiers";
export type { EmoteEffect } from "./modifiers";

export { getEmoteUsage } from "./usage";

export {
  searchEmotes,
  recordEmoteUsageFromText,
  getDisabledEmotes,
  getDisabledEmoteChannels,
  isEmoteChannelDisabled,
  toggleDisableEmote,
  toggleDisableEmoteChannel,
  getEmoteAliases,
  addEmoteAlias,
  removeEmoteAlias,
  getAllEmotesOrganized,
} from "./search";

export { clearEmoteCacheStorage } from "./state";

export {
  emoteMapVersion,
  setEmotes7tv,
  setEmotesBttv,
  setEmotesFfz,
  setEmoteAuthors,
  bumpEmoteMapVersion,
  notifyEmotesReloaded,
} from "./state";

export { useEmoteMapVersion, useDisabledEmotes } from "./hooks";

let emoteInitGeneration = 0;

function shouldApplyEmoteMap(next: EmoteMap, current: EmoteMap): boolean {
  return Object.keys(next).length > 0 || Object.keys(current).length === 0;
}

export interface InitializeEmotesOptions {
  forceRefresh?: boolean;
}

/**
 * Initialize emotes for a given channel.
 *
 * Each provider is fetched and applied independently, so a slow or failing API
 * cannot block the others. As each source resolves, its map updates and
 * `emotes-reloaded` fires so the UI refreshes. The promise still waits for
 * every source to settle so callers can clear their loading indicator.
 *
 * A failed or empty result never replaces an already populated provider map.
 * When `forceRefresh` is set, fetchers bypass the fresh cache read but still
 * fall back to cached data if the network request fails.
 */
export async function initializeEmotes(
  channelId: string,
  channelName: string,
  userId?: string,
  options?: InitializeEmotesOptions,
): Promise<void> {
  const generation = ++emoteInitGeneration;
  const forceRefresh = options?.forceRefresh ?? false;
  const isCurrent = () => generation === emoteInitGeneration;

  await migrateEmoteCachesFromLocalStorage();
  if (!isCurrent()) return;

  const stv7 = Promise.all([
    fetch7TVGlobalEmotes(forceRefresh),
    fetch7TVEmotes(channelId, forceRefresh),
  ]).then(([g, c]) => {
    if (!isCurrent()) return;
    const next = { ...g, ...c };
    if (!shouldApplyEmoteMap(next, emotes7tv)) return;
    setEmotes7tv(next);
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const bttv = Promise.all([
    fetchBTTVGlobalEmotes(forceRefresh),
    fetchBTTVEmotes(channelId, forceRefresh),
  ]).then(([g, c]) => {
    if (!isCurrent()) return;
    const next = { ...g, ...c };
    if (!shouldApplyEmoteMap(next, emotesBttv)) return;
    setEmotesBttv(next);
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const ffz = Promise.all([
    fetchFFZGlobalEmotes(forceRefresh),
    fetchFFZEmotes(channelName, forceRefresh),
  ]).then(([g, c]) => {
    if (!isCurrent()) return;
    const next = { ...g, ...c };
    if (!shouldApplyEmoteMap(next, emotesFfz)) return;
    setEmotesFfz(next);
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const twitch = Promise.all([
    fetchTwitchGlobalEmotes(forceRefresh),
    fetchTwitchChannelEmotes(channelId, forceRefresh),
  ]).then(async ([g, c]) => {
    if (!isCurrent()) return;
    const baseEmpty =
      Object.keys(g).length === 0 && Object.keys(c).length === 0;
    let applied = false;

    if (shouldApplyEmoteMap(g, emotesTwitchGlobal)) {
      setEmotesTwitchGlobal(g);
      applied = true;
    }

    const twitchMap = { ...g, ...c };
    const effectiveUserId = userId || lastUserId;
    if (effectiveUserId) {
      setLastUserId(effectiveUserId);
      const channelGroups = await fetchUserEmotesByChannel(
        effectiveUserId,
        forceRefresh,
      );
      if (!isCurrent()) return;
      if (channelGroups !== null) {
        setEmotesTwitchByChannel(channelGroups);
        applied = true;
        for (const group of channelGroups) {
          Object.assign(twitchMap, group.emotes);
        }
      } else if (!baseEmpty) {
        // Keep the previously loaded user emote groups if only their fetch failed.
        for (const group of emotesTwitchByChannel) {
          Object.assign(twitchMap, group.emotes);
        }
      }
    } else {
      setEmotesTwitchByChannel([]);
      applied = true;
    }

    if (shouldApplyEmoteMap(twitchMap, emotesTwitch)) {
      setEmotesTwitch(twitchMap);
      applied = true;
    }

    if (!applied) return;
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  await Promise.allSettled([stv7, bttv, ffz, twitch]);

  if (isCurrent()) {
    setEmoteAuthors({
      ...authors7tv,
      ...authorsBttv,
      ...authorsFfz,
    });
  }
  // Prune after fetching so expired records can still serve as failure fallbacks.
  await pruneExpiredEmoteCaches(CACHE_DURATION);
}

// Re-export 7TV real-time subscription with a fixed two-argument signature.
// This wrapper injects `initializeEmotes` as the reinitialize callback so
// consumers don't have to thread it through themselves.
export function subscribeTo7TVUpdates(
  channelId: string,
  channelName: string,
): () => void {
  return subscribeTo7TVChannelUpdates(channelId, channelName, initializeEmotes);
}
