/**
 * Helpers for matching a live stream note to its Twitch VOD.
 *
 * Twitch only exposes the archive id after the broadcast ends, so live notes
 * start with `vodId: null`. The notes UI resolves them by looking up the
 * channel's latest archives and picking the one closest to the stream start.
 *
 * For archives, Helix `created_at` is effectively the recording start, not the
 * publish/end time. It can lag the real stream start by a few minutes, hence
 * the tolerance below.
 */

export const VOD_MATCH_TOLERANCE_MS = 30 * 60_000;

export interface TwitchVideoSummary {
  id?: string;
  createdAt?: string;
}

export function findClosestVodId(
  videos: TwitchVideoSummary[],
  streamStartMs: number,
): string | null {
  let bestId: string | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const video of videos) {
    if (!video.id || !video.createdAt) continue;
    const createdAt = Date.parse(video.createdAt);
    if (!Number.isFinite(createdAt)) continue;
    const diff = Math.abs(createdAt - streamStartMs);
    if (diff > VOD_MATCH_TOLERANCE_MS || diff >= bestDiff) continue;
    bestId = video.id;
    bestDiff = diff;
  }

  return bestId;
}
