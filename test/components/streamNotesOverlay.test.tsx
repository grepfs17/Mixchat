import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  IDBFactory,
  IDBKeyRange,
  IDBDatabase,
  IDBTransaction,
  IDBRequest,
  IDBOpenDBRequest,
} from "fake-indexeddb";
import StreamNotesOverlay from "../../src/components/chat/shared/StreamNotesOverlay";
import {
  _resetForTests,
  loadChannelNotes,
  saveNote,
} from "../../src/lib/notes/idb";

function addNote(text: string) {
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: text },
  });
  fireEvent.click(screen.getByRole("button", { name: /add note at/i }));
}

describe("StreamNotesOverlay", () => {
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

  it("shows the empty state and adds a note with a timestamp", async () => {
    render(
      <StreamNotesOverlay
        channel="streamer"
        streamStartedAt={new Date(Date.now() - 65_000)}
        onClose={() => {}}
      />,
    );

    expect(
      await screen.findByText("No notes yet. Add one to capture this moment."),
    ).toBeInTheDocument();

    addNote("Great play");

    expect(await screen.findByText("Great play")).toBeInTheDocument();
    expect(screen.getByTitle("Copy timestamp")).toBeInTheDocument();

    await waitFor(async () => {
      const stored = await loadChannelNotes("streamer");
      expect(stored).toHaveLength(1);
      expect(stored[0].text).toBe("Great play");
    });
  });

  it("ties notes to the VOD and uses the playhead timestamp", async () => {
    render(
      <StreamNotesOverlay
        channel="streamer"
        vodId="123"
        streamTitle="Best moments"
        getVodOffsetMs={() => 65_000}
        onClose={() => {}}
      />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    addNote("VOD note");
    await screen.findByText("VOD note");

    const timeLink = screen.getByRole("link", { name: /1m 5s/ });
    expect(timeLink).toHaveAttribute(
      "href",
      "https://www.twitch.tv/videos/123?t=1m5s",
    );
    expect(screen.getByTitle("Copy timestamp")).toBeInTheDocument();

    await waitFor(async () => {
      const stored = await loadChannelNotes("streamer");
      expect(stored).toHaveLength(1);
      expect(stored[0].vodId).toBe("123");
      expect(stored[0].vodOffsetMs).toBe(65_000);
      expect(stored[0].streamTitle).toBe("Best moments");
      expect(stored[0].streamStartMs).toBeNull();
    });
  });

  it("opens a note's VOD at its moment inside Mixchat", async () => {
    const onOpenVod = vi.fn();
    const onClose = vi.fn();
    render(
      <StreamNotesOverlay
        channel="streamer"
        vodId="123"
        getVodOffsetMs={() => 65_000}
        onOpenVod={onOpenVod}
        onClose={onClose}
      />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    addNote("VOD note");
    const timeLink = await screen.findByRole("link", { name: /1m 5s/ });
    fireEvent.click(timeLink);

    expect(onOpenVod).toHaveBeenCalledWith("123", 65_000);
    expect(onClose).toHaveBeenCalled();
  });

  it("resolves a live note to its VOD and links the timestamp", async () => {
    const streamStart = Date.parse("2026-01-01T12:00:00.000Z");
    await saveNote({
      id: "live",
      channel: "streamer",
      text: "live moment",
      hasTimestamp: true,
      timestampMs: 2_000,
      anchorMs: 1_000,
      streamStartMs: streamStart,
      vodId: null,
      vodOffsetMs: null,
      youtubeVideoId: null,
      youtubeStartMs: null,
      streamTitle: null,
      createdAt: "2026-01-01T12:00:01.000Z",
      updatedAt: "2026-01-01T12:00:01.000Z",
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        videos: [{ id: "777", createdAt: "2026-01-01T12:01:00.000Z" }],
      }),
    } as unknown as Response);

    render(<StreamNotesOverlay channel="streamer" onClose={() => {}} />);
    await screen.findByText("live moment");

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "1s" })).toHaveAttribute(
        "href",
        "https://www.twitch.tv/videos/777?t=1s",
      );
    });
  });

  it("retries VOD resolution when a note is added mid-fetch", async () => {
    const streamStart = Date.parse("2026-01-01T12:00:00.000Z");
    await saveNote({
      id: "live",
      channel: "streamer",
      text: "live moment",
      hasTimestamp: true,
      timestampMs: 2_000,
      anchorMs: 1_000,
      streamStartMs: streamStart,
      vodId: null,
      vodOffsetMs: null,
      youtubeVideoId: null,
      youtubeStartMs: null,
      streamTitle: null,
      createdAt: "2026-01-01T12:00:01.000Z",
      updatedAt: "2026-01-01T12:00:01.000Z",
    });

    let resolveFirst!: (value: Response) => void;
    const firstFetch = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    vi.mocked(fetch)
      .mockReturnValueOnce(firstFetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          videos: [{ id: "777", createdAt: "2026-01-01T12:01:00.000Z" }],
        }),
      } as unknown as Response);

    render(<StreamNotesOverlay channel="streamer" onClose={() => {}} />);
    await screen.findByText("live moment");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

    addNote("added mid-fetch");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    resolveFirst({
      ok: true,
      json: async () => ({ videos: [] }),
    } as unknown as Response);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "1s" })).toHaveAttribute(
        "href",
        "https://www.twitch.tv/videos/777?t=1s",
      );
    });
  });

  it("adds a timed YouTube link for live notes", async () => {
    await saveNote({
      id: "yt-live",
      channel: "streamer",
      text: "youtube moment",
      hasTimestamp: true,
      timestampMs: Date.parse("2026-01-01T12:06:05.000Z"),
      anchorMs: Date.parse("2026-01-01T12:00:00.000Z"),
      streamStartMs: Date.parse("2026-01-01T12:00:00.000Z"),
      vodId: null,
      vodOffsetMs: null,
      youtubeVideoId: "abcdefghijk",
      youtubeStartMs: Date.parse("2026-01-01T12:05:00.000Z"),
      streamTitle: null,
      createdAt: "2026-01-01T12:06:05.000Z",
      updatedAt: "2026-01-01T12:06:05.000Z",
    });

    render(
      <StreamNotesOverlay
        channel="streamer"
        youtubeVideoId="abcdefghijk"
        onClose={() => {}}
      />,
    );
    await screen.findByText("youtube moment");

    const youtubeVideoLink = screen.getByRole("link", { name: /^YouTube$/ });
    expect(youtubeVideoLink).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=abcdefghijk",
    );

    const youtubeLink = screen.getByTitle(
      "Open YouTube stream at this time",
    );
    expect(youtubeLink).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=abcdefghijk&t=65s",
    );
    expect(youtubeLink).toHaveTextContent("1m 5s");
  });

  it("opens the all-notes modal from the drawer", async () => {
    const onClose = vi.fn();
    const handleShowArchive = vi.fn();
    window.addEventListener("mixchat:show-notes-archive", handleShowArchive);

    render(<StreamNotesOverlay channel="streamer" onClose={onClose} />);
    await screen.findByText("No notes yet. Add one to capture this moment.");

    fireEvent.click(screen.getByRole("link", { name: "All notes" }));

    expect(handleShowArchive).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    window.removeEventListener("mixchat:show-notes-archive", handleShowArchive);
  });

  it("can add a note without a timestamp", async () => {
    render(
      <StreamNotesOverlay channel="streamer" onClose={() => {}} />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    fireEvent.change(screen.getByLabelText("Note text"), {
      target: { value: "No timestamp please" },
    });
    fireEvent.click(screen.getByLabelText("Include timestamp"));
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));

    expect(await screen.findByText("No timestamp please")).toBeInTheDocument();
    expect(screen.queryByTitle("Copy timestamp")).not.toBeInTheDocument();
  });

  it("filters notes by search text", async () => {
    render(
      <StreamNotesOverlay channel="streamer" onClose={() => {}} />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    addNote("first note");
    addNote("second note");

    fireEvent.change(screen.getByLabelText("Search notes"), {
      target: { value: "second" },
    });

    expect(screen.queryByText("first note")).not.toBeInTheDocument();
    expect(screen.getByText("second note")).toBeInTheDocument();
  });

  it("edits a note inline", async () => {
    render(
      <StreamNotesOverlay channel="streamer" onClose={() => {}} />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    addNote("draft note");
    await screen.findByText("draft note");

    fireEvent.click(screen.getByLabelText("Edit note"));
    fireEvent.change(screen.getByLabelText("Edit note text"), {
      target: { value: "edited note" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("edited note")).toBeInTheDocument();
    expect(screen.queryByText("draft note")).not.toBeInTheDocument();
  });

  it("deletes a note after a second confirming click", async () => {
    render(
      <StreamNotesOverlay channel="streamer" onClose={() => {}} />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    addNote("to delete");
    await screen.findByText("to delete");

    fireEvent.click(screen.getByLabelText("Delete note"));
    expect(screen.getByText("Delete?")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Confirm delete note"));

    expect(screen.queryByText("to delete")).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await loadChannelNotes("streamer")).toEqual([]);
    });
  });

  it("closes on Escape", async () => {
    let closed = false;
    render(
      <StreamNotesOverlay
        channel="streamer"
        onClose={() => {
          closed = true;
        }}
      />,
    );
    await screen.findByText("No notes yet. Add one to capture this moment.");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(closed).toBe(true);
  });
});
