import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  IDBFactory,
  IDBKeyRange,
  IDBDatabase,
  IDBTransaction,
  IDBRequest,
  IDBOpenDBRequest,
} from "fake-indexeddb";
import {
  MAX_NOTE_LENGTH,
  MAX_NOTES_PER_CHANNEL,
  createNote,
  elapsedFor,
  formatElapsed,
  formatVodTimeParam,
  formatYoutubeTimeParam,
  isValidNote,
  noteAnchorMs,
  noteStreamKey,
  noteStreamLabel,
  noteStreamStartMs,
  noteMixchatVodUrl,
  noteVodOffsetMs,
  noteVodTimeUrl,
  noteVodUrl,
  normalizeNote,
  noteYoutubeUrl,
  mixchatChannelVodUrl,
  parseMixchatVodDeepLink,
  parseVodTimeParam,
  streamScopeKey,
  youtubeElapsedFor,
  type StreamNote,
} from "../../src/lib/notes/types";
import {
  _resetForTests,
  deleteNote,
  importNotes,
  loadAllNotes,
  loadChannelNotes,
  saveNote,
} from "../../src/lib/notes/idb";
import { findClosestVodId } from "../../src/lib/notes/vod";

function makeNote(
  id: string,
  text: string,
  overrides: Partial<StreamNote> = {},
): StreamNote {
  return {
    id,
    channel: "streamer",
    text,
    hasTimestamp: true,
    timestampMs: 1000,
    anchorMs: 0,
    streamStartMs: 0,
    vodId: null,
    vodOffsetMs: null,
    youtubeVideoId: null,
    youtubeStartMs: null,
    streamTitle: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("notes types", () => {
  it("formats elapsed time like the uptime display", () => {
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(5_000)).toBe("5s");
    expect(formatElapsed(125_000)).toBe("2m 5s");
    expect(formatElapsed(3_725_000)).toBe("1h 2m 5s");
    expect(formatElapsed(26 * 3_600_000 + 5 * 60_000)).toBe("1d 2h 5m");
  });

  it("anchors notes to the stream start when live", () => {
    const startedAt = new Date(5_000);
    expect(noteAnchorMs(startedAt)).toBe(5_000);
    expect(noteStreamStartMs(startedAt)).toBe(5_000);
  });

  it("falls back to a page-load anchor and null stream start offline", () => {
    expect(noteAnchorMs(null)).toBeGreaterThan(0);
    expect(noteStreamStartMs(null)).toBeNull();
  });

  it("computes elapsed time from the stored anchor", () => {
    expect(elapsedFor(makeNote("a", "hi", { timestampMs: 61_000 }))).toBe(
      61_000,
    );
  });

  it("creates trimmed notes capped at the max length", () => {
    const note = createNote({
      channel: "streamer",
      text: `  ${"x".repeat(MAX_NOTE_LENGTH + 50)}  `,
      streamStartedAt: new Date(1_000),
    });
    expect(note).not.toBeNull();
    expect(note!.text).toHaveLength(MAX_NOTE_LENGTH);
    expect(note!.anchorMs).toBe(1_000);
    expect(note!.streamStartMs).toBe(1_000);
  });

  it("rejects empty note text", () => {
    expect(createNote({ channel: "streamer", text: "   " })).toBeNull();
  });

  it("marks the timestamp as included by default and optional on request", () => {
    expect(createNote({ channel: "streamer", text: "a" })!.hasTimestamp).toBe(
      true,
    );
    expect(
      createNote({ channel: "streamer", text: "a", withTimestamp: false })!
        .hasTimestamp,
    ).toBe(false);
  });

  it("defaults legacy stored notes to having a timestamp", () => {
    const legacy = { ...makeNote("a", "hi") } as Record<string, unknown>;
    delete legacy.hasTimestamp;
    expect(normalizeNote(legacy)!.hasTimestamp).toBe(true);
  });

  it("defaults stream metadata for legacy stored notes", () => {
    const legacy = { ...makeNote("a", "hi") } as Record<string, unknown>;
    delete legacy.vodId;
    delete legacy.vodOffsetMs;
    delete legacy.youtubeVideoId;
    delete legacy.youtubeStartMs;
    delete legacy.streamTitle;

    const normalized = normalizeNote(legacy)!;
    expect(normalized.vodId).toBeNull();
    expect(normalized.vodOffsetMs).toBeNull();
    expect(normalized.youtubeVideoId).toBeNull();
    expect(normalized.youtubeStartMs).toBeNull();
    expect(normalized.streamTitle).toBeNull();
  });

  it("stores VOD identity and measures elapsed time from the playhead", () => {
    const note = createNote({
      channel: "streamer",
      text: "clip this",
      streamStartedAt: new Date(1_000),
      vodId: "123",
      vodOffsetMs: 65_000,
      streamTitle: "Best moments",
    });

    expect(note).not.toBeNull();
    expect(note!.vodId).toBe("123");
    expect(note!.vodOffsetMs).toBe(65_000);
    expect(note!.streamTitle).toBe("Best moments");
    expect(note!.streamStartMs).toBeNull();
    expect(elapsedFor(note!)).toBe(65_000);
  });

  it("groups notes by stream and VOD", () => {
    const liveA = makeNote("a", "a", { streamStartMs: 1_000, anchorMs: 1_000 });
    const liveB = makeNote("b", "b", { streamStartMs: 1_000, anchorMs: 1_000 });
    const otherStream = makeNote("c", "c", {
      streamStartMs: 2_000,
      anchorMs: 2_000,
    });
    const vodA = makeNote("d", "d", { streamStartMs: null, vodId: "123" });
    const vodB = makeNote("e", "e", { streamStartMs: null, vodId: "123" });

    expect(noteStreamKey(liveA)).toBe(noteStreamKey(liveB));
    expect(noteStreamKey(liveA)).not.toBe(noteStreamKey(otherStream));
    expect(noteStreamKey(vodA)).toBe(noteStreamKey(vodB));
    expect(
      streamScopeKey({
        channel: "streamer",
        vodId: null,
        streamStartMs: null,
        anchorMs: 10,
      }),
    ).not.toBe(
      streamScopeKey({
        channel: "streamer",
        vodId: null,
        streamStartMs: null,
        anchorMs: 11,
      }),
    );
  });

  it("links to the exact VOD or falls back to the channel VOD list", () => {
    expect(noteVodUrl(makeNote("a", "a", { vodId: "123" }))).toBe(
      "https://www.twitch.tv/videos/123",
    );
    expect(
      noteVodUrl(
        makeNote("b", "b", { channel: "SomeChannel", streamStartMs: 1_000 }),
      ),
    ).toBe("https://www.twitch.tv/SomeChannel/videos");
    expect(
      noteVodUrl(makeNote("c", "c", { streamStartMs: null })),
    ).toBeNull();
  });

  it("formats Twitch VOD time parameters", () => {
    expect(formatVodTimeParam(0)).toBe("0s");
    expect(formatVodTimeParam(65_000)).toBe("1m5s");
    expect(formatVodTimeParam(3_725_000)).toBe("1h2m5s");
    expect(formatVodTimeParam(26 * 3_600_000 + 5 * 60_000)).toBe("26h5m");
  });

  it("matches a note to the nearest archive start within tolerance", () => {
    const videos = [
      { id: "too-old", createdAt: "2026-01-01T10:00:00.000Z" },
      { id: "near", createdAt: "2026-01-01T12:05:00.000Z" },
      { id: "closest", createdAt: "2026-01-01T11:59:00.000Z" },
    ];

    expect(
      findClosestVodId(videos, Date.parse("2026-01-01T12:00:00.000Z")),
    ).toBe("closest");
  });

  it("ignores archives outside the tolerance and malformed rows", () => {
    const streamStart = Date.parse("2026-01-01T12:00:00.000Z");

    expect(
      findClosestVodId(
        [{ id: "too-far", createdAt: "2026-01-01T12:30:00.001Z" }],
        streamStart,
      ),
    ).toBeNull();
    expect(
      findClosestVodId(
        [{ id: "edge", createdAt: "2026-01-01T12:30:00.000Z" }],
        streamStart,
      ),
    ).toBe("edge");
    expect(
      findClosestVodId(
        [{ createdAt: "2026-01-01T12:00:00.000Z" }, { id: "bad", createdAt: "nope" }],
        streamStart,
      ),
    ).toBeNull();
  });

  it("links note timestamps to the VOD at that moment", () => {
    expect(
      noteVodTimeUrl(makeNote("a", "a", { vodId: "123", vodOffsetMs: 65_000 })),
    ).toBe("https://www.twitch.tv/videos/123?t=1m5s");
    expect(
      noteVodTimeUrl(
        makeNote("b", "b", { vodId: "123", vodOffsetMs: null }),
      ),
    ).toBe("https://www.twitch.tv/videos/123?t=1s");
    expect(
      noteVodTimeUrl(
        makeNote("c", "c", {
          channel: "SomeChannel",
          streamStartMs: 1_000,
          vodOffsetMs: null,
        }),
      ),
    ).toBe("https://www.twitch.tv/SomeChannel/videos");
    expect(
      noteVodTimeUrl(makeNote("d", "d", { streamStartMs: null })),
    ).toBeNull();
  });

  it("builds in-app VOD links and parses deep links", () => {
    expect(mixchatChannelVodUrl("streamer", "123")).toBe(
      "/channel/streamer?vod=123",
    );
    expect(mixchatChannelVodUrl("streamer", null)).toBe(
      "/channel/streamer?archive=1",
    );

    expect(
      noteMixchatVodUrl(
        makeNote("a", "a", { vodId: "123", vodOffsetMs: 65_000 }),
      ),
    ).toBe("/channel/streamer?vod=123&t=1m5s");
    expect(
      noteMixchatVodUrl(
        makeNote("b", "b", {
          streamStartMs: 1_000,
          vodOffsetMs: null,
        }),
      ),
    ).toBe("/channel/streamer?archive=1");
    expect(
      noteMixchatVodUrl(makeNote("c", "c", { streamStartMs: null })),
    ).toBeNull();

    expect(
      noteVodOffsetMs(
        makeNote("d", "d", { vodId: "123", vodOffsetMs: null }),
      ),
    ).toBe(1_000);
    expect(noteVodOffsetMs(makeNote("e", "e"))).toBeNull();

    expect(parseVodTimeParam("1h2m5s")).toBe(3_725_000);
    expect(parseVodTimeParam("0s")).toBe(0);
    // Bare digits, the common Twitch/YouTube `t=65` spelling.
    expect(parseVodTimeParam("65")).toBe(65_000);
    expect(parseVodTimeParam("9")).toBe(9_000);
    expect(parseVodTimeParam("nope")).toBeNull();

    expect(
      parseMixchatVodDeepLink("/channel/streamer", "?vod=123&t=1m5s"),
    ).toEqual({
      channel: "streamer",
      vodId: "123",
      offsetMs: 65_000,
    });
    expect(parseMixchatVodDeepLink("/channel/streamer", "?archive=1")).toEqual(
      {
        channel: "streamer",
        vodId: null,
        offsetMs: null,
      },
    );
    expect(parseMixchatVodDeepLink("/", "?vod=123")).toBeNull();
  });

  it("stores a linked YouTube video on live notes only", () => {
    const live = createNote({
      channel: "streamer",
      text: "live note",
      streamStartedAt: new Date(1_000),
      youtubeVideoId: "abcdefghijk",
      youtubeStartMs: 2_000,
    });
    expect(live!.youtubeVideoId).toBe("abcdefghijk");
    expect(live!.youtubeStartMs).toBe(2_000);

    const vod = createNote({
      channel: "streamer",
      text: "vod note",
      vodId: "123",
      youtubeVideoId: "abcdefghijk",
      youtubeStartMs: 2_000,
    });
    expect(vod!.youtubeVideoId).toBeNull();
    expect(vod!.youtubeStartMs).toBeNull();
  });

  it("links YouTube timestamps using the YouTube start time", () => {
    expect(formatYoutubeTimeParam(65_000)).toBe("65s");

    const youtubeStartMs = Date.parse("2026-01-01T12:05:00.000Z");
    const delayed = makeNote("a", "a", {
      youtubeVideoId: "abcdefghijk",
      youtubeStartMs,
      timestampMs: Date.parse("2026-01-01T12:06:05.000Z"),
    });
    expect(youtubeElapsedFor(delayed)).toBe(65_000);
    expect(noteYoutubeUrl(delayed)).toBe(
      "https://www.youtube.com/watch?v=abcdefghijk&t=65s",
    );

    expect(
      noteYoutubeUrl(
        makeNote("b", "b", {
          youtubeVideoId: "abcdefghijk",
          youtubeStartMs: null,
        }),
      ),
    ).toBeNull();
    expect(noteYoutubeUrl(makeNote("c", "c"))).toBeNull();
  });

  it("labels stream, VOD, and session groups", () => {
    expect(
      noteStreamLabel(
        makeNote("a", "a", {
          streamStartMs: null,
          vodId: "123",
          streamTitle: "Best moments",
        }),
      ),
    ).toBe("Best moments");
    expect(
      noteStreamLabel(makeNote("b", "b", { streamStartMs: null, vodId: "123" })),
    ).toBe("VOD 123");
    expect(noteStreamLabel(makeNote("c", "c", { streamStartMs: 1_000 }))).toMatch(
      /^Stream · /,
    );
    expect(
      noteStreamLabel(
        makeNote("e", "e", { streamStartMs: 1_000, streamTitle: "Title" }),
      ),
    ).toMatch(/^Title · /);
    expect(
      noteStreamLabel(makeNote("d", "d", { streamStartMs: null })),
    ).toMatch(/^Session · /);
  });

  it("validates note shapes", () => {
    expect(isValidNote(makeNote("a", "hi"))).toBe(true);
    expect(isValidNote({ ...makeNote("a", "hi"), timestampMs: NaN })).toBe(
      false,
    );
    expect(isValidNote({ ...makeNote("a", "hi"), id: "" })).toBe(false);
    expect(isValidNote(null)).toBe(false);
  });
});

describe("notes IndexedDB", () => {
  beforeEach(() => {
    const factory = new IDBFactory();
    (globalThis as any).indexedDB = factory;
    (globalThis as any).IDBKeyRange = IDBKeyRange;
    (globalThis as any).IDBDatabase = IDBDatabase;
    (globalThis as any).IDBTransaction = IDBTransaction;
    (globalThis as any).IDBRequest = IDBRequest;
    (globalThis as any).IDBOpenDBRequest = IDBOpenDBRequest;
    _resetForTests();
  });

  afterEach(() => {
    delete (globalThis as any).indexedDB;
    delete (globalThis as any).IDBKeyRange;
    delete (globalThis as any).IDBDatabase;
    delete (globalThis as any).IDBTransaction;
    delete (globalThis as any).IDBRequest;
    delete (globalThis as any).IDBOpenDBRequest;
    _resetForTests();
  });

  it("loads a channel's notes newest first", async () => {
    await saveNote(makeNote("old", "old note", { timestampMs: 1_000 }));
    await saveNote(makeNote("new", "new note", { timestampMs: 5_000 }));
    await saveNote(
      makeNote("other", "other channel", {
        channel: "someone-else",
        timestampMs: 9_000,
      }),
    );

    const notes = await loadChannelNotes("streamer");
    expect(notes.map((note) => note.id)).toEqual(["new", "old"]);
  });

  it("updates and deletes notes", async () => {
    await saveNote(makeNote("a", "draft"));
    await saveNote(makeNote("a", "edited", { updatedAt: "2026-02-02T00:00:00.000Z" }));

    let notes = await loadChannelNotes("streamer");
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toBe("edited");

    await deleteNote("a");
    notes = await loadChannelNotes("streamer");
    expect(notes).toEqual([]);
  });

  it("returns every channel's notes for backups", async () => {
    await saveNote(makeNote("a", "one"));
    await saveNote(makeNote("b", "two", { channel: "other" }));

    const all = await loadAllNotes();
    expect(all.map((note) => note.id).sort()).toEqual(["a", "b"]);
  });

  it("imports valid notes and drops malformed rows", async () => {
    const imported = await importNotes([
      makeNote("a", "one"),
      makeNote("b", "two"),
      { id: "bad" },
      null,
    ]);

    expect(imported).toBe(2);
    expect((await loadChannelNotes("streamer")).map((n) => n.id).sort()).toEqual(
      ["a", "b"],
    );
    expect(await importNotes("not an array")).toBe(0);
  });

  it("keeps only the newest notes per channel", async () => {
    const overflow = MAX_NOTES_PER_CHANNEL + 3;
    const notes = Array.from({ length: overflow }, (_, index) =>
      makeNote(`note-${index}`, `note ${index}`, {
        timestampMs: index + 1,
      }),
    );

    await importNotes(notes);
    const stored = await loadChannelNotes("streamer");

    expect(stored).toHaveLength(MAX_NOTES_PER_CHANNEL);
    expect(stored[0].id).toBe(`note-${overflow - 1}`);
    expect(stored.some((note) => note.id === "note-0")).toBe(false);
  });

  it("swallows storage when IndexedDB is unavailable", async () => {
    delete (globalThis as any).indexedDB;
    _resetForTests();

    await expect(saveNote(makeNote("a", "one"))).resolves.toBeUndefined();
    await expect(loadChannelNotes("streamer")).resolves.toEqual([]);
    await expect(loadAllNotes()).resolves.toEqual([]);
    await expect(importNotes([makeNote("a", "one")])).resolves.toBe(0);
  });
});
