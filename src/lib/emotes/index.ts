import {
  bumpEmoteMapVersion,
  notifyEmotesReloaded,
  setEmotesKick,
  setEmotes7tv,
  setEmotesBttv,
  setEmotesFfz,
  setEmotesTwitch,
  setEmotesTwitchGlobal,
  setEmotesTwitchByChannel,
  setEmoteAuthors,
  setLastUserId,
  lastUserId,
  emotesKick,
  emotesTwitch,
} from "./state";
import { fetch7TVGlobalEmotes, fetch7TVEmotes, authors7tv } from "./7tv";
import { fetchBTTVGlobalEmotes, fetchBTTVEmotes, authorsBttv } from "./bttv";
import { fetchFFZGlobalEmotes, fetchFFZEmotes, authorsFfz } from "./ffz";
import { fetch7TVKickEmotes, fetchKickNativeEmotes } from "./kick";
import { getKickChannelInfo } from "../kickClient";
import {
  fetchTwitchGlobalEmotes,
  fetchTwitchChannelEmotes,
  fetchUserEmotesByChannel,
} from "./twitch";
import { subscribeTo7TVChannelUpdates } from "./7tv";
import { migrateEmoteCachesFromLocalStorage } from "./emoteStorage";

export type { EmotesBySource } from "./types";

export { parseMessageWithEmotes, parseKickMessageContent } from "./parser";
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

/**
 * Initialize emotes for a given channel.
 *
 * Each provider is fetched and applied independently, so a slow or failing API
 * cannot block the others. As each source resolves, its map updates and
 * `emotes-reloaded` fires so the UI refreshes. The promise still waits for
 * every source to settle so callers can clear their loading indicator.
 */
export async function initializeEmotes(
  channelId: string,
  channelName: string,
  userId?: string,
  kickSlug?: string,
): Promise<void> {
  await migrateEmoteCachesFromLocalStorage();

  const kickPayload = kickSlug
    ? getKickChannelInfo(kickSlug)
        .then(async (channel) => {
          const [kick7tv, native] = await Promise.all([
            fetch7TVKickEmotes(String(channel.userId)).catch(() => ({})),
            fetchKickNativeEmotes(kickSlug).catch(() => ({})),
          ]);
          return { emotes7tv: kick7tv, native };
        })
        .catch(() => ({
          emotes7tv: {} as Record<string, string>,
          native: {} as Record<string, string>,
        }))
    : Promise.resolve({
        emotes7tv: {} as Record<string, string>,
        native: {} as Record<string, string>,
      });

  const stv7 = Promise.all([
    fetch7TVGlobalEmotes(),
    fetch7TVEmotes(channelId),
    kickPayload.then((k) => k.emotes7tv),
  ]).then(([g, c, k]) => {
    setEmotes7tv({ ...g, ...c, ...k });
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const kickNative = kickPayload.then(({ native }) => {
    const hasNew = Object.keys(native).length > 0;
    const hasOld = Object.keys(emotesKick).length > 0;
    if (!hasNew && !hasOld) return;
    setEmotesKick(native);
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const bttv = Promise.all([
    fetchBTTVGlobalEmotes(),
    fetchBTTVEmotes(channelId),
  ]).then(([g, c]) => {
    setEmotesBttv({ ...g, ...c });
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const ffz = Promise.all([
    fetchFFZGlobalEmotes(),
    fetchFFZEmotes(channelName),
  ]).then(([g, c]) => {
    setEmotesFfz({ ...g, ...c });
    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  const twitch = Promise.all([
    fetchTwitchGlobalEmotes(),
    fetchTwitchChannelEmotes(channelId),
  ]).then(async ([g, c]) => {
    setEmotesTwitchGlobal(g);
    setEmotesTwitch({ ...g, ...c });

    const effectiveUserId = userId || lastUserId;
    if (effectiveUserId) {
      setLastUserId(effectiveUserId);
      const channelGroups = await fetchUserEmotesByChannel(effectiveUserId);
      setEmotesTwitchByChannel(channelGroups);
      for (const group of channelGroups) {
        Object.assign(emotesTwitch, group.emotes);
      }
    } else {
      setEmotesTwitchByChannel([]);
    }

    bumpEmoteMapVersion();
    notifyEmotesReloaded();
  });

  await Promise.allSettled([stv7, bttv, ffz, twitch, kickNative]);

  setEmoteAuthors({
    ...authors7tv,
    ...authorsBttv,
    ...authorsFfz,
  });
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
