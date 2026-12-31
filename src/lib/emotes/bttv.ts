import type { EmoteMap } from "./types";
import { getCachedEmotes, getCachedAuthors, setCachedEmotes } from "./state";
import { EMOTE_SIZE, fetchWithTimeout } from "./utils";

/** Accumulated author data for BTTV emotes, populated during fetch. */
export const authorsBttv: Record<string, string> = {};

async function getStaleBttvEmotes(cacheKey: string): Promise<EmoteMap> {
  const stale = await getCachedEmotes(cacheKey, true);
  if (stale) {
    const staleAuthors = await getCachedAuthors(cacheKey, true);
    if (staleAuthors) Object.assign(authorsBttv, staleAuthors);
  }
  return stale ?? {};
}

export async function fetchBTTVGlobalEmotes(
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = "emotes_bttv_global";
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authorsBttv, cachedAuthors);
    return cached;
  }

  try {
    const response = await fetchWithTimeout(
      "https://api.betterttv.net/3/cached/emotes/global",
    );
    if (!response.ok) {
      throw new Error(`BTTV global emotes request failed: ${response.status}`);
    }
    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("BTTV global emotes response was invalid");
    }

    const emotes: EmoteMap = {};
    data.forEach((emote: any) => {
      emotes[emote.code] =
        `https://cdn.betterttv.net/emote/${emote.id}/${EMOTE_SIZE}x.webp`;
    });
    if (Object.keys(emotes).length === 0) {
      return getStaleBttvEmotes(cacheKey);
    }

    await setCachedEmotes(cacheKey, emotes, undefined, { ...authorsBttv });
    return emotes;
  } catch (error) {
    console.warn("BTTV global emotes not loaded", error);
    return getStaleBttvEmotes(cacheKey);
  }
}

export async function fetchBTTVEmotes(
  channelId: string,
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = `emotes_bttv_${channelId}`;
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authorsBttv, cachedAuthors);
    return cached;
  }

  try {
    const response = await fetchWithTimeout(
      `https://api.betterttv.net/3/cached/users/twitch/${channelId}`,
    );
    if (!response.ok) {
      throw new Error(`BTTV emotes request failed: ${response.status}`);
    }
    const data = await response.json();

    const emotes: EmoteMap = {};
    if (Array.isArray(data.channelEmotes)) {
      data.channelEmotes.forEach((emote: any) => {
        emotes[emote.code] =
          `https://cdn.betterttv.net/emote/${emote.id}/${EMOTE_SIZE}x.webp`;
      });
    }

    if (Array.isArray(data.sharedEmotes)) {
      data.sharedEmotes.forEach((emote: any) => {
        emotes[emote.code] =
          `https://cdn.betterttv.net/emote/${emote.id}/${EMOTE_SIZE}x.webp`;
        const authorName = emote.user?.displayName;
        if (authorName) authorsBttv[emote.code] = authorName;
      });
    }

    if (Object.keys(emotes).length > 0) {
      await setCachedEmotes(cacheKey, emotes, undefined, { ...authorsBttv });
    }
    return emotes;
  } catch (error) {
    console.warn("BTTV emotes not loaded", error);
    return getStaleBttvEmotes(cacheKey);
  }
}
