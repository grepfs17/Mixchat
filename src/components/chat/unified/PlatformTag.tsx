import { FaTiktok, FaTwitch, FaYoutube } from "react-icons/fa";
import { SiKick } from "react-icons/si";

export function PlatformTag({
  source,
}: {
  source: "twitch" | "youtube" | "tiktok" | "kick";
}) {
  const label =
    source === "twitch"
      ? "Twitch"
      : source === "youtube"
        ? "YouTube"
        : source === "kick"
          ? "Kick"
          : "TikTok";
  return (
    <span title={label} className={`platform-tag ${source}`}>
      {source === "twitch" ? (
        <FaTwitch size={14} />
      ) : source === "youtube" ? (
        <FaYoutube size={14} />
      ) : source === "kick" ? (
        <SiKick size={13} />
      ) : (
        <FaTiktok size={13} />
      )}
    </span>
  );
}
