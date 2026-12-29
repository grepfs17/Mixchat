import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MdCheck,
  MdClose,
  MdContentCopy,
  MdDeleteOutline,
  MdEdit,
  MdEditNote,
  MdOpenInNew,
  MdPlayArrow,
  MdSearch,
} from "react-icons/md";
import { FaYoutube } from "react-icons/fa";
import { inAppAnchorClick } from "../../../lib/click";
import {
  MAX_NOTE_LENGTH,
  createNote,
  elapsedFor,
  formatElapsed,
  noteAnchorMs,
  noteStreamKey,
  noteStreamLabel,
  noteStreamStartMs,
  noteVodOffsetMs,
  noteVodTimeUrl,
  noteVodUrl,
  noteYoutubeUrl,
  youtubeElapsedFor,
  youtubeVideoUrl,
  streamScopeKey,
  type StreamNote,
} from "../../../lib/notes/types";
import { deleteNote, loadChannelNotes, saveNote } from "../../../lib/notes/idb";
import {
  findClosestVodId,
  type TwitchVideoSummary,
} from "../../../lib/notes/vod";
import "../../../styles/chat/StreamNotesOverlay.css";

interface StreamNotesOverlayProps {
  channel: string;
  streamStartedAt?: Date | null;
  vodId?: string | null;
  youtubeVideoId?: string | null;
  streamTitle?: string | null;
  getVodOffsetMs?: () => number | null;
  /** Opens a Twitch VOD (or the channel's VOD list when null) inside Mixchat. */
  onOpenVod?: (vodId: string | null, offsetMs: number | null) => void;
  onClose: () => void;
}

interface StreamNotesHeaderProps {
  vodId: string | null;
  streamTitle: string | null;
  streamSinceLabel: string | null;
  currentVodUrl: string | null;
  youtubeVideoId: string | null;
  onOpenVod?: (vodId: string | null, offsetMs: number | null) => void;
  onClose: () => void;
}

function StreamNotesHeader({
  vodId,
  streamTitle,
  streamSinceLabel,
  currentVodUrl,
  youtubeVideoId,
  onOpenVod,
  onClose,
}: StreamNotesHeaderProps) {
  return (
    <div className="stream-notes-header">
      <div className="stream-notes-header-info">
        <MdEditNote size={20} className="stream-notes-header-icon" />
        <div>
          <h2 className="stream-notes-title">Stream notes</h2>
          <span className="stream-notes-subtitle">
            {vodId
              ? `VOD · ${streamTitle || "playback"}`
              : streamSinceLabel
                ? `Stream since ${streamSinceLabel}`
                : "Session notes · no live stream"}
          </span>
        </div>
      </div>
      <div className="stream-notes-header-actions">
        {currentVodUrl && (
          <a
            className="stream-notes-all-link"
            href={currentVodUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={
              onOpenVod
                ? vodId
                  ? "Watch this VOD in Mixchat"
                  : "Open this channel's VODs in Mixchat"
                : vodId
                  ? "Watch this VOD"
                  : "Open this channel's VODs"
            }
            onClick={
              onOpenVod
                ? inAppAnchorClick(() => onOpenVod(vodId, null))
                : undefined
            }
          >
            {vodId ? "Watch VOD" : "VODs"}
          </a>
        )}
        {youtubeVideoId && (
          <a
            className="stream-notes-all-link stream-notes-all-link--youtube"
            href={youtubeVideoUrl(youtubeVideoId)}
            target="_blank"
            rel="noopener noreferrer"
            title="Watch the linked YouTube video"
          >
            <FaYoutube size={12} />
            YouTube
          </a>
        )}
        <a
          className="stream-notes-all-link"
          href="/notes"
          target="_blank"
          rel="noopener noreferrer"
          data-notes-archive-link
          title="View all stream notes"
          onClick={inAppAnchorClick(() => {
            window.dispatchEvent(new Event("mixchat:show-notes-archive"));
            onClose();
          })}
        >
          All notes
        </a>
        <button
          type="button"
          onClick={onClose}
          className="overlay-btn-icon"
          aria-label="Close stream notes"
        >
          <MdClose size={24} />
        </button>
      </div>
    </div>
  );
}

export default function StreamNotesOverlay({
  channel,
  streamStartedAt,
  vodId = null,
  youtubeVideoId = null,
  streamTitle = null,
  getVodOffsetMs,
  onOpenVod,
  onClose,
}: StreamNotesOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<StreamNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [includeTimestamp, setIncludeTimestamp] = useState(true);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [vodOffsetMs, setVodOffsetMs] = useState<number | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const getVodOffsetRef = useRef(getVodOffsetMs);
  getVodOffsetRef.current = getVodOffsetMs;
  const resolvingRef = useRef(false);
  const loadedChannelRef = useRef<string | null>(null);
  const youtubeStartMsRef = useRef<number | null>(null);

  const currentStreamStartMs = noteStreamStartMs(streamStartedAt);
  const currentStreamKey = streamScopeKey({
    channel,
    vodId,
    streamStartMs: currentStreamStartMs,
    anchorMs: noteAnchorMs(streamStartedAt),
  });
  const anchorMs = noteAnchorMs(streamStartedAt);
  const liveElapsed = vodId
    ? (vodOffsetMs ?? 0)
    : Math.max(0, nowMs - anchorMs);
  const streamSinceLabel = streamStartedAt
    ? streamStartedAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const currentVodUrl = noteVodUrl({
    channel,
    vodId,
    streamStartMs: vodId ? null : currentStreamStartMs,
  });

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!vodId) {
      setVodOffsetMs(null);
      return;
    }
    const tick = () => setVodOffsetMs(getVodOffsetRef.current?.() ?? null);
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [vodId]);

  useEffect(() => {
    if (!youtubeVideoId) {
      youtubeStartMsRef.current = null;
      return;
    }
    let cancelled = false;
    fetch(
      `/api/youtube-video-start?videoId=${encodeURIComponent(youtubeVideoId)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { startedAt?: unknown } | null) => {
        if (cancelled) return;
        youtubeStartMsRef.current =
          typeof data?.startedAt === "number" && Number.isFinite(data.startedAt)
            ? data.startedAt
            : null;
      })
      .catch(() => {
        if (!cancelled) youtubeStartMsRef.current = null;
      });
    return () => {
      cancelled = true;
    };
  }, [youtubeVideoId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    resolvingRef.current = false;
    loadedChannelRef.current = null;
    setNotes([]);
    setLoading(true);
    setEditingId(null);
    setEditDraft("");
    setConfirmDeleteId(null);
    loadChannelNotes(channel)
      .then((list) => {
        if (cancelled) return;
        loadedChannelRef.current = channel;
        setNotes(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [channel]);

  // Live notes have no VOD id until the broadcast ends. Resolve the closest
  // archive once per overlay open so their timestamps can jump into the VOD.
  useEffect(() => {
    if (loadedChannelRef.current !== channel) return;
    if (resolvingRef.current) return;

    const pending = notes.filter(
      (note) => !note.vodId && note.streamStartMs !== null,
    );
    if (pending.length === 0) return;

    resolvingRef.current = true;
    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(
          `/api/twitch-videos?login=${encodeURIComponent(channel)}`,
          { signal: controller.signal },
        );
        // Anonymous viewers have no Twitch token, so this 401s. Their notes
        // keep the channel VOD list fallback.
        if (!res.ok) return;
        const data = (await res.json()) as { videos?: TwitchVideoSummary[] };
        const videos = Array.isArray(data.videos) ? data.videos : [];
        const updates = new Map<string, string>();
        for (const note of pending) {
          if (note.streamStartMs === null) continue;
          const vodId = findClosestVodId(videos, note.streamStartMs);
          if (vodId) updates.set(note.id, vodId);
        }
        if (cancelled || updates.size === 0) return;

        const updated = pending
          .filter((note) => updates.has(note.id))
          .map((note) => ({
            ...note,
            vodId: updates.get(note.id)!,
            updatedAt: new Date().toISOString(),
          }));
        const byId = new Map(updated.map((note) => [note.id, note]));
        setNotes((prev) => prev.map((note) => byId.get(note.id) ?? note));
        for (const note of updated) void saveNote(note);
      } catch {
        // Keep the channel VOD list fallback.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      // Let the next run (e.g. after a note is added mid-fetch) try again.
      resolvingRef.current = false;
    };
  }, [channel, notes]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-stream-notes-trigger]")) return;
      if (overlayRef.current && !overlayRef.current.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const handleAdd = useCallback(() => {
    const note = createNote({
      channel,
      text: draft,
      streamStartedAt,
      withTimestamp: includeTimestamp,
      vodId,
      vodOffsetMs: vodId ? (getVodOffsetRef.current?.() ?? vodOffsetMs) : null,
      youtubeVideoId,
      youtubeStartMs: youtubeStartMsRef.current,
      streamTitle,
    });
    if (!note) return;
    setDraft("");
    setNotes((prev) => [note, ...prev]);
    void saveNote(note);
  }, [
    channel,
    draft,
    includeTimestamp,
    streamStartedAt,
    vodId,
    vodOffsetMs,
    youtubeVideoId,
    streamTitle,
  ]);

  const startEdit = useCallback((note: StreamNote) => {
    setEditingId(note.id);
    setEditDraft(note.text);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft("");
  }, []);

  const handleSaveEdit = useCallback(
    (note: StreamNote) => {
      const text = editDraft.trim();
      if (!text) return;
      const updated: StreamNote = {
        ...note,
        text,
        updatedAt: new Date().toISOString(),
      };
      setNotes((prev) =>
        prev.map((entry) => (entry.id === note.id ? updated : entry)),
      );
      setEditingId(null);
      setEditDraft("");
      void saveNote(updated);
    },
    [editDraft],
  );

  const handleDelete = useCallback(
    (note: StreamNote) => {
      if (confirmDeleteId !== note.id) {
        setConfirmDeleteId(note.id);
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = setTimeout(
          () => setConfirmDeleteId(null),
          3000,
        );
        return;
      }
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmDeleteId(null);
      setNotes((prev) => prev.filter((entry) => entry.id !== note.id));
      void deleteNote(note.id);
    },
    [confirmDeleteId],
  );

  const handleCopyTimestamp = useCallback((note: StreamNote) => {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) return;
    clipboard
      .writeText(formatElapsed(elapsedFor(note)))
      .then(() => {
        setCopiedId(note.id);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
      })
      .catch(() => {});
  }, []);

  const handleOpenVod = useCallback(
    (targetVodId: string | null, offsetMs: number | null) => {
      if (!onOpenVod) return;
      onOpenVod(targetVodId, offsetMs);
      onClose();
    },
    [onClose, onOpenVod],
  );

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((note) => note.text.toLowerCase().includes(q));
  }, [notes, query]);

  return (
    <div
      ref={overlayRef}
      className="stream-notes-overlay"
      role="dialog"
      aria-label="Stream notes"
    >
      <StreamNotesHeader
        vodId={vodId}
        streamTitle={streamTitle}
        streamSinceLabel={streamSinceLabel}
        currentVodUrl={currentVodUrl}
        youtubeVideoId={youtubeVideoId}
        onOpenVod={onOpenVod ? handleOpenVod : undefined}
        onClose={onClose}
      />

      <div className="stream-notes-compose">
        <textarea
          className="stream-notes-textarea"
          placeholder="Write a note about this moment…"
          value={draft}
          maxLength={MAX_NOTE_LENGTH}
          rows={6}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              handleAdd();
            }
          }}
          aria-label="Note text"
        />
        <div className="stream-notes-compose-footer">
          <label className="stream-notes-timestamp-toggle">
            <input
              type="checkbox"
              checked={includeTimestamp}
              onChange={(e) => setIncludeTimestamp(e.target.checked)}
            />
            <span>Include timestamp</span>
          </label>
          <span className="stream-notes-counter">
            {draft.length}/{MAX_NOTE_LENGTH}
          </span>
          <button
            type="button"
            className="stream-notes-add"
            onClick={handleAdd}
            disabled={!draft.trim()}
          >
            <MdEditNote size={15} />
            {includeTimestamp
              ? `Add note at ${formatElapsed(liveElapsed)}`
              : "Add note"}
          </button>
        </div>
      </div>

      <div className="stream-notes-search">
        <MdSearch size={15} className="stream-notes-search-icon" />
        <input
          type="search"
          className="stream-notes-search-input"
          placeholder="Search notes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search notes"
        />
      </div>

      <div className="stream-notes-body custom-scrollbar">
        {loading && <div className="stream-notes-loading">Loading notes…</div>}

        {!loading && filteredNotes.length === 0 && (
          <div className="stream-notes-empty">
            {notes.length === 0
              ? "No notes yet. Add one to capture this moment."
              : "No notes match your search."}
          </div>
        )}

        {filteredNotes.map((note) => {
          const vodTimeUrl = noteVodTimeUrl(note);
          const vodUrl = noteVodUrl(note);
          const youtubeTimeUrl = noteYoutubeUrl(note);
          return (
            <div key={note.id} className="stream-notes-item">
              <div className="stream-notes-item-main">
                {note.hasTimestamp && (
                  <div className="stream-notes-time-group">
                    {vodTimeUrl && (
                      <a
                        className="stream-notes-time stream-notes-time--link"
                        href={vodTimeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          onOpenVod
                            ? note.vodId
                              ? "Watch this VOD at this time in Mixchat"
                              : "Open this channel's VODs in Mixchat"
                            : note.vodId
                              ? "Open Twitch VOD at this time"
                              : "Open channel VODs"
                        }
                        onClick={
                          onOpenVod
                            ? inAppAnchorClick(() =>
                                handleOpenVod(
                                  note.vodId,
                                  noteVodOffsetMs(note),
                                ),
                              )
                            : undefined
                        }
                      >
                        {onOpenVod ? (
                          <MdPlayArrow size={13} />
                        ) : (
                          <MdOpenInNew size={13} />
                        )}
                        <span>{formatElapsed(elapsedFor(note))}</span>
                      </a>
                    )}
                    {youtubeTimeUrl && (
                      <a
                        className="stream-notes-time stream-notes-time--youtube"
                        href={youtubeTimeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open YouTube stream at this time"
                      >
                        <FaYoutube size={13} />
                        <span>
                          {formatElapsed(youtubeElapsedFor(note) ?? 0)}
                        </span>
                      </a>
                    )}
                    {vodTimeUrl || youtubeTimeUrl ? (
                      <button
                        type="button"
                        className="stream-notes-copy-time"
                        title="Copy timestamp"
                        aria-label="Copy timestamp"
                        onClick={() => handleCopyTimestamp(note)}
                      >
                        {copiedId === note.id ? (
                          <MdCheck size={13} />
                        ) : (
                          <MdContentCopy size={13} />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="stream-notes-time"
                        title="Copy timestamp"
                        onClick={() => handleCopyTimestamp(note)}
                      >
                        {copiedId === note.id ? (
                          <MdCheck size={13} />
                        ) : (
                          <MdContentCopy size={13} />
                        )}
                        <span>{formatElapsed(elapsedFor(note))}</span>
                      </button>
                    )}
                  </div>
                )}

                {editingId === note.id ? (
                  <div className="stream-notes-edit">
                    <textarea
                      className="stream-notes-edit-textarea"
                      value={editDraft}
                      maxLength={MAX_NOTE_LENGTH}
                      rows={3}
                      onChange={(e) => setEditDraft(e.target.value)}
                      aria-label="Edit note text"
                    />
                    <div className="stream-notes-edit-actions">
                      <button
                        type="button"
                        className="stream-notes-action stream-notes-action--primary"
                        onClick={() => handleSaveEdit(note)}
                        disabled={!editDraft.trim()}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="stream-notes-action"
                        onClick={cancelEdit}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="stream-notes-text">{note.text}</p>
                )}

                {editingId !== note.id && (
                  <div className="stream-notes-item-actions">
                    <button
                      type="button"
                      className="stream-notes-icon-btn"
                      title="Edit note"
                      aria-label="Edit note"
                      onClick={() => startEdit(note)}
                    >
                      <MdEdit size={14} />
                    </button>
                    <button
                      type="button"
                      className={`stream-notes-icon-btn${confirmDeleteId === note.id ? " stream-notes-icon-btn--confirm" : ""}`}
                      title={
                        confirmDeleteId === note.id
                          ? "Click again to delete"
                          : "Delete note"
                      }
                      aria-label={
                        confirmDeleteId === note.id
                          ? "Confirm delete note"
                          : "Delete note"
                      }
                      onClick={() => handleDelete(note)}
                    >
                      {confirmDeleteId === note.id ? (
                        "Delete?"
                      ) : (
                        <MdDeleteOutline size={15} />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {noteStreamKey(note) !== currentStreamKey && (
                <div className="stream-notes-meta-row">
                  <span className="stream-notes-meta">
                    {noteStreamLabel(note)}
                  </span>
                  {vodUrl && (
                    <a
                      className="stream-notes-vod-link"
                      href={vodUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={onOpenVod ? "Open in Mixchat" : undefined}
                      onClick={
                        onOpenVod
                          ? inAppAnchorClick(() =>
                              handleOpenVod(note.vodId, noteVodOffsetMs(note)),
                            )
                          : undefined
                      }
                    >
                      {note.vodId ? "Watch VOD" : "VOD list"}
                    </a>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
