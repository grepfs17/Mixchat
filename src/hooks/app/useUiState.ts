import { useEffect, useState } from "react";

const WIDE_SCREEN_MIN_WIDTH = 1366;

export type UseUiStateResult = {
  leftColumnVisible: boolean | undefined;
  setLeftColumnVisible: React.Dispatch<
    React.SetStateAction<boolean | undefined>
  >;
  showWatchlistManager: boolean;
  setShowWatchlistManager: React.Dispatch<React.SetStateAction<boolean>>;
  showYoutubeLinker: boolean;
  setShowYoutubeLinker: React.Dispatch<React.SetStateAction<boolean>>;
  showTikTokLinker: boolean;
  setShowTikTokLinker: React.Dispatch<React.SetStateAction<boolean>>;
  showKickLinker: boolean;
  setShowKickLinker: React.Dispatch<React.SetStateAction<boolean>>;
};

export function useUiState(): UseUiStateResult {
  const [leftColumnVisible, setLeftColumnVisible] = useState<
    boolean | undefined
  >(undefined);
  const [showWatchlistManager, setShowWatchlistManager] = useState(false);
  const [showYoutubeLinker, setShowYoutubeLinker] = useState(false);
  const [showTikTokLinker, setShowTikTokLinker] = useState(false);
  const [showKickLinker, setShowKickLinker] = useState(false);

  // Initialise and only force the sidebar open when the viewport crosses from
  // narrow to wide. Minimizing reports a zero width and restoring returns to
  // the same width, so only reacting to that crossing keeps a collapsed
  // sidebar collapsed across minimize/restore. On narrow screens the user is
  // left in whatever state they chose (so the mobile hamburger button keeps
  // working and the virtual-keyboard resize doesn't slam the sidebar shut).
  useEffect(() => {
    let lastWidth = window.innerWidth;
    setLeftColumnVisible(lastWidth >= WIDE_SCREEN_MIN_WIDTH);

    const handleResize = () => {
      const width = window.innerWidth;
      if (width === 0) return;
      const wasWide = lastWidth >= WIDE_SCREEN_MIN_WIDTH;
      const isWide = width >= WIDE_SCREEN_MIN_WIDTH;
      lastWidth = width;
      if (isWide && !wasWide) {
        setLeftColumnVisible(true);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Pin the viewport height once on mount so the stream embed is immune to
  // the mobile virtual keyboard resizing the layout viewport.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--initial-vh-px",
      `${window.innerHeight}px`,
    );
  }, []);

  return {
    leftColumnVisible,
    setLeftColumnVisible,
    showWatchlistManager,
    setShowWatchlistManager,
    showYoutubeLinker,
    setShowYoutubeLinker,
    showTikTokLinker,
    setShowTikTokLinker,
    showKickLinker,
    setShowKickLinker,
  };
}
