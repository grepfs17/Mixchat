import type { EmoteMap } from "./types";
import { getCachedEmotes, getCachedAuthors, setCachedEmotes } from "./state";
import { EMOTE_SIZE, fetchWithTimeout } from "./utils";

/** Accumulated author data for FFZ emotes, populated during fetch. */
export const authorsFfz: Record<string, string> = {};

async function getStaleFfzEmotes(cacheKey: string): Promise<EmoteMap> {
  const stale = await getCachedEmotes(cacheKey, true);
  if (stale) {
    const staleAuthors = await getCachedAuthors(cacheKey, true);
    if (staleAuthors) Object.assign(authorsFfz, staleAuthors);
  }
  return stale ?? {};
}

export async function fetchFFZGlobalEmotes(
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = "emotes_ffz_global_v2";
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authorsFfz, cachedAuthors);
    return cached;
  }

  try {
    const response = await fetchWithTimeout(
      "https://api.frankerfacez.com/v1/set/global",
    );
    if (!response.ok) {
      throw new Error(`FFZ global emotes request failed: ${response.status}`);
    }
    const data = await response.json();

    const emotes: EmoteMap = {};
    if (data.sets) {
      Object.values(data.sets).forEach((set: any) => {
        if (Array.isArray(set.emoticons)) {
          set.emoticons.forEach((emote: any) => {
            // Modifier emotes (ffzX, ffzW, ffzCursed, …) are effect words, not
            // renderable emotes. They are handled by the parser in modifiers.ts.
            if (emote.modifier) return;
            emotes[emote.name] =
              `https://cdn.frankerfacez.com/emote/${emote.id}/${EMOTE_SIZE}`;
            const ownerName = emote.owner?.display_name;
            if (ownerName) authorsFfz[emote.name] = ownerName;
          });
        }
      });
    }
    if (Object.keys(emotes).length === 0) {
      return getStaleFfzEmotes(cacheKey);
    }
    await setCachedEmotes(cacheKey, emotes, undefined, { ...authorsFfz });
    return emotes;
  } catch (error) {
    console.warn("FFZ global emotes not loaded", error);
    return getStaleFfzEmotes(cacheKey);
  }
}

export async function fetchFFZEmotes(
  channelName: string,
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = `emotes_ffz_v2_${channelName}`;
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authorsFfz, cachedAuthors);
    return cached;
  }

  try {
    const response = await fetchWithTimeout(
      `https://api.frankerfacez.com/v1/room/${channelName}`,
    );
    if (!response.ok) {
      throw new Error(`FFZ emotes request failed: ${response.status}`);
    }
    const data = await response.json();

    const emotes: EmoteMap = {};
    if (data.sets) {
      const setId = data.room?.set;
      if (data.sets[setId] && Array.isArray(data.sets[setId].emoticons)) {
        data.sets[setId].emoticons.forEach((emote: any) => {
          if (emote.modifier) return;
          emotes[emote.name] =
            `https://cdn.frankerfacez.com/emote/${emote.id}/${EMOTE_SIZE}`;
        });
      }
    }
    if (Object.keys(emotes).length > 0) {
      await setCachedEmotes(cacheKey, emotes, undefined, { ...authorsFfz });
    }
    return emotes;
  } catch (error) {
    console.warn("FFZ emotes not loaded", error);
    return getStaleFfzEmotes(cacheKey);
  }
}
