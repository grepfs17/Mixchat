import { useEffect, useRef } from "react";

interface YouTubeBanDialogProps {
  channelId: string;
  username: string;
  videoId?: string | null;
  onConfirm: (channelId: string, username: string) => void;
  /** Runs the channel-wide "Hide user from channel" InnerTube action. */
  onHideFromChannel?: (channelId: string, username: string) => void;
  /** Opens the desktop YouTube bridge that runs the channel-wide action. */
  onOpenBridge?: () => void;
  onClose: () => void;
}

/**
 * YouTube bans through the Data API are scoped to the current live chat.
 * This confirmation makes that limitation explicit before the request runs,
 * and offers the channel-wide hide action that InnerTube supports.
 */
export default function YouTubeBanDialog({
  channelId,
  username,
  videoId,
  onConfirm,
  onHideFromChannel,
  onOpenBridge,
  onClose,
}: YouTubeBanDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const openChatPopout = () => {
    if (!videoId) return;
    window.open(
      `https://www.youtube.com/live_chat?is_popout=1&dark_theme=1&v=${encodeURIComponent(videoId)}`,
      "yt-chat-popout",
      "width=400,height=600,noopener,noreferrer",
    );
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open && typeof el.showModal === "function") el.showModal();
    cancelRef.current?.focus();
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClose = () => onClose();
    el.addEventListener("close", handleClose);
    return () => el.removeEventListener("close", handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className="yt-timeout-dialog"
      aria-labelledby="yt-ban-dialog-title"
    >
      <div className="yt-timeout-title" id="yt-ban-dialog-title">
        Ban {username}?
      </div>
      <p className="yt-ban-dialog-note">
        {onHideFromChannel
          ? "YouTube's Data API can only ban this user from the current live stream. Hide user from channel removes them from your channel and this chat. Open the YouTube bridge first and keep it signed in so it can run the action."
          : "YouTube's Data API can only ban this user from the current live stream. It cannot hide the user from your channel. To hide them across your channel, open the YouTube chat popout and choose Hide user on this channel."}
      </p>
      {onHideFromChannel ? (
        <>
          {videoId && onOpenBridge && (
            <button
              type="button"
              className="yt-ban-dialog-popout"
              onClick={onOpenBridge}
            >
              Open YouTube bridge
            </button>
          )}
          <button
            type="button"
            className="yt-ban-dialog-popout"
            onClick={() => onHideFromChannel(channelId, username)}
          >
            Hide user from channel
          </button>
        </>
      ) : (
        videoId && (
          <button
            type="button"
            className="yt-ban-dialog-popout"
            onClick={openChatPopout}
          >
            Open YouTube chat popout
          </button>
        )
      )}
      <div className="yt-timeout-actions">
        <button
          type="button"
          ref={cancelRef}
          className="yt-timeout-btn yt-timeout-btn--cancel"
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="yt-timeout-btn yt-timeout-btn--ok"
          onClick={() => onConfirm(channelId, username)}
        >
          Ban for this stream
        </button>
      </div>
    </dialog>
  );
}
