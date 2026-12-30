import { KickMessageContent } from "../shared/KickMessageContent";
import type { UnifiedEntry, KickMessage } from "./types";

interface KickMessageItemProps {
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
  onOpenTimeout?: (userId: string, username: string) => void;
  onScrollToMessage?: (id: string) => void;
  showFirstMessage?: boolean;
}

export function KickMessageItem({
  entry,
  index,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  onContextMenu,
  onUsernameClick,
  onOpenTimeout,
  onScrollToMessage,
  showFirstMessage = false,
}: KickMessageItemProps) {
  const msg = entry.msg as KickMessage;
  const handleContextMenu = (e: React.MouseEvent) => {
    if (!onContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    onContextMenu(e.clientX, e.clientY, entry);
  };
  return (
    <KickMessageContent
      msg={msg}
      index={index}
      showPlatformTag
      variant="unified"
      onTouchStart={() => onTouchStart(entry)}
      onTouchEnd={() => onTouchEnd(entry)}
      onTouchMove={onTouchMove}
      onContextMenu={onContextMenu ? handleContextMenu : undefined}
      onUsernameClick={onUsernameClick}
      onOpenTimeout={onOpenTimeout}
      onScrollToMessage={onScrollToMessage}
      showFirstMessage={showFirstMessage}
    />
  );
}
