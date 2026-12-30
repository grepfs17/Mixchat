import React, {
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { FaPaperPlane, FaSmile } from "react-icons/fa";
import type { EmoteAutocompleteMode, TwitchMessage } from "../../../lib/types";
import type { KickMessage } from "../../../lib/kickTypes";
import { sendKickChatMessage } from "../../../lib/kickClient";
import { useChatInputCore } from "../../../hooks/chat/useChatInputCore";
import AutocompleteMenu, { MenuItem } from "./AutocompleteMenu";
import EmoteMenu from "../../EmoteMenu";

interface KickMessageInputProps {
  slug: string;
  broadcasterUserId: number;
  chatMessages?: KickMessage[];
  currentUsername?: string;
  emoteAutocompleteMode?: EmoteAutocompleteMode;
  onOptimisticMessage?: (id: string, text: string) => void;
  onOptimisticFailed?: (id: string) => void;
  onError?: (message: string) => void;
  ref?: React.Ref<KickMessageInputHandle>;
}

export interface KickMessageInputHandle {
  insertMention: (username: string) => void;
}

const EMPTY_KICK_MESSAGES: KickMessage[] = [];

const KickMessageInput = ({
  slug,
  broadcasterUserId,
  chatMessages = EMPTY_KICK_MESSAGES,
  currentUsername = "",
  emoteAutocompleteMode = "default",
  onOptimisticMessage,
  onOptimisticFailed,
  onError,
  ref,
}: KickMessageInputProps) => {
  const [sending, setSending] = useState(false);
  const [showEmotePicker, setShowEmotePicker] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const onSend = useCallback(
    async (text: string) => {
      const optimisticId = `optimistic_kick_${Date.now()}_${Math.random()}`;
      onOptimisticMessage?.(optimisticId, text);
      setSending(true);
      try {
        await sendKickChatMessage({
          broadcasterUserId,
          content: text,
        });
        setShowEmotePicker(false);
      } catch (err) {
        console.error("Failed to send Kick message:", err);
        onOptimisticFailed?.(optimisticId);
        onError?.(
          err instanceof Error ? err.message : "Failed to send Kick message",
        );
        throw err;
      } finally {
        setSending(false);
      }
    },
    [broadcasterUserId, onOptimisticMessage, onOptimisticFailed, onError],
  );

  const core = useChatInputCore({
    inputRef,
    chatMessages: chatMessages as unknown as TwitchMessage[],
    currentUsername,
    isLoading: sending,
    enableTwitchFeatures: false,
    enableEmoteAutocomplete: true,
    emoteAutocompleteMode,
    mentionSource: "twitch",
    onSend,
  });

  const { insertMention } = core;
  useImperativeHandle(ref, () => ({ insertMention }), [insertMention]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && e.nativeEvent.isComposing) return;
    core.handleKeyDown(e);
  };

  return (
    <div className="message-input kick-input">
      <div className="input-group kick" style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setShowEmotePicker((open) => !open)}
          disabled={sending}
          className="emote-picker-button"
          title="Browse emotes"
        >
          <FaSmile size={18} />
        </button>
        <input
          ref={inputRef}
          type="text"
          value={core.message}
          onChange={core.handleChange}
          onKeyDown={handleKeyDown}
          placeholder={`Send to Kick (${slug})...`}
          aria-label="Send message to Kick"
          disabled={sending}
          maxLength={500}
          className="message-textarea kick-message-textarea"
          autoComplete="off"
          autoCapitalize="off"
        />
        <button
          type="button"
          className="kick-send-button"
          title="Send"
          aria-label="Send message to Kick"
          disabled={sending || !core.message.trim()}
          onClick={() => void core.send()}
        >
          <FaPaperPlane size={14} />
        </button>
      </div>

      <AutocompleteMenu
        isOpen={core.emoteAC.isOpen}
        results={core.emoteAC.results}
        selectedIndex={core.emoteAC.selectedIndex}
        menuRect={core.menuRect}
        menuRef={core.menuRef}
        onSelect={core.emoteAC.select}
        renderItem={(emote, index, isSelected) => (
          <MenuItem
            key={`${emote.source}-${emote.name}`}
            index={index}
            isSelected={isSelected}
            onSelect={core.emoteAC.select}
            title={emote.name}
          >
            <img
              src={emote.url}
              alt={emote.name}
              style={{ width: 32, height: 32 }}
            />
            <div className="autocomplete-item-info">
              <span className="autocomplete-item-name">{emote.name}</span>
              <span className="autocomplete-item-type">{emote.source}</span>
            </div>
          </MenuItem>
        )}
      />

      <AutocompleteMenu
        isOpen={core.usernameAC.isOpen}
        results={core.usernameAC.results}
        selectedIndex={core.usernameAC.selectedIndex}
        menuRect={core.menuRect}
        menuRef={core.menuRef}
        onSelect={core.usernameAC.select}
        renderItem={(username, index, isSelected) => (
          <MenuItem
            key={username}
            index={index}
            isSelected={isSelected}
            onSelect={core.usernameAC.select}
            style={{ fontSize: "0.95rem" }}
          >
            @{username}
          </MenuItem>
        )}
      />

      <EmoteMenu
        emotes={core.emotesOrganized}
        onSelectEmote={(name) => {
          core.insertWithPrefix(name);
          setShowEmotePicker(false);
        }}
        isOpen={showEmotePicker}
        onClose={() => setShowEmotePicker(false)}
      />
    </div>
  );
};

export default KickMessageInput;
