import type { EmoteMap } from "./types";
import {
  getCachedEmotes,
  getCachedAuthors,
  setCachedEmotes,
  setActiveEmoteSetId,
  setEventSource7tv,
  setReconnect7tvTimer,
  setReconnect7tvDelay,
  activeEmoteSetId,
  eventSource7tv,
  reconnect7tvTimer,
  reconnect7tvDelay,
} from "./state";
import { deleteEmoteCache } from "./emoteStorage";
import { EMOTE_SIZE, fetchWithTimeout, ZERO_WIDTH_FLAG } from "./utils";

/** Accumulated author data for 7TV emotes, populated during fetch. */
export const authors7tv: Record<string, string> = {};

const RECONNECT_7TV_MIN = 5000;
const RECONNECT_7TV_MAX = 300_000;
const GLOBAL_EMOTES_TIMEOUT_MS = 45_000;

export async function fetch7TVGlobalEmotes(
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = "emotes_7tv_global_v2";
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authors7tv, cachedAuthors);
    console.log(
      "Using cached 7TV global emotes, count:",
      Object.keys(cached).length,
    );
    return cached;
  }

  try {
    console.log("Fetching 7TV global emotes from 7tv.io");
    const response = await fetchWithTimeout(
      "https://7tv.io/v3/emote-sets/global",
      GLOBAL_EMOTES_TIMEOUT_MS,
    );
    if (!response.ok) {
      throw new Error(`7TV global emotes request failed: ${response.status}`);
    }
    const data = await response.json();

    const emotes: EmoteMap = {};
    if (Array.isArray(data.emotes)) {
      data.emotes.forEach((emote: any) => {
        const url = `https://cdn.7tv.app/emote/${emote.id}/${EMOTE_SIZE}x.webp`;
        const flags: number = emote.data?.flags ?? 0;
        emotes[emote.name] = flags & ZERO_WIDTH_FLAG ? `ZW:${url}` : url;
        const ownerName = emote.data?.owner?.display_name;
        if (ownerName) authors7tv[emote.name] = ownerName;
      });
    }
    if (Object.keys(emotes).length === 0) {
      throw new Error("7TV global emotes response was empty");
    }
    await setCachedEmotes(cacheKey, emotes, undefined, { ...authors7tv });
    console.log(
      "Fetched 7TV global emotes, count:",
      Object.keys(emotes).length,
    );
    return emotes;
  } catch (error) {
    console.warn("7TV global emotes not loaded", error);
    const stale = await getCachedEmotes(cacheKey, true);
    if (stale) {
      const staleAuthors = await getCachedAuthors(cacheKey, true);
      if (staleAuthors) Object.assign(authors7tv, staleAuthors);
      console.log(
        "Using stale cached 7TV global emotes after fetch failure, count:",
        Object.keys(stale).length,
      );
    }
    return stale ?? {};
  }
}

export async function fetch7TVEmotes(
  channelId: string,
  forceRefresh = false,
): Promise<EmoteMap> {
  const cacheKey = `emotes_7tv_v2_${channelId}`;
  const cached = forceRefresh ? null : await getCachedEmotes(cacheKey);
  if (cached) {
    const cachedAuthors = await getCachedAuthors(cacheKey);
    if (cachedAuthors) Object.assign(authors7tv, cachedAuthors);
    return cached;
  }

  try {
    console.log(`[7TV] Fetching emotes for channelId: ${channelId}`);
    const response = await fetchWithTimeout(
      `https://7tv.io/v3/users/twitch/${channelId}?t=${Date.now()}`,
    );
    if (!response.ok) {
      throw new Error(
        `[7TV] Failed to fetch channel data for ${channelId}: ${response.status}`,
      );
    }
    const data = await response.json();
    console.log(
      `[7TV] Data received for ${channelId}:`,
      data.username,
      data.emote_set?.id,
    );

    const emotes: EmoteMap = {};
    let emoteSet = data.emote_set;
    let emoteSetIdToFetch = data.emote_set_id;

    // Deep fallback: if root fields are null, check user.emote_sets array
    if (!emoteSet && !emoteSetIdToFetch && data.user?.emote_sets?.[0]) {
      emoteSetIdToFetch = data.user.emote_sets[0].id;
      console.log(
        `[7TV] Found emote set ID ${emoteSetIdToFetch} in user.emote_sets`,
      );
    }

    // Fallback: if emote_set is not embedded, fetch it by id separately
    if (!emoteSet && emoteSetIdToFetch) {
      console.log(
        `[7TV] Emote set not embedded for ${channelId}, fetching set ${emoteSetIdToFetch} separately`,
      );
      const setResponse = await fetchWithTimeout(
        `https://7tv.io/v3/emote-sets/${emoteSetIdToFetch}?t=${Date.now()}`,
      );
      if (!setResponse.ok) {
        throw new Error(
          `[7TV] Failed to fetch separate emote set ${emoteSetIdToFetch}: ${setResponse.status}`,
        );
      }
      emoteSet = await setResponse.json();
    }

    if (emoteSet) {
      setActiveEmoteSetId(emoteSet.id);
      console.log(
        `[7TV] Set activeEmoteSetId to ${activeEmoteSetId} for ${channelId}`,
      );
      if (Array.isArray(emoteSet.emotes)) {
        console.log(
          `[7TV] Emote set ${activeEmoteSetId} has ${emoteSet.emotes.length} emotes`,
        );
        emoteSet.emotes.forEach((emote: any) => {
          const url = `https://cdn.7tv.app/emote/${emote.id}/${EMOTE_SIZE}x.webp`;
          const flags: number = emote.data?.flags ?? 0;
          emotes[emote.name] = flags & ZERO_WIDTH_FLAG ? `ZW:${url}` : url;
          const ownerName = emote.data?.owner?.display_name;
          if (ownerName) authors7tv[emote.name] = ownerName;
        });
      }
    } else {
      console.warn(
        `[7TV] Response for ${channelId} has no emote_set available:`,
        Object.keys(data),
      );
    }
    if (Object.keys(emotes).length > 0) {
      await setCachedEmotes(cacheKey, emotes, activeEmoteSetId || undefined, {
        ...authors7tv,
      });
    }
    return emotes;
  } catch (error) {
    console.warn("7TV emotes not loaded", error);
    const stale = await getCachedEmotes(cacheKey, true);
    if (stale) {
      const staleAuthors = await getCachedAuthors(cacheKey, true);
      if (staleAuthors) Object.assign(authors7tv, staleAuthors);
    }
    return stale ?? {};
  }
}

// Subscribe to real-time 7TV emote updates for the active channel.
//
// Internal implementation that opens the EventSource, reconnects on error, and
// returns a cleanup handler. The public API in `index.ts` wraps it with a
// two-argument signature that injects `initializeEmotes` as the callback.
export function subscribeTo7TVChannelUpdates(
  channelId: string,
  channelName: string,
  reinitialize: (channelId: string, channelName: string) => Promise<void>,
  _isReconnect = false,
): () => void {
  if (typeof window === "undefined") return () => {};

  if (!activeEmoteSetId) {
    console.warn(
      `[7TV] Cannot subscribe to updates: activeEmoteSetId is missing for ${channelName} (${channelId}).`,
    );
    return () => {};
  }

  console.log(
    `[7TV] Connecting to EventAPI for emote set: ${activeEmoteSetId} (channel: ${channelName})`,
  );
  if (eventSource7tv) {
    eventSource7tv.close();
  }

  const subscription = encodeURIComponent(
    `emote_set.update<object_id=${activeEmoteSetId}>`,
  );
  const url = `https://events.7tv.io/v3@${subscription}`;

  console.log(
    `[7TV] Connecting to EventAPI for emote set: ${activeEmoteSetId}`,
  );
  const es = new EventSource(url);
  setEventSource7tv(es);

  es.addEventListener("hello", () => {
    console.log("[7TV] EventAPI: Handshake successful (hello received)");
    // Only reset backoff delay on initial connect. On reconnection the delay
    // was already increased by the error handler and must be preserved so
    // exponential backoff actually works.
    if (!_isReconnect) {
      setReconnect7tvDelay(RECONNECT_7TV_MIN);
    }
  });

  es.addEventListener("heartbeat", () => {
    // Heartbeat: no-op, kept to document the EventAPI handshake.
  });

  es.addEventListener("dispatch", async (event: any) => {
    try {
      const data = JSON.parse(event.data);
      // d.type is what identifies the event inside a dispatch
      if (data.type === "emote_set.update") {
        const body = data.body;
        if (!body) return;

        // 7TV v3 ChangeMap structure: pushed/pulled/updated arrays
        const pushed = body.pushed || [];
        const pulled = body.pulled || [];

        const emotesAdded = pushed.flatMap((p: any) =>
          p.key === "emotes" ? [p.value] : [],
        );

        const emotesRemoved = pulled.flatMap((p: any) =>
          p.key === "emotes" ? [p.old_value] : [],
        );

        if (emotesAdded.length > 0 || emotesRemoved.length > 0) {
          console.log(
            `[7TV] Emote set update: ${emotesAdded.length} added, ${emotesRemoved.length} removed`,
          );

          emotesAdded.forEach((v: any) => {
            window.dispatchEvent(
              new CustomEvent("7tv-emote-added", {
                detail: { name: v?.name, id: v?.id },
              }),
            );
          });

          emotesRemoved.forEach((v: any) => {
            window.dispatchEvent(
              new CustomEvent("7tv-emote-removed", {
                detail: { name: v?.name, id: v?.id },
              }),
            );
          });

          await deleteEmoteCache(`emotes_7tv_v2_${channelId}`);
          await reinitialize(channelId, channelName);
        }
      }
    } catch (err) {
      console.error("[7TV] Failed to parse EventAPI message:", err);
    }
  });

  es.onerror = (err) => {
    console.error("[7TV] EventAPI connection error:", err);
    if (eventSource7tv) eventSource7tv.close();
    setReconnect7tvTimer(
      setTimeout(() => {
        setReconnect7tvDelay(
          Math.min(reconnect7tvDelay * 2, RECONNECT_7TV_MAX),
        );
        subscribeTo7TVChannelUpdates(
          channelId,
          channelName,
          reinitialize,
          true,
        );
      }, reconnect7tvDelay),
    );
  };

  return () => {
    if (reconnect7tvTimer) {
      clearTimeout(reconnect7tvTimer);
      setReconnect7tvTimer(null);
    }
    if (eventSource7tv) {
      console.log("[7TV] Disconnecting EventAPI");
      eventSource7tv.close();
      setEventSource7tv(null);
    }
  };
}
