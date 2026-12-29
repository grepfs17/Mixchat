import { TWITCH_CHAT_MESSAGE_LIMIT } from "../../../lib/constants";

/* Only surface the counter while there is still room to react. */
const VISIBLE_AT = TWITCH_CHAT_MESSAGE_LIMIT - 100;
const WARN_AT = TWITCH_CHAT_MESSAGE_LIMIT - 25;

interface TwitchCharCounterProps {
  /** Length of the message as it will be sent (trimmed). */
  length: number;
}

export default function TwitchCharCounter({ length }: TwitchCharCounterProps) {
  if (length < VISIBLE_AT) return null;

  const overLimit = length > TWITCH_CHAT_MESSAGE_LIMIT;
  const remaining = TWITCH_CHAT_MESSAGE_LIMIT - length;
  const tone = overLimit
    ? " over-limit"
    : length >= WARN_AT
      ? " near-limit"
      : "";

  return (
    <span
      className={`twitch-char-counter${tone}`}
      title={
        overLimit
          ? `Twitch messages are limited to ${TWITCH_CHAT_MESSAGE_LIMIT} characters`
          : `${remaining} character${remaining === 1 ? "" : "s"} left`
      }
      aria-label={
        overLimit
          ? `Message is ${-remaining} character${remaining === -1 ? "" : "s"} over the Twitch limit`
          : `${remaining} character${remaining === 1 ? "" : "s"} left`
      }
    >
      {length}/{TWITCH_CHAT_MESSAGE_LIMIT}
    </span>
  );
}
