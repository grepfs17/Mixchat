import { useEffect, useRef, useState } from "react";
import {
  openExternalUrl,
  youtubeChatDetach,
  youtubeChatPopoutUrl,
  youtubeChatSync,
  type YouTubeChatRect,
} from "../../../lib/desktopShell";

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
    let frame = 0;
    let last = "";
    let cancelled = false;

    const sync = () => {
      frame = 0;
      if (cancelled) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const box: YouTubeChatRect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      const key = `${videoId}:${box.x},${box.y},${box.width},${box.height}`;
      if (key === last) return;
      last = key;
      youtubeChatSync(videoId, box)
        .then(() => setError(null))
        .catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : String(reason));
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
    <div
      ref={hostRef}
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
        background: "#0f0f0f",
        color: "#aaa",
        fontSize: "12px",
        textAlign: "center",
      }}
    >
      {error ? (
        <div>
          <p style={{ margin: "0 0 8px" }}>
            Could not open the official YouTube chat.
          </p>
          <button
            type="button"
            onClick={() => void openExternalUrl(youtubeChatPopoutUrl(videoId))}
            style={{
              background: "#333",
              color: "#fff",
              border: "none",
              borderRadius: "0px",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: "12px",
            }}
          >
            Open in browser
          </button>
        </div>
      ) : (
        <p style={{ margin: 0 }}>Opening the official YouTube chat…</p>
      )}
    </div>
  );
}
