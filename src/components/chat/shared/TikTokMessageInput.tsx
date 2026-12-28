import React, {
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { FaPaperPlane } from "react-icons/fa";
import { sendTikTokChatMessage } from "../../../lib/tiktokChat";

interface TikTokMessageInputProps {
  username: string;
  channelName: string;
  onOptimisticMessage?: (id: string, text: string) => void;
  onOptimisticFailed?: (id: string) => void;
  onError?: (message: string) => void;
  ref?: React.Ref<TikTokMessageInputHandle>;
}

export interface TikTokMessageInputHandle {
  insertMention: (username: string) => void;
}

const TikTokMessageInput = ({
  username,
  channelName,
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  ref,
}: TikTokMessageInputProps) => {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const insertMention = useCallback((name: string) => {
    const mention = name.startsWith("@") ? name : `@${name}`;
    setMessage((prev) => {
      const next = prev ? `${prev} ${mention}` : `${mention} `;
      return next;
    });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  useImperativeHandle(ref, () => ({ insertMention }), [insertMention]);

  const handleSend = useCallback(async () => {
    const text = message.trim();
    if (!text || !username) return;
    const optimisticId = `optimistic_tt_${Date.now()}_${Math.random()}`;
    onOptimisticMessage?.(optimisticId, text);
    setMessage("");
    setSending(true);
    try {
      await sendTikTokChatMessage(username, text, channelName);
    } catch (err) {
      console.error("Failed to send TikTok message:", err);
      onOptimisticFailed?.(optimisticId);
      setMessage(text);
      onError?.(
        err instanceof Error
          ? err.message
          : "Failed to send TikTok message",
      );
    } finally {
      setSending(false);
    }
  }, [
    message,
    username,
    channelName,
    onOptimisticMessage,
    onOptimisticFailed,
    onError,
  ]);

  return (
    <div className="message-input">
      <div className="input-group tt-input-group">
        <input
          ref={inputRef}
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              void handleSend();
            }
          }}
          placeholder="Send to TikTok..."
          aria-label="Send message to TikTok"
          disabled={sending}
          className="message-textarea"
        />
        <button
          type="button"
          className="tt-send-button"
          title="Send"
          aria-label="Send message to TikTok"
          disabled={sending || !message.trim()}
          onClick={() => void handleSend()}
        >
          <FaPaperPlane size={14} />
        </button>
      </div>
    </div>
  );
};

export default TikTokMessageInput;
