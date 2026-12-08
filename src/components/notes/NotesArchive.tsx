import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  MdClose,
  MdDeleteOutline,
  MdEditNote,
  MdPlayArrow,
  MdSearch,
} from "react-icons/md";
import { FaYoutube } from "react-icons/fa";
import { isPlainLeftClick } from "../../lib/click";
import {
  elapsedFor,
  formatElapsed,
  mixchatChannelVodUrl,
  noteStreamKey,
  noteStreamLabel,
  noteMixchatVodUrl,
  noteVodOffsetMs,
  noteVodUrl,
  noteYoutubeUrl,
  youtubeElapsedFor,
  youtubeVideoUrl,
  type StreamNote,
} from "../../lib/notes/types";
import { deleteNote, loadAllNotes, saveNote } from "../../lib/notes/idb";
import { findClosestVodId, type TwitchVideoSummary } from "../../lib/notes/vod";
import "../../styles/NotesArchive.css";

const MAX_RESOLVE_CHANNELS = 20;
const MAX_RESOLVE_YOUTUBE = 20;

interface StreamGroup {
  key: string;
  channel: string;
  label: string;
  vodUrl: string | null;
  vodId: string | null;
  youtubeVideoId: string | null;
  latestMs: number;
  notes: StreamNote[];
}

function groupNotes(notes: StreamNote[]): StreamGroup[] {
  const groups = new Map<string, StreamGroup>();

  for (const note of notes) {
    const key = noteStreamKey(note);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        channel: note.channel,
        label: noteStreamLabel(note),
        vodUrl: noteVodUrl(note),
        vodId: note.vodId,
        youtubeVideoId: note.youtubeVideoId,
        latestMs: note.timestampMs,
        notes: [],
      };
      groups.set(key, group);
    }
    group.notes.push(note);
    // The group button should be as precise as the notes inside it: the newest
    // note may lack a resolved VOD id while an older one already has it.
    if (!group.vodId && note.vodId) group.vodId = note.vodId;
    if (!group.vodUrl) group.vodUrl = noteVodUrl(note);
    if (!group.youtubeVideoId && note.youtubeVideoId) {
      group.youtubeVideoId = note.youtubeVideoId;
    }
    group.latestMs = Math.max(group.latestMs, note.timestampMs);
  }

  for (const group of groups.values()) {
    group.notes.sort((a, b) => b.timestampMs - a.timestampMs);
  }

  return [...groups.values()].sort((a, b) => b.latestMs - a.latestMs);
}

export default function NotesArchive({
  onClose,
  onOpenVod,
}: {
  /** Renders the archive inside the app modal instead of the standalone page. */
  onClose?: () => void;
  /**
   * Opens a note's VOD in the mounted viewer instead of navigating away.
   * Returns false to keep the link's normal navigation.
   */
  onOpenVod?: (
    channel: string,
    vodId: string | null,
    offsetMs: number | null,
  ) => boolean;
}) {
  const [notes, setNotes] = useState<StreamNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolvingChannelsRef = useRef(new Set<string>());
  const resolvingYoutubeRef = useRef(new Set<string>());
  const notesRef = useRef<StreamNote[]>([]);
  notesRef.current = notes;

  useEffect(() => {
    let cancelled = false;
    loadAllNotes()
      .then((list) => {
        if (!cancelled) setNotes(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live notes have no VOD id until the broadcast ends. Resolve the closest
  // archive once per channel so their timestamps can jump into the VOD.
  useEffect(() => {
    if (loading) return;

    const pending = new Map<string, StreamNote[]>();
    for (const note of notesRef.current) {
      if (note.vodId || note.streamStartMs === null) continue;
      if (resolvingChannelsRef.current.has(note.channel)) continue;
      const list = pending.get(note.channel) ?? [];
      list.push(note);
      pending.set(note.channel, list);
    }
    if (pending.size === 0) return;

    const channels = [...pending.keys()].slice(0, MAX_RESOLVE_CHANNELS);
    for (const channel of channels) {
      resolvingChannelsRef.current.add(channel);
    }

    void Promise.all(
      channels.map(async (channel) => {
        const channelNotes = pending.get(channel) ?? [];
        if (channelNotes.length === 0) return;
        try {
          const res = await fetch(
            `/api/twitch-videos?login=${encodeURIComponent(channel)}`,
          );
          // Anonymous viewers have no Twitch token, so this 401s. Their notes
          // keep the channel VOD list fallback.
          if (!res.ok) return;
          const data = (await res.json()) as {
            videos?: TwitchVideoSummary[];
          };
          const videos = Array.isArray(data.videos) ? data.videos : [];
          const updates = new Map<string, string>();
          for (const note of channelNotes) {
            if (note.streamStartMs === null) continue;
            const vodId = findClosestVodId(videos, note.streamStartMs);
            if (vodId) updates.set(note.id, vodId);
          }
          if (updates.size === 0) return;

          const updated: StreamNote[] = [];
          for (const note of notesRef.current) {
            const vodId = updates.get(note.id);
            if (!vodId) continue;
            updated.push({
              ...note,
              vodId,
              updatedAt: new Date().toISOString(),
            });
          }
          if (updated.length === 0) return;

          const byId = new Map(updated.map((note) => [note.id, note]));
          setNotes((prev) => prev.map((note) => byId.get(note.id) ?? note));
          for (const note of updated) void saveNote(note);
        } catch {
          // Keep the channel VOD list fallback.
        }
      }),
    );
  }, [loading]);

  // Old notes may have a YouTube video id without its actual start time. Fetch
  // it so their timestamp links use the YouTube offset, not the Twitch offset.
  useEffect(() => {
    if (loading) return;

    const pending = new Map<string, StreamNote[]>();
    for (const note of notesRef.current) {
      if (!note.youtubeVideoId || note.youtubeStartMs !== null) continue;
      if (resolvingYoutubeRef.current.has(note.youtubeVideoId)) continue;
      const list = pending.get(note.youtubeVideoId) ?? [];
      list.push(note);
      pending.set(note.youtubeVideoId, list);
    }
    if (pending.size === 0) return;

    const videoIds = [...pending.keys()].slice(0, MAX_RESOLVE_YOUTUBE);
    for (const videoId of videoIds) {
      resolvingYoutubeRef.current.add(videoId);
    }

    void Promise.all(
      videoIds.map(async (videoId) => {
        const videoNotes = pending.get(videoId) ?? [];
        if (videoNotes.length === 0) return;
        try {
          const res = await fetch(
            `/api/youtube-video-start?videoId=${encodeURIComponent(videoId)}`,
          );
          if (!res.ok) return;
          const data = (await res.json()) as { startedAt?: unknown };
          if (
            typeof data.startedAt !== "number" ||
            !Number.isFinite(data.startedAt)
          ) {
            return;
          }
          const startedAt = data.startedAt;

          const updated: StreamNote[] = [];
          for (const note of notesRef.current) {
            if (
              note.youtubeVideoId !== videoId ||
              note.youtubeStartMs !== null
            ) {
              continue;
            }
            updated.push({
              ...note,
              youtubeStartMs: startedAt,
              updatedAt: new Date().toISOString(),
            });
          }
          if (updated.length === 0) return;

          const byId = new Map(updated.map((note) => [note.id, note]));
          setNotes((prev) => prev.map((note) => byId.get(note.id) ?? note));
          for (const note of updated) void saveNote(note);
        } catch {
          // Leave the note without a YouTube timestamp link.
        }
      }),
    );
  }, [loading]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((note) => {
      return (
        note.text.toLowerCase().includes(q) ||
        note.channel.toLowerCase().includes(q) ||
        (note.streamTitle ?? "").toLowerCase().includes(q)
      );
    });
  }, [notes, query]);

  const groups = useMemo(() => groupNotes(filteredNotes), [filteredNotes]);

  // In-app opening is an optimization: the anchor keeps its deep-link href, so
  // a modified click (or a viewer on another channel) still navigates normally.
  const openVodLink = useCallback(
    (
      event: ReactMouseEvent<HTMLAnchorElement>,
      channel: string,
      vodId: string | null,
      offsetMs: number | null,
    ) => {
      if (!onOpenVod || !isPlainLeftClick(event)) return;
      if (onOpenVod(channel, vodId, offsetMs)) event.preventDefault();
    },
    [onOpenVod],
  );

  const handleDelete = useCallback(
    (id: string) => {
      if (confirmDeleteId !== id) {
        setConfirmDeleteId(id);
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = setTimeout(
          () => setConfirmDeleteId(null),
          3000,
        );
        return;
      }
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmDeleteId(null);
      setNotes((prev) => prev.filter((note) => note.id !== id));
      void deleteNote(id);
    },
    [confirmDeleteId],
  );

  return (
    <div
      className={`notes-archive${onClose ? " notes-archive--modal" : ""}`}
    >
      <header className="notes-archive-header">
        <div className="notes-archive-heading">
          <MdEditNote size={28} className="notes-archive-heading-icon" />
          <div>
            <h1 id="notes-archive-title" className="notes-archive-title">
              Stream notes
            </h1>
            <p className="notes-archive-subtitle">
              Notes saved on this device, grouped by stream. Open a VOD to
              revisit the moment.
            </p>
          </div>
        </div>
        {onClose ? (
          <button
            type="button"
            className="notes-archive-back notes-archive-close"
            onClick={onClose}
            title="Close stream notes"
          >
            <MdClose size={14} />
            Close
          </button>
        ) : (
          <a className="notes-archive-back" href="/">
            Back to Mixchat
          </a>
        )}
      </header>

      <div className="notes-archive-search">
        <MdSearch size={16} className="notes-archive-search-icon" />
        <input
          type="search"
          className="notes-archive-search-input"
          placeholder="Search notes, channels or streams"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search stream notes"
        />
        <span className="notes-archive-count">
          {notes.length} note{notes.length === 1 ? "" : "s"}
        </span>
      </div>

      {loading && (
        <p className="notes-archive-state" role="status">
          Loading notes...
        </p>
      )}

      {!loading && notes.length === 0 && (
        <div className="notes-archive-state">
          <p>No stream notes saved yet.</p>
          <p>
            Open a channel on <a href="/">Mixchat</a> and use the notes button
            in the chat header to capture a moment.
          </p>
        </div>
      )}

      {!loading && notes.length > 0 && groups.length === 0 && (
        <p className="notes-archive-state">No notes match your search.</p>
      )}

      <div className="notes-archive-groups">
        {groups.map((group) => (
          <section key={group.key} className="notes-archive-group">
            <header className="notes-archive-group-header">
              <div className="notes-archive-group-info">
                <h2 className="notes-archive-group-title">{group.label}</h2>
                <span className="notes-archive-group-meta">
                  <a
                    href={`https://www.twitch.tv/${encodeURIComponent(group.channel)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {group.channel}
                  </a>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {group.notes.length} note
                    {group.notes.length === 1 ? "" : "s"}
                  </span>
                </span>
              </div>
              <div className="notes-archive-group-actions">
                {group.vodUrl && (
                  <a
                    className="notes-archive-vod"
                    href={mixchatChannelVodUrl(group.channel, group.vodId)}
                    title={
                      group.vodId
                        ? "Watch this VOD in Mixchat"
                        : "Open this channel's VODs in Mixchat"
                    }
                    onClick={(event) =>
                      openVodLink(event, group.channel, group.vodId, null)
                    }
                  >
                    <MdPlayArrow size={13} />
                    {group.vodId ? "Watch VOD" : "View VODs"}
                  </a>
                )}
                {group.youtubeVideoId && (
                  <a
                    className="notes-archive-vod notes-archive-youtube"
                    href={youtubeVideoUrl(group.youtubeVideoId)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FaYoutube size={13} />
                    Watch on YouTube
                  </a>
                )}
              </div>
            </header>

            <ul className="notes-archive-list">
              {group.notes.map((note) => {
                const vodMomentUrl = noteMixchatVodUrl(note);
                const youtubeTimeUrl = noteYoutubeUrl(note);
                return (
                  <li key={note.id} className="notes-archive-note">
                    {note.hasTimestamp && (
                      <div className="notes-archive-time-group">
                        {vodMomentUrl ? (
                          <a
                            className="notes-archive-time notes-archive-time--link"
                            href={vodMomentUrl}
                            title={
                              note.vodId
                                ? "Watch this VOD at this time in Mixchat"
                                : "Open this channel's VODs in Mixchat"
                            }
                            onClick={(event) =>
                              openVodLink(
                                event,
                                note.channel,
                                note.vodId,
                                noteVodOffsetMs(note),
                              )
                            }
                          >
                            {formatElapsed(elapsedFor(note))}
                          </a>
                        ) : (
                          <span className="notes-archive-time">
                            {formatElapsed(elapsedFor(note))}
                          </span>
                        )}
                        {youtubeTimeUrl && (
                          <a
                            className="notes-archive-time notes-archive-time--youtube"
                            href={youtubeTimeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open YouTube stream at this time"
                          >
                            <FaYoutube size={11} />
                            {formatElapsed(youtubeElapsedFor(note) ?? 0)}
                          </a>
                        )}
                      </div>
                    )}
                    <p className="notes-archive-note-text">{note.text}</p>
                    <button
                      type="button"
                      className={`notes-archive-delete${
                        confirmDeleteId === note.id
                          ? " notes-archive-delete--confirm"
                          : ""
                      }`}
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
                      onClick={() => handleDelete(note.id)}
                    >
                      {confirmDeleteId === note.id ? (
                        "Delete?"
                      ) : (
                        <MdDeleteOutline size={15} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
