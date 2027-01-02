import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface CategoryInfo {
  name: string;
  coverUrl: string | null;
  releaseDate: string | null;
  genres: string[];
  summary: string | null;
}

interface CategoryInfoPopoverProps {
  name: string;
  children: ReactNode;
}

const HOVER_DELAY_MS = 220;
const POPUP_WIDTH = 340;
const POPUP_HEIGHT = 170;
const VIEWPORT_MARGIN = 8;

function formatReleaseDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function CategoryInfoPopover({
  name,
  children,
}: CategoryInfoPopoverProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const fetchedRef = useRef(false);
  const requestIdRef = useRef(0);
  const [info, setInfo] = useState<CategoryInfo | null>(null);
  const [visible, setVisible] = useState(false);
  const [placement, setPlacement] = useState<{
    left: number;
    top: number;
    above: boolean;
  } | null>(null);

  const enabled = name.trim().length > 0;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePlacement = useCallback((): boolean => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const maxLeft = Math.max(
      VIEWPORT_MARGIN,
      window.innerWidth - POPUP_WIDTH - VIEWPORT_MARGIN,
    );
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft));
    const above =
      rect.bottom + POPUP_HEIGHT > window.innerHeight &&
      rect.top > POPUP_HEIGHT;
    setPlacement({
      left,
      top: above ? rect.top - 8 : rect.bottom + 8,
      above,
    });
    return true;
  }, []);

  const requestInfo = useCallback(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    const requestId = ++requestIdRef.current;
    fetch(`/api/category-info?name=${encodeURIComponent(name)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CategoryInfo | null) => {
        if (requestId !== requestIdRef.current || !data) return;
        setInfo(data);
        if (hoveredRef.current && updatePlacement()) setVisible(true);
      })
      .catch(() => {
        if (requestId === requestIdRef.current) fetchedRef.current = false;
      });
  }, [name, updatePlacement]);

  const handleEnter = () => {
    if (!enabled) return;
    hoveredRef.current = true;
    clearTimer();
    timerRef.current = window.setTimeout(
      () => {
        timerRef.current = null;
        if (!hoveredRef.current) return;
        if (info) {
          if (updatePlacement()) setVisible(true);
          return;
        }
        requestInfo();
      },
      info ? 80 : HOVER_DELAY_MS,
    );
  };

  const handleLeave = () => {
    hoveredRef.current = false;
    clearTimer();
    setVisible(false);
  };

  useEffect(() => {
    requestIdRef.current += 1;
    fetchedRef.current = false;
    hoveredRef.current = false;
    setInfo(null);
    setVisible(false);
    setPlacement(null);
    return () => {
      clearTimer();
      requestIdRef.current += 1;
      hoveredRef.current = false;
    };
  }, [name, clearTimer]);

  const metaParts: string[] = [];
  if (info?.releaseDate) {
    metaParts.push(formatReleaseDate(info.releaseDate));
  }
  if (info?.genres?.length) {
    metaParts.push(info.genres.join(", "));
  }

  return (
    <>
      <span
        ref={triggerRef}
        className="category-info-trigger"
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        onFocus={handleEnter}
        onBlur={handleLeave}
      >
        {children}
      </span>
      {enabled &&
        visible &&
        info &&
        placement &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="category-info-popover"
            className="category-info-popover"
            role="tooltip"
            style={{
              left: placement.left,
              top: placement.top,
              width: POPUP_WIDTH,
              transform: placement.above ? "translateY(-100%)" : undefined,
            }}
          >
            {info.coverUrl ? (
              <img
                className="category-info-cover"
                src={info.coverUrl}
                alt={`${info.name} cover`}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div
                className="category-info-cover category-info-cover--placeholder"
                aria-hidden="true"
              >
                {info.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="category-info-body">
              <div className="category-info-name">{info.name}</div>
              {metaParts.length > 0 && (
                <div className="category-info-meta">
                  {metaParts.join(" \u00b7 ")}
                </div>
              )}
              {info.summary && (
                <div className="category-info-summary">{info.summary}</div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
