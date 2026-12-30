import { useCallback, useEffect, useRef, useState } from "react";
import {
  MdClose,
  MdBarChart,
  MdContentCopy,
  MdCheck,
  MdExpandMore,
  MdExpandLess,
  MdRefresh,
  MdVisibilityOff,
} from "react-icons/md";
import { FaTiktok, FaTwitch, FaYoutube } from "react-icons/fa";
import { SiKick } from "react-icons/si";
import type { Platform } from "../../../lib/types";
import {
  CHAT_STATS_WINDOWS,
  type ChatStatEntry,
  type ChatStatUser,
  type ChatStatsResult,
  type ChatStatsWindow,
} from "../../../lib/chatStats";
import "../../../styles/chat/ChatStatsOverlay.css";

export interface IgnoredUserStats {
  count: number;
  displayName: string;
  authorAvatar?: string;
  platform: Platform;
}

interface ChatStatsOverlayProps {
  stats: ChatStatsResult;
  loading?: boolean;
  timeWindow: ChatStatsWindow;
  onTimeWindowChange: (window: ChatStatsWindow) => void;
  streamStartedAt?: Date | null;
  onClose: () => void;
  onResetEntry?: (key: string) => void;
  onResetEntries?: () => void;
  ignoredUserCounts?: Map<string, IgnoredUserStats>;
  onOpenIgnoredUser?: (
    author: string,
    authorAvatar?: string,
    platform?: Platform,
  ) => void;
}

function platformIcon(platform: Platform) {
  if (platform === "youtube") {
    return <FaYoutube size={11} className="chat-stats-user-platform youtube" />;
  }
  if (platform === "tiktok") {
    return <FaTiktok size={11} className="chat-stats-user-platform tiktok" />;
  }
  if (platform === "kick") {
    return <SiKick size={11} className="chat-stats-user-platform kick" />;
  }
  return <FaTwitch size={11} className="chat-stats-user-platform twitch" />;
}

function UserChip({ user }: { user: ChatStatUser }) {
  return (
    <span
      className="chat-stats-user"
      title={`${user.author} · ${user.count} message${user.count === 1 ? "" : "s"}`}
    >
      {user.authorAvatar ? (
        <img
          src={user.authorAvatar}
          alt=""
          className="chat-stats-user-avatar"
        />
      ) : (
        platformIcon(user.platform)
      )}
      <span className="chat-stats-user-name">
        {user.author.replace(/^@+/, "")}
      </span>
      {user.count > 1 && (
        <span className="chat-stats-user-count">{user.count}×</span>
      )}
    </span>
  );
}

function getFooterLabel(
  timeWindow: ChatStatsWindow,
  streamStartedAt: Date | null | undefined,
  streamStartedLabel: string | null,
): string {
  if (timeWindow === "all") {
    return streamStartedAt
      ? `This stream · since ${streamStartedLabel}`
      : "This session";
  }
  return (
    CHAT_STATS_WINDOWS.find((option) => option.id === timeWindow)
      ?.footerLabel ?? ""
  );
}

function ChatStatsHeader({
  streamStartedAt,
  streamStartedLabel,
  onClose,
}: {
  streamStartedAt?: Date | null;
  streamStartedLabel: string | null;
  onClose: () => void;
}) {
  return (
    <div className="chat-stats-header">
      <div className="chat-stats-header-info">
        <MdBarChart size={20} className="chat-stats-header-icon" />
        <div>
          <h2 className="chat-stats-title">Chat Stats</h2>
          <span className="chat-stats-subtitle">
            {streamStartedAt
              ? `Stream activity · since ${streamStartedLabel}`
              : "Session activity · no live stream"}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="overlay-btn-icon"
        aria-label="Close chat stats"
      >
        <MdClose size={24} />
      </button>
    </div>
  );
}

function ChatStatsFilters({
  timeWindow,
  onTimeWindowChange,
}: {
  timeWindow: ChatStatsWindow;
  onTimeWindowChange: (window: ChatStatsWindow) => void;
}) {
  return (
    <div className="chat-stats-filters" role="group" aria-label="Time range">
      {CHAT_STATS_WINDOWS.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === timeWindow}
          className={`chat-stats-filter${option.id === timeWindow ? " chat-stats-filter--active" : ""}`}
          onClick={() => onTimeWindowChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ChatStatsSummary({
  chatters,
  totalMessages,
}: {
  chatters: number;
  totalMessages: number;
}) {
  return (
    <div className="chat-stats-summary">
      <div className="chat-stats-summary-card">
        <span className="chat-stats-summary-value">
          {chatters.toLocaleString()}
        </span>
        <span className="chat-stats-summary-label">Chatters</span>
      </div>
      <div className="chat-stats-summary-card">
        <span className="chat-stats-summary-value">
          {totalMessages.toLocaleString()}
        </span>
        <span className="chat-stats-summary-label">Messages</span>
      </div>
    </div>
  );
}

function ChatStatsModsSection({
  mods,
  loading,
  copiedKey,
  onCopy,
}: {
  mods: ChatStatUser[];
  loading: boolean;
  copiedKey: string | null;
  onCopy: (key: string, users: ChatStatUser[]) => void;
}) {
  return (
    <div className="chat-stats-mods">
      <div className="chat-stats-mods-header">
        <span className="chat-stats-section-title">Mods</span>
        <span className="chat-stats-section-count">{mods.length}</span>
        {mods.length > 0 && (
          <button
            type="button"
            className="chat-stats-copy"
            onClick={() => onCopy("mods", mods)}
            title="Copy moderators"
          >
            {copiedKey === "mods" ? (
              <MdCheck size={12} />
            ) : (
              <MdContentCopy size={12} />
            )}
            <span>{copiedKey === "mods" ? "Copied" : "Copy names"}</span>
          </button>
        )}
      </div>
      {mods.length === 0 ? (
        <div className="chat-stats-empty chat-stats-empty--inline">
          {loading ? "Analyzing…" : "No moderators seen yet."}
        </div>
      ) : (
        <div className="chat-stats-users">
          {mods.map((user) => (
            <UserChip key={user.author.toLowerCase()} user={user} />
          ))}
        </div>
      )}
    </div>
  );
}

function ChatStatsIgnoredSection({
  ignoredUserCounts,
  onOpenIgnoredUser,
}: {
  ignoredUserCounts: Map<string, IgnoredUserStats>;
  onOpenIgnoredUser?: (
    author: string,
    authorAvatar?: string,
    platform?: Platform,
  ) => void;
}) {
  if (ignoredUserCounts.size === 0) return null;

  const entries = Array.from(ignoredUserCounts.entries());
  const hiddenTotal = entries.reduce(
    (total, [, user]) => total + user.count,
    0,
  );

  return (
    <div className="chat-stats-ignored">
      <div className="chat-stats-mods-header">
        <span className="chat-stats-section-title">Ignored users</span>
        <span className="chat-stats-section-count">{hiddenTotal}</span>
      </div>
      <div className="chat-stats-ignored-list">
        {entries.map(([key, user]) => (
          <button
            key={key}
            type="button"
            className="chat-stats-ignored-row"
            title={`${user.count} hidden message${user.count === 1 ? "" : "s"} from ${user.displayName}. View history`}
            onClick={() =>
              onOpenIgnoredUser?.(
                user.displayName,
                user.authorAvatar,
                user.platform,
              )
            }
          >
            <MdVisibilityOff size={13} className="chat-stats-ignored-icon" />
            {user.authorAvatar ? (
              <img
                src={user.authorAvatar}
                alt=""
                className="chat-stats-user-avatar"
              />
            ) : (
              platformIcon(user.platform)
            )}
            <span className="chat-stats-user-name">
              {user.displayName.replace(/^@+/, "")}
            </span>
            <span className="chat-stats-count">{user.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function RepeatedSectionHeader({
  repeatedOpen,
  onToggle,
  repeatedTotal,
  onResetEntries,
  confirmReset,
  onReset,
}: {
  repeatedOpen: boolean;
  onToggle: () => void;
  repeatedTotal: number;
  onResetEntries?: () => void;
  confirmReset: boolean;
  onReset: () => void;
}) {
  return (
    <div className="chat-stats-section-header">
      <button
        type="button"
        className="chat-stats-section-toggle"
        onClick={onToggle}
        aria-expanded={repeatedOpen}
      >
        {repeatedOpen ? <MdExpandLess size={16} /> : <MdExpandMore size={16} />}
        <span className="chat-stats-section-title">Most repeated messages</span>
        <span className="chat-stats-section-count">{repeatedTotal}</span>
      </button>
      {onResetEntries && repeatedTotal > 0 && (
        <button
          type="button"
          className={`chat-stats-reset${confirmReset ? " chat-stats-reset--confirm" : ""}`}
          onClick={onReset}
          title={confirmReset ? "Click again to confirm" : "Reset all counters"}
          aria-label={
            confirmReset
              ? "Confirm reset all repeated message counters"
              : "Reset all repeated message counters"
          }
        >
          <MdRefresh size={13} />
          {confirmReset && <span>Confirm</span>}
        </button>
      )}
    </div>
  );
}

function RepeatedMessagesList({
  repeatedOpen,
  entries,
  loading,
  copiedKey,
  onResetEntry,
  onCopy,
}: {
  repeatedOpen: boolean;
  entries: ChatStatEntry[];
  loading: boolean;
  copiedKey: string | null;
  onResetEntry?: (key: string) => void;
  onCopy: (key: string, users: ChatStatUser[]) => void;
}) {
  if (!repeatedOpen) return null;
  if (entries.length === 0) {
    return (
      <div className="chat-stats-empty chat-stats-empty--inline">
        {loading ? "Analyzing…" : "No repeated messages yet."}
      </div>
    );
  }
  return (
    <div className="chat-stats-list">
      {entries.map((entry, idx) => (
        <div key={entry.key} className="chat-stats-item">
          <div className="chat-stats-item-main">
            <span className="chat-stats-rank">#{idx + 1}</span>
            <span className="chat-stats-content" title={entry.content}>
              {entry.content}
            </span>
            <span className="chat-stats-count">{entry.count}×</span>
            {onResetEntry && (
              <button
                type="button"
                className="chat-stats-reset"
                onClick={() => onResetEntry(entry.key)}
                title="Reset counter"
                aria-label={`Reset counter for ${entry.content}`}
              >
                <MdRefresh size={13} />
              </button>
            )}
          </div>
          <div className="chat-stats-users">
            {entry.users.map((user) => (
              <UserChip key={user.author.toLowerCase()} user={user} />
            ))}
            <button
              type="button"
              className="chat-stats-copy"
              onClick={() => onCopy(entry.key, entry.users)}
              title="Copy usernames"
            >
              {copiedKey === entry.key ? (
                <MdCheck size={12} />
              ) : (
                <MdContentCopy size={12} />
              )}
              <span>{copiedKey === entry.key ? "Copied" : "Copy names"}</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ChatStatsFooter({
  repeatedTotal,
  scopeLabel,
  footerLabel,
}: {
  repeatedTotal: number;
  scopeLabel: string;
  footerLabel: string;
}) {
  return (
    <div className="chat-stats-footer">
      <span>
        {repeatedTotal} repeated messages · {scopeLabel}
      </span>
      <span>{footerLabel}</span>
    </div>
  );
}

export default function ChatStatsOverlay({
  stats,
  loading = false,
  timeWindow,
  onTimeWindowChange,
  streamStartedAt,
  onClose,
  onResetEntry,
  onResetEntries,
  ignoredUserCounts,
  onOpenIgnoredUser,
}: ChatStatsOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [repeatedOpen, setRepeatedOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const confirmResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetRef.current) clearTimeout(copyResetRef.current);
      if (confirmResetRef.current) clearTimeout(confirmResetRef.current);
    };
  }, []);

  const handleResetEntries = useCallback(() => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (confirmResetRef.current) clearTimeout(confirmResetRef.current);
      confirmResetRef.current = setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    if (confirmResetRef.current) clearTimeout(confirmResetRef.current);
    setConfirmReset(false);
    onResetEntries?.();
  }, [confirmReset, onResetEntries]);

  const handleCopyUsers = useCallback((key: string, users: ChatStatUser[]) => {
    const text = users.map((user) => user.author.replace(/^@+/, "")).join("\n");
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedKey(key);
        if (copyResetRef.current) clearTimeout(copyResetRef.current);
        copyResetRef.current = setTimeout(() => setCopiedKey(null), 2000);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-chat-stats-trigger]")) return;
      if (overlayRef.current && !overlayRef.current.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const { entries, repeatedTotal, totalMessages, chatters, mods } = stats;

  const streamStartedLabel = streamStartedAt
    ? streamStartedAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const scopeLabel = streamStartedAt ? "this stream" : "this session";
  const footerLabel = getFooterLabel(
    timeWindow,
    streamStartedAt,
    streamStartedLabel,
  );

  return (
    <div
      ref={overlayRef}
      className="chat-stats-overlay"
      role="dialog"
      aria-label="Chat statistics"
    >
      <ChatStatsHeader
        streamStartedAt={streamStartedAt}
        streamStartedLabel={streamStartedLabel}
        onClose={onClose}
      />

      <ChatStatsFilters
        timeWindow={timeWindow}
        onTimeWindowChange={onTimeWindowChange}
      />

      <ChatStatsSummary chatters={chatters} totalMessages={totalMessages} />

      <div className="chat-stats-body custom-scrollbar">
        {loading && (
          <div className="chat-stats-loading">Loading full history…</div>
        )}

        <ChatStatsModsSection
          mods={mods}
          loading={loading}
          copiedKey={copiedKey}
          onCopy={handleCopyUsers}
        />

        {ignoredUserCounts && ignoredUserCounts.size > 0 ? (
          <ChatStatsIgnoredSection
            ignoredUserCounts={ignoredUserCounts}
            onOpenIgnoredUser={onOpenIgnoredUser}
          />
        ) : null}

        <RepeatedSectionHeader
          repeatedOpen={repeatedOpen}
          onToggle={() => setRepeatedOpen((v) => !v)}
          repeatedTotal={repeatedTotal}
          onResetEntries={onResetEntries}
          confirmReset={confirmReset}
          onReset={handleResetEntries}
        />

        <RepeatedMessagesList
          repeatedOpen={repeatedOpen}
          entries={entries}
          loading={loading}
          copiedKey={copiedKey}
          onResetEntry={onResetEntry}
          onCopy={handleCopyUsers}
        />
      </div>

      <ChatStatsFooter
        repeatedTotal={repeatedTotal}
        scopeLabel={scopeLabel}
        footerLabel={footerLabel}
      />
    </div>
  );
}
