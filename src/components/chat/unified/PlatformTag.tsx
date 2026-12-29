import { FaTiktok, FaTwitch, FaYoutube } from "react-icons/fa";

export function PlatformTag({
  source,
}: {
  source: "twitch" | "youtube" | "tiktok";
}) {
  const label =
    source === "twitch"
      ? "Twitch"
      : source === "youtube"
        ? "YouTube"
        : "TikTok";
  return (
    <span title={label} className={`platform-tag ${source}`}>
      {source === "twitch" ? (
        <FaTwitch size={14} />
      ) : source === "youtube" ? (
        <FaYoutube size={14} />
      ) : (
        <FaTiktok size={13} />
      )}
    </span>
  );
}
