/**
 * Types and pure helpers for the viewer stream-notes feature.
 *
 * A note is stamped with the elapsed stream time at the moment it was written,
 * the same value the chat header uptime display shows. Each note stores the
 * anchor used for that calculation so older notes keep their original elapsed
 * time after the stream ends.
 */

export const MAX_NOTES_PER_CHANNEL = 500;
export const MAX_NOTE_LENGTH = 1000;
export const MAX_STREAM_TITLE_LENGTH = 300;

export interface StreamNote {
  id: string;
  channel: string;
  text: string;
  /** Whether this note shows an elapsed-time timestamp. */
  hasTimestamp: boolean;
  /** Epoch ms when the note was written. */
  timestampMs: number;
  /** Epoch ms this note's elapsed time is measured from. */
  anchorMs: number;
  /** Stream start this note belongs to, or null when written offline. */
  streamStartMs: number | null;
  /** Twitch VOD this note belongs to, set when written during VOD playback. */
  vodId: string | null;
  /** Playhead position in the VOD when the note was written, in ms. */
  vodOffsetMs: number | null;
  /** YouTube live video linked to the channel when the note was written. */
  youtubeVideoId: string | null;
  /** Epoch ms when the linked YouTube stream started. */
  youtubeStartMs: number | null;
  /** Stream or VOD title captured with the note. */
  streamTitle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StreamScope {
  channel: string;
  vodId: string | null;
  streamStartMs: number | null;
  anchorMs: number;
}

/**
 * Page-load anchor for notes written while no live stream is known, so they
 * still get a monotonic "session" elapsed time instead of failing.
 */
const PAGE_LOAD_MS =
  typeof performance !== "undefined" &&
  typeof performance.timeOrigin === "number"
    ? performance.timeOrigin
    : Date.now();

export function noteAnchorMs(
  streamStartedAt?: Date | null,
): number {
  return streamStartedAt ? streamStartedAt.getTime() : PAGE_LOAD_MS;
}

export function noteStreamStartMs(
  streamStartedAt?: Date | null,
): number | null {
  return streamStartedAt ? streamStartedAt.getTime() : null;
}

/** Mirrors the chat header `.uptime-display` formatting. */
export function formatElapsed(ms: number): string {
  const diffSec = Math.max(0, Math.floor(ms / 1000));
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffDay > 0) return `${diffDay}d ${diffHour % 24}h ${diffMin % 60}m`;
  if (diffHour > 0) return `${diffHour}h ${diffMin % 60}m ${diffSec % 60}s`;
  if (diffMin > 0) return `${diffMin}m ${diffSec % 60}s`;
  return `${diffSec}s`;
}

export function elapsedFor(note: StreamNote): number {
  if (note.vodOffsetMs !== null) return Math.max(0, note.vodOffsetMs);
  return Math.max(0, note.timestampMs - note.anchorMs);
}

/**
 * Stable identity for the stream a note belongs to. Notes written during VOD
 * playback group by VOD id, live notes by stream start, and offline notes by
 * the page session they were written in.
 */
export function streamScopeKey(scope: StreamScope): string {
  const channel = scope.channel.toLowerCase();
  if (scope.vodId) return `${channel}:vod:${scope.vodId}`;
  if (scope.streamStartMs !== null) {
    return `${channel}:stream:${scope.streamStartMs}`;
  }
  return `${channel}:session:${scope.anchorMs}`;
}

export function noteStreamKey(note: StreamNote): string {
  return streamScopeKey(note);
}

function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function noteStreamLabel(
  note: Pick<StreamNote, "streamStartMs" | "vodId" | "streamTitle" | "timestampMs">,
): string {
  if (note.vodId && note.streamStartMs === null) {
    return note.streamTitle || `VOD ${note.vodId}`;
  }
  if (note.streamStartMs === null) {
    return `Session · ${formatShortDate(note.timestampMs)}`;
  }
  const date = formatShortDate(note.streamStartMs);
  return note.streamTitle ? `${note.streamTitle} · ${date}` : `Stream · ${date}`;
}

/**
 * Link to the note's VOD. Exact when the VOD id is known, otherwise falls back
 * to the channel's VOD list for live notes. Offline notes have no VOD.
 */
export function noteVodUrl(
  note: Pick<StreamNote, "channel" | "vodId" | "streamStartMs">,
): string | null {
  if (note.vodId) {
    return `https://www.twitch.tv/videos/${encodeURIComponent(note.vodId)}`;
  }
  if (note.streamStartMs === null || !note.channel) return null;
  return `https://www.twitch.tv/${encodeURIComponent(note.channel)}/videos`;
}

/** Twitch VOD time parameter, e.g. `1h2m3s` or `65s`. */
export function formatVodTimeParam(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join("");
}

/**
 * Parses `1h2m3s` back into milliseconds, or null when malformed. Bare digits
 * (`t=65`, the common Twitch/YouTube spelling) are treated as seconds.
 */
export function parseVodTimeParam(
  value: string | null | undefined,
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(trimmed);
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  if (!hours && !minutes && !seconds) return null;
  const totalSeconds =
    Number(hours ?? 0) * 3600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0);
  return Number.isFinite(totalSeconds) ? totalSeconds * 1000 : null;
}

/** Playhead offset inside the note's VOD, or null when the VOD is unknown. */
export function noteVodOffsetMs(
  note: Pick<
    StreamNote,
    "vodId" | "vodOffsetMs" | "timestampMs" | "anchorMs"
  >,
): number | null {
  if (!note.vodId) return null;
  return Math.max(
    0,
    note.vodOffsetMs ?? Math.max(0, note.timestampMs - note.anchorMs),
  );
}

/**
 * VOD link that jumps to the note's moment. Falls back to the plain VOD (or
 * channel VOD list) when the note has no playhead offset.
 */
export function noteVodTimeUrl(
  note: Pick<
    StreamNote,
    | "channel"
    | "vodId"
    | "streamStartMs"
    | "vodOffsetMs"
    | "timestampMs"
    | "anchorMs"
  >,
): string | null {
  const base = noteVodUrl(note);
  if (!base) return null;
  const offsetMs = noteVodOffsetMs(note);
  return offsetMs === null ? base : `${base}?t=${formatVodTimeParam(offsetMs)}`;
}

/** Mixchat route that opens a channel, optionally at a specific VOD. */
export function mixchatChannelVodUrl(
  channel: string,
  vodId: string | null,
): string {
  const base = `/channel/${encodeURIComponent(channel)}`;
  if (!vodId) return `${base}?archive=1`;
  return `${base}?vod=${encodeURIComponent(vodId)}`;
}

/**
 * In-app link that opens the note's VOD at its moment in Mixchat's archive
 * player. Notes without a VOD id open the channel's VOD list instead.
 */
export function noteMixchatVodUrl(
  note: Pick<
    StreamNote,
    | "channel"
    | "vodId"
    | "streamStartMs"
    | "vodOffsetMs"
    | "timestampMs"
    | "anchorMs"
  >,
): string | null {
  if (!note.channel) return null;
  if (!note.vodId) {
    return note.streamStartMs === null
      ? null
      : mixchatChannelVodUrl(note.channel, null);
  }
  const params = new URLSearchParams({ vod: note.vodId });
  const offsetMs = noteVodOffsetMs(note);
  if (offsetMs !== null) params.set("t", formatVodTimeParam(offsetMs));
  return `/channel/${encodeURIComponent(note.channel)}?${params.toString()}`;
}

export interface MixchatVodDeepLink {
  channel: string;
  vodId: string | null;
  offsetMs: number | null;
}

/** Parses `/channel/<login>?vod=<id>&t=<time>` (or `?archive=1`). */
export function parseMixchatVodDeepLink(
  pathname: string,
  search: string,
): MixchatVodDeepLink | null {
  const match = /^\/channel\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  const params = new URLSearchParams(search);
  const vodId = params.get("vod")?.trim() || null;
  const archive = params.get("archive") === "1";
  if (!vodId && !archive) return null;
  let channel = match[1];
  try {
    channel = decodeURIComponent(channel);
  } catch {
    // Keep the raw segment when it is not valid percent-encoding.
  }
  return {
    channel,
    vodId,
    offsetMs: vodId ? parseVodTimeParam(params.get("t")) : null,
  };
}

/** YouTube `t` parameter. YouTube accepts plain seconds. */
export function formatYoutubeTimeParam(ms: number): string {
  return `${Math.max(0, Math.floor(ms / 1000))}s`;
}

export function youtubeVideoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

/** Elapsed time inside the linked YouTube stream, or null when unknown. */
export function youtubeElapsedFor(
  note: Pick<StreamNote, "youtubeStartMs" | "timestampMs">,
): number | null {
  if (note.youtubeStartMs === null) return null;
  return Math.max(0, note.timestampMs - note.youtubeStartMs);
}

/**
 * YouTube link that jumps to the note's moment. Uses the linked video's own
 * start time, so a YouTube stream that started later than Twitch still lands
 * on the right moment.
 */
export function noteYoutubeUrl(
  note: Pick<
    StreamNote,
    "youtubeVideoId" | "youtubeStartMs" | "timestampMs"
  >,
): string | null {
  if (!note.youtubeVideoId || note.youtubeStartMs === null) return null;
  const offsetMs = Math.max(0, note.timestampMs - note.youtubeStartMs);
  return `${youtubeVideoUrl(note.youtubeVideoId)}&t=${formatYoutubeTimeParam(
    offsetMs,
  )}`;
}

function genId(): string {
  if (
    typeof globalThis !== "undefined" &&
    typeof globalThis.crypto?.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeNoteId(): string {
  return genId();
}

export function createNote(input: {
  channel: string;
  text: string;
  streamStartedAt?: Date | null;
  withTimestamp?: boolean;
  vodId?: string | null;
  vodOffsetMs?: number | null;
  youtubeVideoId?: string | null;
  youtubeStartMs?: number | null;
  streamTitle?: string | null;
}): StreamNote | null {
  const text = input.text.trim();
  if (!input.channel || !text) return null;
  const timestampMs = Date.now();
  const vodId = input.vodId?.trim() || null;
  // VOD notes use the playhead offset, so the live stream start must not leak
  // into their identity or elapsed time.
  const streamStartedAt = vodId ? null : input.streamStartedAt;
  const vodOffsetMs =
    vodId &&
    typeof input.vodOffsetMs === "number" &&
    Number.isFinite(input.vodOffsetMs)
      ? Math.max(0, Math.round(input.vodOffsetMs))
      : null;
  const youtubeVideoId = vodId ? null : input.youtubeVideoId?.trim() || null;
  const youtubeStartMs =
    youtubeVideoId &&
    typeof input.youtubeStartMs === "number" &&
    Number.isFinite(input.youtubeStartMs)
      ? Math.round(input.youtubeStartMs)
      : null;
  return {
    id: makeNoteId(),
    channel: input.channel,
    text: text.slice(0, MAX_NOTE_LENGTH),
    hasTimestamp:
      input.withTimestamp !== false && (!vodId || vodOffsetMs !== null),
    timestampMs,
    anchorMs: noteAnchorMs(streamStartedAt),
    streamStartMs: noteStreamStartMs(streamStartedAt),
    vodId,
    vodOffsetMs,
    youtubeVideoId,
    youtubeStartMs,
    streamTitle:
      input.streamTitle?.trim().slice(0, MAX_STREAM_TITLE_LENGTH) || null,
    createdAt: new Date(timestampMs).toISOString(),
    updatedAt: new Date(timestampMs).toISOString(),
  };
}

export function isValidNote(value: unknown): value is StreamNote {
  if (!value || typeof value !== "object") return false;
  const note = value as Partial<StreamNote>;
  return (
    typeof note.id === "string" &&
    note.id.length > 0 &&
    typeof note.channel === "string" &&
    typeof note.text === "string" &&
    (note.hasTimestamp === undefined ||
      typeof note.hasTimestamp === "boolean") &&
    typeof note.timestampMs === "number" &&
    Number.isFinite(note.timestampMs) &&
    typeof note.anchorMs === "number" &&
    Number.isFinite(note.anchorMs) &&
    (note.streamStartMs === null ||
      (typeof note.streamStartMs === "number" &&
        Number.isFinite(note.streamStartMs))) &&
    (note.vodId === undefined ||
      note.vodId === null ||
      typeof note.vodId === "string") &&
    (note.vodOffsetMs === undefined ||
      note.vodOffsetMs === null ||
      (typeof note.vodOffsetMs === "number" &&
        Number.isFinite(note.vodOffsetMs))) &&
    (note.youtubeVideoId === undefined ||
      note.youtubeVideoId === null ||
      typeof note.youtubeVideoId === "string") &&
    (note.youtubeStartMs === undefined ||
      note.youtubeStartMs === null ||
      (typeof note.youtubeStartMs === "number" &&
        Number.isFinite(note.youtubeStartMs))) &&
    (note.streamTitle === undefined ||
      note.streamTitle === null ||
      typeof note.streamTitle === "string") &&
    typeof note.createdAt === "string" &&
    typeof note.updatedAt === "string"
  );
}

/** Rebuild a stored note from validated fields, dropping unknown properties. */
export function normalizeNote(value: unknown): StreamNote | null {
  if (!isValidNote(value)) return null;
  return {
    id: value.id,
    channel: value.channel,
    text: value.text.slice(0, MAX_NOTE_LENGTH),
    hasTimestamp: value.hasTimestamp !== false,
    timestampMs: value.timestampMs,
    anchorMs: value.anchorMs,
    streamStartMs: value.streamStartMs,
    vodId: typeof value.vodId === "string" && value.vodId ? value.vodId : null,
    vodOffsetMs:
      typeof value.vodOffsetMs === "number" && Number.isFinite(value.vodOffsetMs)
        ? Math.max(0, Math.round(value.vodOffsetMs))
        : null,
    youtubeVideoId:
      typeof value.youtubeVideoId === "string" && value.youtubeVideoId
        ? value.youtubeVideoId
        : null,
    youtubeStartMs:
      typeof value.youtubeStartMs === "number" &&
      Number.isFinite(value.youtubeStartMs)
        ? Math.round(value.youtubeStartMs)
        : null,
    streamTitle:
      typeof value.streamTitle === "string" && value.streamTitle
        ? value.streamTitle.slice(0, MAX_STREAM_TITLE_LENGTH)
        : null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}
