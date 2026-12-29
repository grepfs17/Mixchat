import { TikTokMessageContent } from "../shared/TikTokMessageContent";
import type { UnifiedEntry, TikTokMessage } from "./types";

interface TikTokMessageItemProps {
  entry: UnifiedEntry;
  index: number;
  onTouchStart: (entry: UnifiedEntry) => void;
  onTouchEnd: (entry: UnifiedEntry) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onContextMenu?: (x: number, y: number, entry: UnifiedEntry) => void;
  onUsernameClick?: (
    e: React.MouseEvent,
    author: string,
    avatar?: string,
  ) => void;
  showFirstMessage?: boolean;
}

export function TikTokMessageItem({
  entry,
  index,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
  onUsernameClick,
  showFirstMessage = false,
}: TikTokMessageItemProps) {
  const msg = entry.msg as TikTokMessage;

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!onContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    onContextMenu(e.clientX, e.clientY, entry);
  };

  return (
    <TikTokMessageContent
      msg={msg}
      index={index}
      showPlatformTag
      variant="unified"
      onTouchStart={() => onTouchStart(entry)}
      onTouchEnd={() => onTouchEnd(entry)}
      onTouchMove={onTouchMove}
      onContextMenu={onContextMenu ? handleContextMenu : undefined}
      onUsernameClick={onUsernameClick}
      showFirstMessage={showFirstMessage}
    />
  );
}
