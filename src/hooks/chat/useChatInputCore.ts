import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { TwitchMessage, EmoteAutocompleteMode } from "../../lib/types";
import { searchEmotes, recordEmoteUsageFromText } from "../../lib/emotes";
import { searchEmojis, type EmojiEntry } from "../../lib/emojiShortcodes";
import { MOD_COMMANDS } from "../../lib/constants";
import { isMobileDevice } from "../../lib/device";
import { useEmotes } from "./useEmotes";
import { useSlowMode } from "./useSlowMode";
import { useInsertAtCursor } from "./useInsertAtCursor";
import { useAutocompleteMenu } from "./useAutocompleteMenu";
import { useAutocomplete, type UseAutocompleteReturn } from "./useAutocomplete";

interface YTMessageLike {
  author: string;
}

export interface UseChatInputCoreOptions {
  inputRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** Twitch chat messages for @mention authors. */
  chatMessages?: TwitchMessage[];
  /** YouTube chat messages for @mention authors (UnifiedInput only). */
  ytChatMessages?: YTMessageLike[];
  /** Current user's display name (excluded from @mentions). */
  currentUsername?: string;
  /** Whether the current user is a moderator (enables /command autocomplete). */
  isModerator?: boolean;
  /** Loading state. Triggers the refocus effect. */
  isLoading?: boolean;
  /** Reply target id. Triggers the focus effect when set. */
  replyingToId?: string;
  /** Enable Twitch-specific autocomplete (commands). */
  enableTwitchFeatures?: boolean;
  /** Enable the emote autocomplete menu. Defaults to `enableTwitchFeatures`. */
  enableEmoteAutocomplete?: boolean;
  /** When to show the emote autocomplete menu while typing. */
  emoteAutocompleteMode?: EmoteAutocompleteMode;
  /** Enable YouTube emoji :shortcode: autocomplete. */
  enableYoutubeEmoji?: boolean;
  /** Filter @mention autocomplete by source platform. */
  mentionSource?: "twitch" | "youtube" | "both";
  /** Slow-mode wait time (seconds). If set, cooldown starts after send. */
  slowModeWaitTime?: number | null;
  /**
   * Called with the trimmed message text. The hook clears state after unless
   * the callback resolves with `false`.
   */
  onSend: (text: string) => Promise<void | boolean>;
}

export type EmoteACItem = { name: string; url: string; source: string };
export type CommandACItem = {
  name: string;
  usage: string;
  description: string;
};
type UsernameACItem = string;

export interface UseChatInputCoreResult {
  message: string;
  setMessage: React.Dispatch<React.SetStateAction<string>>;

  emotesOrganized: ReturnType<typeof useEmotes>;

  /** Slow-mode cooldown remaining (seconds). */
  slowModeCooldown: number;
  startCooldown: (seconds: number) => void;

  emoteAC: UseAutocompleteReturn<EmoteACItem>;
  emojiAC: UseAutocompleteReturn<EmojiEntry>;
  usernameAC: UseAutocompleteReturn<UsernameACItem>;
  commandAC: UseAutocompleteReturn<CommandACItem>;

  /** Bounding rect of the input for positioning menus. */
  menuRect: DOMRect | null;
  /** Ref for the autocomplete menu container. */
  menuRef: React.RefObject<HTMLDivElement | null>;

  /** Insert text at cursor with optional prefix (e.g. "@"). */
  insertWithPrefix: (name: string, prefix?: string) => void;
  insertAtPosition: (before: string, text: string, after?: string) => void;
  replaceCurrentWord: (text: string) => void;
  /** Prepend an @mention for the given username to the message. */
  insertMention: (username: string) => void;

  /** Stable author names for @mention autocomplete. */
  allAuthors: string[];

  /** Text change handler. Wire to onChange of the input element. */
  handleChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => void;
  /** Keyboard handler. Wire to onKeyDown of the input element. */
  handleKeyDown: (e: React.KeyboardEvent) => void;
  /** Programmatic send (e.g. send button). */
  send: () => Promise<void>;
}

/**
 * Shared autocomplete, send, and keyboard orchestration for MessageInput and
 * UnifiedInput. Each component adds its own platform toggles and pickers.
 */
export function useChatInputCore(
  opts: UseChatInputCoreOptions,
): UseChatInputCoreResult {
  const {
    inputRef,
    chatMessages = [],
    ytChatMessages = [],
    currentUsername = "",
    isModerator = false,
    isLoading = false,
    replyingToId,
    enableTwitchFeatures = true,
    enableEmoteAutocomplete = enableTwitchFeatures,
    enableYoutubeEmoji = false,
    emoteAutocompleteMode = "default",
    mentionSource,
    slowModeWaitTime = null,
    onSend,
  } = opts;

  const [message, setMessage] = useState("");
  const shouldRefocusRef = useRef(false);

  const emotesOrganized = useEmotes();
  const { cooldown: slowModeCooldown, startCooldown } = useSlowMode();

  // ---- Authors for @mention ----
  const allAuthors = useMemo(() => {
    const authorMap = new Map<string, string>();
    if (
      !mentionSource ||
      mentionSource === "twitch" ||
      mentionSource === "both"
    ) {
      for (const msg of chatMessages) {
        const lower = msg.author.toLowerCase();
        const existing = authorMap.get(lower);
        if (
          !existing ||
          (existing === existing.toLowerCase() &&
            msg.author !== msg.author.toLowerCase())
        ) {
          authorMap.set(lower, msg.author);
        }
      }
    }
    if (
      !mentionSource ||
      mentionSource === "youtube" ||
      mentionSource === "both"
    ) {
      for (const m of ytChatMessages) {
        if (m.author) {
          const lower = m.author.toLowerCase();
          if (!authorMap.has(lower)) authorMap.set(lower, m.author);
        }
      }
    }
    return Array.from(authorMap.values());
  }, [chatMessages, ytChatMessages, mentionSource]);

  // ---- Insert at cursor ----
  const {
    insertWithPrefix,
    insertAtPosition,
    replaceCurrentWord,
    insertMention,
  } = useInsertAtCursor({ message, setMessage, inputRef });

  // Ref to `closeAll` so `handleSend` can call it without depending on it
  // (closeAll is defined after the autocomplete instances, which depend on handleSend).
  const closeAllRef = useRef<(() => void) | null>(null);

  // ---- Send ----
  const handleSend = useCallback(async () => {
    const text = message.trim();
    if (!text) return;
    try {
      if (!isMobileDevice()) shouldRefocusRef.current = true;
      const sent = await onSend(text);
      closeAllRef.current?.();
      if (sent === false) return;
      if (enableEmoteAutocomplete) recordEmoteUsageFromText(text);
      setMessage("");
      if (slowModeWaitTime && slowModeWaitTime > 0) {
        startCooldown(slowModeWaitTime);
      }
    } catch (err) {
      console.error("Chat send failed:", err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    message,
    onSend,
    slowModeWaitTime,
    startCooldown,
    enableEmoteAutocomplete,
  ]);

  // ---- Autocomplete instances ----
  const emoteAC = useAutocomplete<EmoteACItem>({
    onSelect: (emote) => {
      insertWithPrefix(emote.name);
    },
    onSend: handleSend,
  });

  const emojiAC = useAutocomplete<EmojiEntry>({
    onSelect: (entry) => {
      const cursor = inputRef.current?.selectionStart ?? message.length;
      const before = message.substring(0, cursor);
      insertAtPosition(before, entry.char);
    },
    onSend: handleSend,
  });

  const usernameAC = useAutocomplete<UsernameACItem>({
    onSelect: (username) => {
      insertWithPrefix(username, "@");
    },
    onSend: handleSend,
  });

  const commandAC = useAutocomplete<CommandACItem>({
    onSelect: (cmd) => {
      replaceCurrentWord(cmd.name);
    },
    onSend: handleSend,
  });

  // ---- Autocomplete menu management ----
  const { menuRect, menuRef, closeAll } = useAutocompleteMenu({
    inputRef,
    autocompleteInstances: [emoteAC, emojiAC, usernameAC, commandAC],
  });

  closeAllRef.current = closeAll;

  // ---- Text change handler ----
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const newMessage = e.target.value;
      setMessage(newMessage);
      const cursorPos = e.target.selectionStart ?? newMessage.length;
      const textBeforeCursor = newMessage.substring(0, cursorPos);
      const lastSpaceIndex = textBeforeCursor.lastIndexOf(" ");
      const currentWord = textBeforeCursor.substring(lastSpaceIndex + 1);

      // YouTube emoji :shortcode:
      if (enableYoutubeEmoji) {
        const lastColon = textBeforeCursor.lastIndexOf(":");
        if (lastColon !== -1) {
          const query = textBeforeCursor.substring(lastColon + 1);
          if (query.length >= 2 && !query.includes(" ")) {
            const matches = searchEmojis(query);
            if (matches.length > 0) {
              closeAll();
              emojiAC.show(matches);
              return;
            }
          }
        }
      }

      // @mention
      if (currentWord.startsWith("@") && currentWord.length > 1) {
        const query = currentWord.substring(1).toLowerCase();
        const matching = allAuthors
          .filter(
            (name) =>
              name.toLowerCase().includes(query) &&
              name.toLowerCase() !== currentUsername.toLowerCase(),
          )
          .sort();
        if (matching.length > 0) {
          closeAll();
          usernameAC.show(matching);
          return;
        }
      }

      // Slash commands (Twitch only)
      if (
        enableTwitchFeatures &&
        isModerator &&
        currentWord.startsWith("/") &&
        lastSpaceIndex === -1
      ) {
        const matching = MOD_COMMANDS.filter((cmd) =>
          cmd.name.startsWith(currentWord.toLowerCase()),
        );
        if (matching.length > 0) {
          closeAll();
          commandAC.show(matching);
          return;
        }
      }

      // Emotes (Twitch, plus opt-in YouTube autocomplete)
      if (enableEmoteAutocomplete) {
        let query = currentWord;
        if (emoteAutocompleteMode === "colon") {
          // "Require the : prefix": only show suggestions once the user
          // types a colon. The colon is stripped from the search query, and
          // typing ":" alone surfaces the top emotes.
          if (!currentWord.startsWith(":")) {
            query = "";
          } else {
            query = currentWord.substring(1);
          }
        }
        const shouldShow =
          emoteAutocompleteMode === "colon"
            ? currentWord.startsWith(":")
            : query.length > 0;
        if (
          shouldShow &&
          !currentWord.startsWith("@") &&
          !currentWord.startsWith("/")
        ) {
          const results = searchEmotes(
            query,
            10,
            emoteAutocompleteMode === "colon",
          );
          if (results.length > 0) {
            closeAll();
            emoteAC.show(results);
            return;
          }
        }
      }

      closeAll();
    },
    [
      enableYoutubeEmoji,
      enableTwitchFeatures,
      enableEmoteAutocomplete,
      emoteAutocompleteMode,
      allAuthors,
      currentUsername,
      isModerator,
      emoteAC,
      emojiAC,
      usernameAC,
      commandAC,
      closeAll,
    ],
  );

  // ---- Keyboard handler ----
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Try each autocomplete in priority order
      if (usernameAC.isOpen) {
        usernameAC.handleKeyDown(e);
        return;
      }
      if (commandAC.isOpen) {
        commandAC.handleKeyDown(e);
        return;
      }
      if (emoteAC.isOpen) {
        emoteAC.handleKeyDown(e);
        return;
      }
      if (emojiAC.isOpen) {
        emojiAC.handleKeyDown(e);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [usernameAC, commandAC, emoteAC, emojiAC, handleSend],
  );

  // ---- Effects ----
  // Refocus after send completes
  useEffect(() => {
    return () => {
      if (shouldRefocusRef.current) inputRef.current?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  useEffect(() => {
    if (!isLoading && shouldRefocusRef.current) {
      shouldRefocusRef.current = false;
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  useEffect(() => {
    if (replyingToId && inputRef.current) inputRef.current.focus();
  }, [replyingToId, inputRef]);

  return {
    message,
    setMessage,
    emotesOrganized,
    slowModeCooldown,
    startCooldown,
    emoteAC,
    emojiAC,
    usernameAC,
    commandAC,
    menuRect,
    menuRef,
    send: handleSend,
    insertWithPrefix,
    insertAtPosition,
    replaceCurrentWord,
    insertMention,
    allAuthors,
    handleChange,
    handleKeyDown,
  };
}
