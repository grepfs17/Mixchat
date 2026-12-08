import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  IDBFactory,
  IDBKeyRange,
  IDBDatabase,
  IDBTransaction,
  IDBRequest,
  IDBOpenDBRequest,
} from "fake-indexeddb";
import NotesArchive from "../../src/components/notes/NotesArchive";
import {
  _resetForTests,
  loadAllNotes,
  saveNote,
} from "../../src/lib/notes/idb";
import type { StreamNote } from "../../src/lib/notes/types";

function makeNote(
  id: string,
  text: string,
  overrides: Partial<StreamNote> = {},
): StreamNote {
  return {
    id,
    channel: "alpha",
    text,
    hasTimestamp: true,
    timestampMs: 2_000,
    anchorMs: 1_000,
    streamStartMs: 1_000,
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

describe("NotesArchive", () => {
  beforeEach(() => {
    const factory = new IDBFactory();
    (globalThis as any).indexedDB = factory;
    (globalThis as any).IDBKeyRange = IDBKeyRange;
    (globalThis as any).IDBDatabase = IDBDatabase;
    (globalThis as any).IDBTransaction = IDBTransaction;
    (globalThis as any).IDBRequest = IDBRequest;
    (globalThis as any).IDBOpenDBRequest = IDBOpenDBRequest;
    _resetForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("offline in tests")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as any).indexedDB;
    delete (globalThis as any).IDBKeyRange;
    delete (globalThis as any).IDBDatabase;
    delete (globalThis as any).IDBTransaction;
    delete (globalThis as any).IDBRequest;
    delete (globalThis as any).IDBOpenDBRequest;
    _resetForTests();
  });

  it("groups notes by stream and links to the VOD", async () => {
    await saveNote(
      makeNote("live-a", "alpha moment", {
        youtubeVideoId: "abcdefghijk",
        youtubeStartMs: 1_000,
      }),
    );
    await saveNote(
      makeNote("live-b", "second alpha", { timestampMs: 2_500 }),
    );
    await saveNote(
      makeNote("vod", "vod moment", {
        timestampMs: 3_000,
        anchorMs: 3_000,
        streamStartMs: null,
        vodId: "999",
        vodOffsetMs: 65_000,
        streamTitle: "VOD title",
      }),
    );

    render(<NotesArchive />);

    expect(await screen.findByText("alpha moment")).toBeInTheDocument();
    expect(screen.getByText("second alpha")).toBeInTheDocument();
    expect(screen.getByText("vod moment")).toBeInTheDocument();

    expect(screen.getByText("VOD title")).toBeInTheDocument();

    const timeLink = screen.getByRole("link", { name: "1m 5s" });
    expect(timeLink).toHaveAttribute(
      "href",
      "/channel/alpha?vod=999&t=1m5s",
    );

    const exactLink = screen.getByRole("link", { name: /watch vod/i });
    expect(exactLink).toHaveAttribute("href", "/channel/alpha?vod=999");

    const listLink = screen.getByRole("link", { name: /view vods/i });
    expect(listLink).toHaveAttribute("href", "/channel/alpha?archive=1");

    const youtubeLink = screen.getByTitle(
      "Open YouTube stream at this time",
    );
    expect(youtubeLink).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=abcdefghijk&t=1s",
    );

    const youtubeVideoLink = screen.getByRole("link", {
      name: /watch on youtube/i,
    });
    expect(youtubeVideoLink).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=abcdefghijk",
    );
  });

  it("links the group to the exact VOD even when the newest note lacks it", async () => {
    const streamStart = Date.parse("2026-01-01T12:00:00.000Z");
    await saveNote(
      makeNote("older", "older note", {
        timestampMs: 2_000,
        anchorMs: 1_000,
        streamStartMs: streamStart,
        vodId: "777",
        vodOffsetMs: 1_000,
      }),
    );
    await saveNote(
      makeNote("newer", "newer note", {
        timestampMs: 3_000,
        anchorMs: 1_000,
        streamStartMs: streamStart,
        vodId: null,
      }),
    );

    render(<NotesArchive />);
    await screen.findByText("newer note");

    expect(screen.getByRole("link", { name: /watch vod/i })).toHaveAttribute(
      "href",
      "/channel/alpha?vod=777",
    );
  });

  it("opens VOD links in the mounted viewer when a handler accepts them", async () => {
    await saveNote(
      makeNote("vod", "vod moment", {
        timestampMs: 3_000,
        anchorMs: 3_000,
        streamStartMs: null,
        vodId: "999",
        vodOffsetMs: 65_000,
      }),
    );
    const onOpenVod = vi.fn(() => true);

    render(<NotesArchive onOpenVod={onOpenVod} />);
    await screen.findByText("vod moment");

    const timeEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    screen.getByRole("link", { name: "1m 5s" }).dispatchEvent(timeEvent);
    expect(onOpenVod).toHaveBeenCalledWith("alpha", "999", 65_000);
    expect(timeEvent.defaultPrevented).toBe(true);

    const groupEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    screen.getByRole("link", { name: /watch vod/i }).dispatchEvent(groupEvent);
    expect(onOpenVod).toHaveBeenLastCalledWith("alpha", "999", null);
    expect(groupEvent.defaultPrevented).toBe(true);
  });

  it("keeps the deep-link navigation when no viewer opens the VOD", async () => {
    await saveNote(
      makeNote("vod", "vod moment", {
        timestampMs: 3_000,
        anchorMs: 3_000,
        streamStartMs: null,
        vodId: "999",
        vodOffsetMs: 65_000,
      }),
    );
    const onOpenVod = vi.fn(() => false);

    render(<NotesArchive onOpenVod={onOpenVod} />);
    await screen.findByText("vod moment");

    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    screen.getByRole("link", { name: "1m 5s" }).dispatchEvent(event);
    expect(onOpenVod).toHaveBeenCalledWith("alpha", "999", 65_000);
    expect(event.defaultPrevented).toBe(false);
  });

  it("resolves a live note's VOD and links its timestamp", async () => {
    const streamStart = Date.parse("2026-01-01T12:00:00.000Z");
    await saveNote(
      makeNote("live", "live moment", {
        timestampMs: 2_000,
        anchorMs: 1_000,
        streamStartMs: streamStart,
      }),
    );

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        videos: [{ id: "555", createdAt: "2026-01-01T12:01:00.000Z" }],
      }),
    } as unknown as Response);

    render(<NotesArchive />);
    await screen.findByText("live moment");

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "1s" })).toHaveAttribute(
        "href",
        "/channel/alpha?vod=555&t=1s",
      );
    });

    await waitFor(async () => {
      const stored = await loadAllNotes();
      expect(stored[0].vodId).toBe("555");
    });
  });

  it("resolves a YouTube start time for older live notes", async () => {
    await saveNote(
      makeNote("yt-old", "older youtube note", {
        timestampMs: Date.parse("2026-01-01T12:06:05.000Z"),
        anchorMs: Date.parse("2026-01-01T12:00:00.000Z"),
        streamStartMs: Date.parse("2026-01-01T12:00:00.000Z"),
        youtubeVideoId: "abcdefghijk",
        youtubeStartMs: null,
      }),
    );

    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/youtube-video-start")) {
        return {
          ok: true,
          json: async () => ({
            startedAt: Date.parse("2026-01-01T12:05:00.000Z"),
          }),
        } as unknown as Response;
      }
      throw new Error("offline in tests");
    });

    render(<NotesArchive />);
    await screen.findByText("older youtube note");

    await waitFor(() => {
      expect(screen.getByTitle("Open YouTube stream at this time")).toHaveAttribute(
        "href",
        "https://www.youtube.com/watch?v=abcdefghijk&t=65s",
      );
    });

    await waitFor(async () => {
      const stored = await loadAllNotes();
      expect(stored[0].youtubeStartMs).toBe(
        Date.parse("2026-01-01T12:05:00.000Z"),
      );
    });
  });

  it("filters groups by note text", async () => {
    await saveNote(makeNote("live-a", "alpha moment"));
    await saveNote(
      makeNote("vod", "vod moment", {
        timestampMs: 3_000,
        streamStartMs: null,
        vodId: "999",
        streamTitle: "VOD title",
      }),
    );

    render(<NotesArchive />);
    await screen.findByText("alpha moment");

    fireEvent.change(screen.getByLabelText("Search stream notes"), {
      target: { value: "vod" },
    });

    expect(screen.queryByText("alpha moment")).not.toBeInTheDocument();
    expect(screen.getByText("vod moment")).toBeInTheDocument();
  });

  it("deletes a note after a second confirming click", async () => {
    await saveNote(makeNote("live-a", "alpha moment"));

    render(<NotesArchive />);
    const text = await screen.findByText("alpha moment");
    const row = text.closest("li");
    expect(row).not.toBeNull();

    fireEvent.click(within(row!).getByLabelText("Delete note"));
    expect(within(row!).getByText("Delete?")).toBeInTheDocument();
    fireEvent.click(within(row!).getByLabelText("Confirm delete note"));

    expect(screen.queryByText("alpha moment")).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await loadAllNotes()).toEqual([]);
    });
  });
});
