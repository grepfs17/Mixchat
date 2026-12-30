import type { EmoteMap } from "./types";
import { getCachedEmotes, setCachedEmotes } from "./state";
import { authors7tv } from "./7tv";
import { EMOTE_SIZE, fetchWithTimeout, ZERO_WIDTH_FLAG } from "./utils";

const KICK_NATIVE_CACHE_VERSION = "v1";
const KICK_7TV_CACHE_VERSION = "v1";

/** Fetch Kick's own channel + global emotes through Mixchat's server route. */
export async function fetchKickNativeEmotes(slug: string): Promise<EmoteMap> {
  const cacheKey = `emotes_kick_native_${KICK_NATIVE_CACHE_VERSION}_${slug.toLowerCase()}`;
  const cached = await getCachedEmotes(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetchWithTimeout(
      `/api/kick-emotes?slug=${encodeURIComponent(slug)}`,
      10_000,
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const rawMap = data?.emoteMap;
    const emotes: EmoteMap = {};
    if (rawMap && typeof rawMap === "object") {
      for (const [name, url] of Object.entries(rawMap)) {
        if (typeof name === "string" && typeof url === "string" && url) {
          emotes[name] = url;
        }
      }
    }
    await setCachedEmotes(cacheKey, emotes);
    return emotes;
  } catch (error) {
    console.warn("[Kick] Native emotes not loaded", error);
    const stale = await getCachedEmotes(cacheKey, true);
    return stale ?? {};
  }
}

function parse7TVKickEmoteSet(emoteSet: unknown, emotes: EmoteMap): void {
  const set =
    emoteSet && typeof emoteSet === "object"
      ? (emoteSet as { emotes?: unknown })
      : null;
  if (!set || !Array.isArray(set.emotes)) return;
  for (const raw of set.emotes) {
    const emote =
      raw && typeof raw === "object"
        ? (raw as {
            id?: unknown;
            name?: unknown;
            data?: { flags?: unknown; owner?: { display_name?: unknown } };
          })
        : null;
    if (!emote?.id || typeof emote.name !== "string") continue;
    const url = `https://cdn.7tv.app/emote/${String(emote.id)}/${EMOTE_SIZE}x.webp`;
    const flags = Number(emote.data?.flags ?? 0);
    emotes[emote.name] = flags & ZERO_WIDTH_FLAG ? `ZW:${url}` : url;
    const ownerName = emote.data?.owner?.display_name;
    if (typeof ownerName === "string") authors7tv[emote.name] = ownerName;
  }
}

/** Fetch the channel's 7TV emote set via its Kick user ID. */
export async function fetch7TVKickEmotes(
  kickUserId: string,
): Promise<EmoteMap> {
  if (!/^\d+$/.test(kickUserId)) return {};
  const cacheKey = `emotes_7tv_kick_${KICK_7TV_CACHE_VERSION}_${kickUserId}`;
  const cached = await getCachedEmotes(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetchWithTimeout(
      `https://7tv.io/v3/users/kick/${encodeURIComponent(kickUserId)}?t=${Date.now()}`,
    );
    if (!response.ok) return {};
    const data = await response.json();
    const emotes: EmoteMap = {};
    let emoteSet = data?.emote_set;
    const emoteSetId = data?.emote_set_id;
    if (!emoteSet && emoteSetId) {
      try {
        const setRes = await fetchWithTimeout(
          `https://7tv.io/v3/emote-sets/${encodeURIComponent(emoteSetId)}?t=${Date.now()}`,
        );
        if (setRes.ok) emoteSet = await setRes.json();
      } catch {
        /* stale cache falls through */
      }
    }
    parse7TVKickEmoteSet(emoteSet, emotes);
    await setCachedEmotes(cacheKey, emotes, emoteSet?.id, { ...authors7tv });
    return emotes;
  } catch (error) {
    console.warn("[7TV] Kick emotes not loaded", error);
    const stale = await getCachedEmotes(cacheKey, true);
    return stale ?? {};
  }
}
