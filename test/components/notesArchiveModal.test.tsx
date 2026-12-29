import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  IDBFactory,
  IDBKeyRange,
  IDBDatabase,
  IDBTransaction,
  IDBRequest,
  IDBOpenDBRequest,
} from "fake-indexeddb";
import NotesArchiveModal from "../../src/components/notes/NotesArchiveModal";
import { listenToOpenVodEvents } from "../../src/lib/openVodEvent";
import { _resetForTests, saveNote } from "../../src/lib/notes/idb";
import type { StreamNote } from "../../src/lib/notes/types";

function makeNote(id: string, text: string): StreamNote {
  return {
    id,
    channel: "alpha",
    text,
    hasTimestamp: true,
    timestampMs: 2_000,
    anchorMs: 1_000,
    streamStartMs: null,
    vodId: "999",
    vodOffsetMs: 1_000,
    youtubeVideoId: null,
    youtubeStartMs: null,
    streamTitle: "VOD title",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("NotesArchiveModal", () => {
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

  it("shows the archive as a dialog and closes from the header", async () => {
    await saveNote(makeNote("vod", "vod moment"));
    const onClose = vi.fn();

    render(<NotesArchiveModal onClose={onClose} />);

    expect(
      screen.getByRole("dialog", { name: "Stream notes" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("vod moment")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and on a backdrop press, but not on a text-selection drag", async () => {
    await saveNote(makeNote("vod", "vod moment"));
    const onClose = vi.fn();

    const { container } = render(<NotesArchiveModal onClose={onClose} />);
    await screen.findByText("vod moment");
    const overlay = container.querySelector<HTMLElement>(
      ".notes-modal-overlay",
    )!;
    const dialog = screen.getByRole("dialog");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // A drag that starts inside the dialog and lands on the backdrop must not
    // close the modal mid-selection.
    fireEvent.mouseDown(dialog);
    fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(overlay);
    fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("hands a note's VOD to the mounted viewer and closes", async () => {
    await saveNote(makeNote("vod", "vod moment"));
    const onClose = vi.fn();
    const seen: Array<{ channel: string; vodId: string | null }> = [];
    const stopListening = listenToOpenVodEvents((event) => {
      // Stands in for ChatView handling the request for this channel.
      seen.push(event.detail);
      event.preventDefault();
    });

    render(<NotesArchiveModal onClose={onClose} />);
    await screen.findByText("vod moment");
    fireEvent.click(screen.getByRole("link", { name: "1s" }));

    expect(seen).toEqual([{ channel: "alpha", vodId: "999", offsetMs: 1_000 }]);
    expect(onClose).toHaveBeenCalledTimes(1);
    stopListening();
  });

  it("keeps Tab inside the dialog", async () => {
    await saveNote(makeNote("vod", "vod moment"));
    const onClose = vi.fn();

    render(<NotesArchiveModal onClose={onClose} />);
    const dialog = await screen.findByRole("dialog");
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        "a[href], button:not([disabled]), input:not([disabled])",
      ),
    );
    expect(focusables.length).toBeGreaterThan(1);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    // Shift+Tab from the first control wraps to the last one.
    first.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    // Tab from the last control wraps back to the first one.
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });
});
