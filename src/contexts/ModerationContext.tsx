import { createContext, useContext } from "react";

export type ModModeTarget = "off" | "twitch" | "youtube" | "kick" | "both";

export interface ModerationContextValue {
  isModerator: boolean;
  /** True when the viewer has the Twitch Lead Moderator badge. */
  isLeadModerator?: boolean;
  /** True when the signed-in viewer owns the selected Twitch channel. */
  isBroadcaster?: boolean;
  modModeActive: boolean;
  compactActions: boolean;
  keepModActionsVisible?: boolean;
  modActionsFirst?: boolean;
  doubleClickConfirmModActions?: boolean;
  isYouTubeModerator?: boolean;
  youtubeModModeActive?: boolean;
  youtubeVideoId?: string | null;
  youtubeOwnChannelId?: string | null;
  onDeleteMessage?: (messageId: string) => void;
  onBanUser?: (userId: string, displayName?: string) => void;
  onTimeoutUser?: (
    userId: string,
    seconds: number,
    displayName?: string,
  ) => void;
  onUntimeoutUser?: (userName: string) => void;
  onWarnUser?: (userName: string) => void;
  onShoutoutUser?: (userName: string) => void;
  onPinMessage?: (messageId: string) => void;
  onDeleteYouTubeMessage?: (messageId: string) => void;
  onBanYouTubeUser?: (channelId: string, displayName?: string) => void;
  onTimeoutYouTubeUser?: (
    channelId: string,
    seconds: number,
    displayName?: string,
  ) => void;
  isKickModerator?: boolean;
  isKickBroadcaster?: boolean;
  kickModModeActive?: boolean;
  onDeleteKickMessage?: (messageId: string) => void;
  onBanKickUser?: (userId: string, displayName?: string) => void;
  onTimeoutKickUser?: (
    userId: string,
    seconds: number,
    displayName?: string,
  ) => void;
  onUntimeoutKickUser?: (userId: string, displayName?: string) => void;
  onSetModMode?: (target: ModModeTarget) => void;
}

export const ModerationContext = createContext<ModerationContextValue>({
  isModerator: false,
  isLeadModerator: false,
  isBroadcaster: false,
  modModeActive: false,
  compactActions: false,
  keepModActionsVisible: false,
  modActionsFirst: false,
  doubleClickConfirmModActions: false,
  isYouTubeModerator: false,
  youtubeModModeActive: false,
  youtubeVideoId: null,
  youtubeOwnChannelId: null,
  isKickModerator: false,
  isKickBroadcaster: false,
  kickModModeActive: false,
});

export function useModerationContext() {
  return useContext(ModerationContext);
}
