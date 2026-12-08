import { useEffect, useRef, useState } from "react";
import {
  openExternalUrl,
  youtubeChatDetach,
  youtubeChatPopoutUrl,
  youtubeChatSync,
  type YouTubeChatRect,
} from "../../../lib/desktopShell";
import "../../../styles/chat/DesktopYouTubeChat.css";

/**
 * Placeholder for the shell-owned YouTube popout window. The real page is a
 * native window placed over this rectangle, so this element only tracks layout
 * and stays behind it.
 */
export default function DesktopYouTubeChat({ videoId }: { videoId: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const MAX_SYNC_ATTEMPTS = 3;
    let frame = 0;
    let lastPlaced = "";
    let pendingKey = "";
    let attempts = 0;
    let syncInFlight = false;
    let cancelled = false;

    const sync = () => {
      frame = 0;
      if (cancelled || syncInFlight) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const box: YouTubeChatRect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      const key = `${videoId}:${box.x},${box.y},${box.width},${box.height}`;
      if (key === lastPlaced) return;
      if (key !== pendingKey) {
        pendingKey = key;
        attempts = 0;
      }
      if (attempts >= MAX_SYNC_ATTEMPTS) return;
      attempts += 1;
      syncInFlight = true;
      youtubeChatSync(videoId, box)
        .then(() => {
          if (cancelled) return;
          lastPlaced = key;
          setError(null);
        })
        .catch((reason: unknown) => {
          if (cancelled) return;
          setError(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => {
          syncInFlight = false;
        });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(host);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    // The stream panel above the chat can change height without resizing this
    // element, so poll the position a few times per second.
    const timer = window.setInterval(schedule, 250);
    schedule();

    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.clearInterval(timer);
      void youtubeChatDetach();
    };
  }, [videoId]);

  return (
    <div ref={hostRef} className="yt-chat-desktop">
      {error ? (
        <div className="yt-chat-desktop-error">
          <p>Could not open the official YouTube chat.</p>
          <button
            type="button"
            onClick={() => void openExternalUrl(youtubeChatPopoutUrl(videoId))}
            className="yt-chat-desktop-action"
          >
            Open in browser
          </button>
        </div>
      ) : (
        <p>Opening the official YouTube chat…</p>
      )}
    </div>
  );
}
