import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FaCheck,
  FaCopy,
  FaEye,
  FaPlus,
  FaSpinner,
  FaTimes,
  FaTrash,
  FaTrophy,
} from "react-icons/fa";
import WheelStage from "./WheelStage";
import WheelConfetti from "./WheelConfetti";
import { confirmAction } from "../../lib/confirm";
import { applyTheme } from "../../lib/themes";
import type { ChatTheme } from "../../lib/types";
import {
  createWheel,
  deleteWheel,
  fetchWheel,
  listWheels,
  updateWheel,
} from "../../lib/wheel/api";
import {
  fetchStreamToolsAccess,
  type StreamToolsRole,
} from "../../lib/streamTools/api";
import {
  getWheelToken,
  removeWheelToken,
  setWheelToken,
} from "../../lib/wheel/tokenStore";
import {
  formatHistoryTime,
  type WheelHistoryEntry,
} from "../../lib/wheel/history";
import {
  DEFAULT_WHEEL_OPTIONS,
  MAX_WHEEL_OPTIONS,
  MAX_WHEEL_OPTION_LENGTH,
  type WheelPublicView,
  type WheelSummary,
} from "../../lib/wheel/types";

const THEME_STORAGE_KEY = "mixchat_chat_theme";

interface WheelAppProps {
  initialWheelId?: string | null;
}

function readStoredTheme(): ChatTheme | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as ChatTheme;
    } catch {
      return raw as ChatTheme;
    }
  } catch {
    return null;
  }
}

/**
 * Sync cadence. The active wheel changes on save (name, options, winners) so
 * it polls quickly; the sidebar list only changes when a wheel appears or
 * disappears elsewhere, so it polls slowly.
 */
const WHEEL_SYNC_MS = 2_000;
const LIST_SYNC_MS = 10_000;

/**
 * Milliseconds to pause polling after a 429, honouring `Retry-After` when the
 * server sends one. Returns null for errors that are not rate limiting.
 */
function rateLimitPauseMs(err: unknown): number | null {
  const status = (err as { status?: number } | null)?.status;
  if (status !== 429) return null;
  const retry = (err as { retryAfterSec?: number | null } | null)
    ?.retryAfterSec;
  return retry && retry > 0 ? retry * 1000 : 60_000;
}

/** True when two wheel lists are identical (avoids a needless re-render). */
function sameWheelList(a: WheelSummary[], b: WheelSummary[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (w, i) =>
        w.id === b[i].id &&
        w.name === b[i].name &&
        w.optionCount === b[i].optionCount &&
        w.isPublic === b[i].isPublic &&
        w.updatedAt === b[i].updatedAt,
    )
  );
}

interface WheelSidebarProps {
  wheels: WheelSummary[];
  activeId: string | null;
  spinning: boolean;
  busy: boolean;
  newWheelName: string;
  onNewWheelNameChange: (value: string) => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
}

function WheelSidebar({
  wheels,
  activeId,
  spinning,
  busy,
  newWheelName,
  onNewWheelNameChange,
  onSelect,
  onDelete,
  onCreate,
}: WheelSidebarProps) {
  return (
    <aside className="wheel-sidebar">
      <div className="wheel-sidebar-head">
        <span>Your wheels</span>
        <span className="wheel-count">{wheels.length}</span>
      </div>
      <div className="wheel-create">
        <input
          type="text"
          value={newWheelName}
          placeholder="New wheel name"
          aria-label="New wheel name"
          disabled={spinning}
          onChange={(e) => onNewWheelNameChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              void onCreate();
            }
          }}
        />
        <button
          type="button"
          className="wheel-btn wheel-btn--primary wheel-btn--icon"
          onClick={() => void onCreate()}
          disabled={busy || spinning}
          title="Create wheel"
          aria-label="Create wheel"
        >
          {busy ? (
            <FaSpinner className="wheel-spinner" />
          ) : (
            <FaPlus size={13} />
          )}
        </button>
      </div>
      <ul className="wheel-list">
        {wheels.map((w) => (
          <li
            key={w.id}
            className={`wheel-list-item${w.id === activeId ? " is-active" : ""}`}
          >
            <button
              type="button"
              className="wheel-list-btn"
              onClick={() => void onSelect(w.id)}
              disabled={spinning}
            >
              <span className="wheel-list-name">{w.name}</span>
              <span className="wheel-list-meta">
                {w.optionCount} option{w.optionCount === 1 ? "" : "s"}
                {w.isPublic && (
                  <FaEye size={10} title="Public" aria-label="Public" />
                )}
              </span>
            </button>
            <button
              type="button"
              className="wheel-list-delete"
              onClick={() => void onDelete(w.id)}
              disabled={busy || spinning}
              title="Delete wheel"
              aria-label="Delete wheel"
            >
              <FaTrash size={11} />
            </button>
          </li>
        ))}
        {wheels.length === 0 && (
          <li className="wheel-list-empty">No wheels yet</li>
        )}
      </ul>
    </aside>
  );
}

interface WheelMainHeaderProps {
  editable: boolean;
  activeName: string;
  draftName: string;
  onDraftNameChange: (value: string) => void;
  spinning: boolean;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
}

function WheelMainHeader({
  editable,
  activeName,
  draftName,
  onDraftNameChange,
  spinning,
  dirty,
  saving,
  onSave,
}: WheelMainHeaderProps) {
  return (
    <div className="wheel-main-head">
      {editable ? (
        <input
          className="wheel-name-input"
          value={draftName}
          maxLength={60}
          placeholder="Wheel name"
          aria-label="Wheel name"
          disabled={spinning}
          onChange={(e) => onDraftNameChange(e.target.value)}
        />
      ) : (
        <h2 className="wheel-main-title">{activeName}</h2>
      )}
      <div className="wheel-main-actions">
        {editable && dirty && (
          <button
            type="button"
            className="wheel-btn wheel-btn--primary"
            onClick={() => void onSave()}
            disabled={saving || spinning}
          >
            {saving ? (
              <FaSpinner className="wheel-spinner" />
            ) : (
              <FaCheck size={12} />
            )}
            <span>Save changes</span>
          </button>
        )}
      </div>
    </div>
  );
}

interface WheelOptionsPanelProps {
  editable: boolean;
  options: string[];
  spinning: boolean;
  newOption: string;
  onNewOptionChange: (value: string) => void;
  onAddOption: () => void;
  onRemoveOption: (index: number) => void;
  copiedOptions: boolean;
  onCopyAllOptions: () => void;
  bulkText: string;
  onBulkTextChange: (value: string) => void;
  onAddBulk: () => void;
  onRemoveAllOptions: () => void;
  allowDuplicates: boolean;
  onAllowDuplicatesChange: (checked: boolean) => void;
}

/** True once the wheel holds as many options as it is allowed to. */
function atOptionLimit(count: number): boolean {
  return count >= MAX_WHEEL_OPTIONS;
}

function WheelOptionsPanel({
  editable,
  options,
  spinning,
  newOption,
  onNewOptionChange,
  onAddOption,
  onRemoveOption,
  copiedOptions,
  onCopyAllOptions,
  bulkText,
  onBulkTextChange,
  onAddBulk,
  onRemoveAllOptions,
  allowDuplicates,
  onAllowDuplicatesChange,
}: WheelOptionsPanelProps) {
  return (
    <section className="wheel-panel">
      <header className="wheel-panel-head">
        <h3>
          Options
          <span
            className="wheel-panel-count"
            title={`Maximum ${MAX_WHEEL_OPTIONS} options`}
          >
            {options.length}
          </span>
        </h3>
        <div className="wheel-panel-actions">
          {editable && (
            <label
              className="wheel-dup-toggle"
              title="Let the same option take more than one slice, so it is more likely to win"
            >
              <input
                type="checkbox"
                checked={allowDuplicates}
                disabled={spinning}
                onChange={(e) => onAllowDuplicatesChange(e.target.checked)}
              />
              <span>Allow duplicates</span>
            </label>
          )}
          {editable && options.length > 0 && (
            <button
              type="button"
              className="wheel-icon-btn"
              onClick={() => void onCopyAllOptions()}
              title="Copy all options"
              aria-label="Copy all options"
            >
              {copiedOptions ? <FaCheck size={12} /> : <FaCopy size={12} />}
            </button>
          )}
        </div>
      </header>

      {editable && (
        <div className="wheel-option-add">
          <input
            type="text"
            value={newOption}
            placeholder="Enter a new option"
            maxLength={MAX_WHEEL_OPTION_LENGTH}
            aria-label="New option"
            disabled={spinning || atOptionLimit(options.length)}
            onChange={(e) => onNewOptionChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                onAddOption();
              }
            }}
          />
          <button
            type="button"
            className="wheel-btn wheel-btn--primary"
            onClick={onAddOption}
            disabled={spinning || atOptionLimit(options.length)}
          >
            <FaPlus size={11} />
            <span>Add</span>
          </button>
        </div>
      )}

      {editable && atOptionLimit(options.length) && (
        <p className="wheel-limit-hint" role="status">
          Maximum of {MAX_WHEEL_OPTIONS} options reached. Remove one to add
          another.
        </p>
      )}

      <ul className="wheel-options-list">
        {options.map((option, index) => (
          <li key={`${option}-${index}`} className="wheel-option-item">
            <span className="wheel-option-text">{option}</span>
            {editable && (
              <button
                type="button"
                className="wheel-option-delete"
                onClick={() => onRemoveOption(index)}
                disabled={spinning}
                title="Delete option"
                aria-label={`Delete option ${index + 1}: ${option}`}
              >
                <FaTimes size={11} />
              </button>
            )}
          </li>
        ))}
        {options.length === 0 && (
          <li className="wheel-options-empty">No options yet</li>
        )}
      </ul>

      {editable && (
        <div className="wheel-bulk-wrap">
          <textarea
            className="wheel-bulk"
            rows={3}
            value={bulkText}
            placeholder={`Or paste many options here\none line = one option (max ${MAX_WHEEL_OPTIONS})`}
            aria-label="Bulk options, one per line"
            disabled={spinning}
            onChange={(e) => onBulkTextChange(e.target.value)}
          />
          <div className="wheel-bulk-actions">
            <button
              type="button"
              className="wheel-btn"
              onClick={onAddBulk}
              disabled={
                !bulkText.trim() || spinning || atOptionLimit(options.length)
              }
            >
              Add all lines
            </button>
            <button
              type="button"
              className="wheel-btn wheel-btn--danger"
              onClick={onRemoveAllOptions}
              disabled={options.length === 0 || spinning}
            >
              Remove all
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

interface WheelHistoryPanelProps {
  history: WheelHistoryEntry[];
  historyOpen: boolean;
  spinning: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onClear: () => void;
}

function WheelHistoryPanel({
  history,
  historyOpen,
  spinning,
  onToggle,
  onCopy,
  onClear,
}: WheelHistoryPanelProps) {
  return (
    <section className="wheel-panel wheel-history">
      <header className="wheel-panel-head">
        <button
          type="button"
          className="wheel-history-toggle"
          onClick={onToggle}
        >
          <FaTrophy size={12} />
          <span>Latest winners</span>
          <span className="wheel-badge">{history.length}</span>
        </button>
        <div className="wheel-history-actions">
          <button
            type="button"
            className="wheel-btn wheel-btn--small"
            onClick={() => void onCopy()}
            disabled={history.length === 0}
          >
            Copy
          </button>
          <button
            type="button"
            className="wheel-btn wheel-btn--small"
            onClick={onClear}
            disabled={history.length === 0 || spinning}
          >
            Clear
          </button>
        </div>
      </header>
      {historyOpen &&
        (history.length === 0 ? (
          <p className="wheel-history-empty">
            No winners yet. Spin the wheel to fill this up.
          </p>
        ) : (
          <ul className="wheel-history-list">
            {history.map((entry, index) => (
              <li key={`${entry.time}-${index}`}>
                <span className="wheel-history-name">{entry.name}</span>
                <small className="wheel-history-time">{entry.time}</small>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

function WheelEmpty({ canManage }: { canManage: boolean }) {
  return (
    <div className="wheel-empty">
      <FaTrophy size={28} />
      <p>
        {canManage
          ? "Create a wheel or pick one from the list to get started."
          : "No wheel selected. Open Wheel Spin from the Stream tools."}
      </p>
    </div>
  );
}

function WheelWinnerOverlay({
  winner,
  onClose,
}: {
  winner: string;
  onClose: () => void;
}) {
  return (
    <div
      className="wheel-winner-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Winner"
      onClick={onClose}
    >
      <WheelConfetti />
      <div className="wheel-winner-box" onClick={(e) => e.stopPropagation()}>
        <h2>
          <FaTrophy size={22} /> Winner <FaTrophy size={22} />
        </h2>
        <div className="wheel-winner-name">{winner}</div>
        <button
          type="button"
          className="wheel-btn wheel-btn--primary"
          onClick={onClose}
        >
          OK
        </button>
      </div>
    </div>
  );
}

function WheelBanners({
  isModerator,
  error,
  onDismissError,
}: {
  isModerator: boolean;
  error: string | null;
  onDismissError: () => void;
}) {
  return (
    <>
      {isModerator && !error && (
        <div className="wheel-banner wheel-banner--warn" role="status">
          <span>
            You are viewing as a moderator: only the streamer can spin the
            wheel. Editing the options is still available.
          </span>
        </div>
      )}
      {error && (
        <div className="wheel-banner wheel-banner--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="wheel-icon-btn"
            onClick={onDismissError}
            aria-label="Dismiss error"
          >
            <FaTimes size={12} />
          </button>
        </div>
      )}
    </>
  );
}

function WheelMainContent({
  booting,
  loadingWheel,
  canManage,
  active,
  editable,
  draftName,
  spinning,
  dirty,
  saving,
  spinDisabled,
  draftOptions,
  newOption,
  bulkText,
  copiedOptions,
  allowDuplicates,
  history,
  historyOpen,
  onSave,
  onWinner,
  onSpinStateChange,
  onDraftNameChange,
  onNewOptionChange,
  onAddOption,
  onRemoveOption,
  onCopyAllOptions,
  onBulkTextChange,
  onAddBulk,
  onRemoveAllOptions,
  onAllowDuplicatesChange,
  onHistoryToggle,
  onHistoryCopy,
  onHistoryClear,
}: {
  booting: boolean;
  loadingWheel: boolean;
  canManage: boolean;
  active: WheelPublicView | null;
  editable: boolean;
  draftName: string;
  spinning: boolean;
  dirty: boolean;
  saving: boolean;
  spinDisabled: boolean;
  draftOptions: string[];
  newOption: string;
  bulkText: string;
  copiedOptions: boolean;
  allowDuplicates: boolean;
  history: WheelHistoryEntry[];
  historyOpen: boolean;
  onSave: () => void;
  onWinner: (option: string) => void;
  onSpinStateChange: (spinning: boolean) => void;
  onDraftNameChange: (value: string) => void;
  onNewOptionChange: (value: string) => void;
  onAddOption: () => void;
  onRemoveOption: (index: number) => void;
  onCopyAllOptions: () => void;
  onBulkTextChange: (value: string) => void;
  onAddBulk: () => void;
  onRemoveAllOptions: () => void;
  onAllowDuplicatesChange: (checked: boolean) => void;
  onHistoryToggle: () => void;
  onHistoryCopy: () => void;
  onHistoryClear: () => void;
}) {
  if (booting || loadingWheel) {
    return (
      <div className="wheel-loading">
        <FaSpinner className="wheel-spinner" size={20} />
        <span>Loading…</span>
      </div>
    );
  }
  if (!active) return <WheelEmpty canManage={canManage} />;

  return (
    <>
      <WheelMainHeader
        editable={editable}
        activeName={active.name}
        draftName={draftName}
        onDraftNameChange={onDraftNameChange}
        spinning={spinning}
        dirty={dirty}
        saving={saving}
        onSave={onSave}
      />
      <WheelStage
        options={draftOptions}
        disabled={spinDisabled}
        onWinner={onWinner}
        onSpinStateChange={onSpinStateChange}
      />
      <WheelOptionsPanel
        editable={editable}
        options={draftOptions}
        spinning={spinning}
        newOption={newOption}
        onNewOptionChange={onNewOptionChange}
        onAddOption={onAddOption}
        onRemoveOption={onRemoveOption}
        copiedOptions={copiedOptions}
        onCopyAllOptions={onCopyAllOptions}
        bulkText={bulkText}
        onBulkTextChange={onBulkTextChange}
        onAddBulk={onAddBulk}
        onRemoveAllOptions={onRemoveAllOptions}
        allowDuplicates={allowDuplicates}
        onAllowDuplicatesChange={onAllowDuplicatesChange}
      />
      <WheelHistoryPanel
        history={history}
        historyOpen={historyOpen}
        spinning={spinning}
        onToggle={onHistoryToggle}
        onCopy={onHistoryCopy}
        onClear={onHistoryClear}
      />
    </>
  );
}

export default function WheelApp({ initialWheelId = null }: WheelAppProps) {
  const [channelKey, setChannelKey] = useState<string | null>(null);
  // Fail closed: spinning is owner-only, so an unresolved or failed access
  // lookup must not be treated as the broadcaster.
  const [viewerRole, setViewerRole] = useState<StreamToolsRole>("none");
  const [wheels, setWheels] = useState<WheelSummary[]>([]);
  const wheelsRef = useRef<WheelSummary[]>([]);
  /** Ids removed in this session, so a stale list response cannot revive them. */
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [active, setActive] = useState<WheelPublicView | null>(null);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftOptions, setDraftOptions] = useState<string[]>([]);
  const [draftAllowDuplicates, setDraftAllowDuplicates] = useState(false);

  const [booting, setBooting] = useState(true);
  const [loadingWheel, setLoadingWheel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [newOption, setNewOption] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [newWheelName, setNewWheelName] = useState("");

  const [winner, setWinner] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [copiedOptions, setCopiedOptions] = useState(false);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const selectWheel = useCallback(async (id: string) => {
    setLoadingWheel(true);
    setError(null);
    // Update the ref immediately so an in-flight response for the previous
    // wheel cannot overwrite the newly selected one.
    activeIdRef.current = id;
    try {
      const token = await getWheelToken(id);
      const channelParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("channel")
          : null;
      const wheel = await fetchWheel(id, token, channelParam);
      setActiveId(id);
      setOwnerToken(token);
      setActive(wheel);
      activeRef.current = wheel;
      setDraftName(wheel.name);
      setDraftOptions(wheel.options);
      setDraftAllowDuplicates(Boolean(wheel.allowDuplicates));
      setBulkText("");
      setNewOption("");
      if (
        typeof window !== "undefined" &&
        /\/wheel\/?$/.test(window.location.pathname)
      ) {
        const params = new URLSearchParams(window.location.search);
        params.set("wheel", id);
        window.history.replaceState({}, "", `/wheel?${params.toString()}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load wheel");
      setActive(null);
      setActiveId(null);
      activeIdRef.current = null;
      activeRef.current = null;
    } finally {
      setLoadingWheel(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const theme = readStoredTheme();
      if (theme) {
        try {
          applyTheme(theme);
        } catch {
          // Unknown theme, keep defaults.
        }
      }
      const params = new URLSearchParams(window.location.search);
      const ch = params.get("channel");
      setChannelKey(ch);
      if (ch) {
        try {
          setViewerRole(await fetchStreamToolsAccess(ch));
        } catch {
          // Fail closed: an unresolved role must not unlock spinning.
          setViewerRole("none");
        }
      }

      let list: WheelSummary[] = [];
      if (ch) {
        try {
          list = await listWheels(ch);
        } catch (err) {
          if (!cancelled) {
            setError(
              err instanceof Error ? err.message : "Failed to load wheels",
            );
          }
        }
      }
      if (cancelled) return;
      setWheels(list);
      const target =
        initialWheelId || params.get("wheel") || list[0]?.id || null;
      if (target) {
        await selectWheel(target);
      }
      if (!cancelled) setBooting(false);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [initialWheelId, selectWheel]);

  const canManage = Boolean(channelKey);
  const editable = canManage || Boolean(ownerToken);
  const isOwner = viewerRole === "owner";
  const isModerator = viewerRole === "moderator";
  // A moderator may create a wheel and receive its owner token, but only the
  // broadcaster may spin it. A moderator stays locked out even when a token is
  // present. Otherwise, until access resolves to owner (or an owner token is
  // present) spinning stays locked.
  const spinDisabled =
    isModerator || (Boolean(channelKey) && !isOwner && !ownerToken);
  const dirty = active
    ? draftName !== active.name ||
      JSON.stringify(draftOptions) !== JSON.stringify(active.options) ||
      draftAllowDuplicates !== Boolean(active.allowDuplicates)
    : false;
  // Stable empty array so `history` identity does not change every render
  // when no wheel is selected (which would recreate dependent callbacks).
  const history = useMemo(() => active?.history ?? [], [active?.history]);

  // Mirrored into refs so the sync interval does not restart on every edit.
  const activeRef = useRef<WheelPublicView | null>(active);
  const activeIdRef = useRef<string | null>(activeId);
  const dirtyRef = useRef(dirty);
  const spinningRef = useRef(spinning);
  // Shared pause so a 429 on either endpoint stops both pollers.
  const pauseUntilRef = useRef(0);
  useEffect(() => {
    activeRef.current = active;
    activeIdRef.current = activeId;
    dirtyRef.current = dirty;
    spinningRef.current = spinning;
    wheelsRef.current = wheels;
  });

  const paused = useCallback(() => Date.now() < pauseUntilRef.current, []);
  const throttle = useCallback((err: unknown) => {
    const pause = rateLimitPauseMs(err);
    if (pause !== null) pauseUntilRef.current = Date.now() + pause;
  }, []);

  /**
   * Forget a wheel that no longer exists: hide it from the sidebar and, when
   * it was the one on screen, move on to the next wheel (or the empty state).
   * Used by both the local delete action and a 404 from the poll, so a wheel
   * deleted on another device disappears here too.
   */
  const forgetWheel = useCallback(
    (id: string) => {
      deletedIdsRef.current.add(id);
      const remaining = wheelsRef.current.filter((w) => w.id !== id);
      wheelsRef.current = remaining;
      setWheels(remaining);

      if (activeIdRef.current !== id) return;
      activeRef.current = null;
      activeIdRef.current = null;
      setActiveId(null);
      setActive(null);
      setOwnerToken(null);
      setDraftName("");
      setDraftOptions([]);
      setDraftAllowDuplicates(false);
      setBulkText("");
      setNewOption("");
      showToast("That wheel was deleted");
      if (remaining[0]) void selectWheel(remaining[0].id);
    },
    [selectWheel, showToast],
  );

  // Active wheel: name, options, and winners. Local unsaved edits and an
  // in-progress spin always win over the remote copy.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    let running = false;

    const tick = async () => {
      if (
        cancelled ||
        running ||
        paused() ||
        (typeof document !== "undefined" && document.hidden)
      ) {
        return;
      }
      running = true;
      try {
        const token = ownerToken ?? (await getWheelToken(activeId));
        const wheel = await fetchWheel(activeId, token, channelKey);
        if (cancelled) return;

        const changed = activeRef.current?.version !== wheel.version;
        if (changed) {
          activeRef.current = wheel;
          setActive(wheel);
          if (!spinningRef.current && !dirtyRef.current) {
            setDraftName(wheel.name);
            setDraftOptions(wheel.options);
            setDraftAllowDuplicates(Boolean(wheel.allowDuplicates));
          }
        }
      } catch (err) {
        const status = (err as { status?: number } | null)?.status;
        if (status === 404 && !cancelled) {
          // Deleted on another device: drop it instead of polling forever.
          forgetWheel(activeId);
          return;
        }
        // Keep the last known state and back off instead of hammering the
        // rate limiter; the next tick retries once the pause expires.
        throttle(err);
      } finally {
        running = false;
      }
    };

    const timer = window.setInterval(() => void tick(), WHEEL_SYNC_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeId, channelKey, ownerToken, paused, throttle, forgetWheel]);

  // Sidebar list: wheels created, deleted, or renamed elsewhere. The startup
  // list already came from the boot sequence, so this only needs the interval.
  useEffect(() => {
    if (!channelKey) return;
    let cancelled = false;
    let running = false;

    const tick = async () => {
      if (
        cancelled ||
        running ||
        paused() ||
        (typeof document !== "undefined" && document.hidden)
      ) {
        return;
      }
      running = true;
      try {
        const list = await listWheels(channelKey);
        if (cancelled) return;
        // A response that was already in flight when a wheel was deleted can
        // still contain it; never let it come back.
        const visible = list.filter((w) => !deletedIdsRef.current.has(w.id));
        if (sameWheelList(wheelsRef.current, visible)) return;
        wheelsRef.current = visible;
        setWheels(visible);
        // A wheel appeared while nothing is selected (the other side just
        // created one). Only when the list actually changed, so a failed load
        // is not retried on every tick.
        if (!activeIdRef.current && visible[0] && !spinningRef.current) {
          await selectWheel(visible[0].id);
        }
      } catch (err) {
        throttle(err);
      } finally {
        running = false;
      }
    };

    const timer = window.setInterval(() => void tick(), LIST_SYNC_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // selectWheel is stable (empty deps); activeId reaches us through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelKey, paused, throttle, selectWheel]);

  const handleCreate = useCallback(async () => {
    if (!channelKey) return;
    setBusy(true);
    setError(null);
    try {
      const bootstrap = await createWheel({
        channelKey,
        name: newWheelName.trim() || "Untitled wheel",
        options: DEFAULT_WHEEL_OPTIONS,
      });
      await setWheelToken(bootstrap.id, bootstrap.ownerToken);
      setWheels((prev) => [
        {
          id: bootstrap.id,
          name: bootstrap.wheel.name,
          optionCount: bootstrap.wheel.options.length,
          isPublic: bootstrap.wheel.isPublic,
          createdAt: bootstrap.wheel.createdAt,
          updatedAt: bootstrap.wheel.updatedAt,
        },
        ...prev,
      ]);
      setNewWheelName("");
      await selectWheel(bootstrap.id);
      showToast("Wheel created");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create wheel");
    } finally {
      setBusy(false);
    }
  }, [channelKey, newWheelName, selectWheel, showToast]);

  const handleSave = useCallback(async () => {
    if (!activeId || !active) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateWheel(
        activeId,
        {
          name: draftName.trim() || "Untitled wheel",
          options: draftOptions,
          allowDuplicates: draftAllowDuplicates,
        },
        { ownerToken, channelKey },
      );
      setActive(updated);
      setDraftName(updated.name);
      setDraftOptions(updated.options);
      setDraftAllowDuplicates(updated.allowDuplicates);
      setWheels((prev) =>
        prev.map((w) =>
          w.id === updated.id
            ? {
                ...w,
                name: updated.name,
                optionCount: updated.options.length,
                updatedAt: updated.updatedAt,
              }
            : w,
        ),
      );
      showToast("Changes saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save wheel");
    } finally {
      setSaving(false);
    }
  }, [
    active,
    activeId,
    channelKey,
    draftName,
    draftOptions,
    draftAllowDuplicates,
    ownerToken,
    showToast,
  ]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (
        !(await confirmAction("Delete this wheel? This cannot be undone.", {
          confirmLabel: "Delete",
          destructive: true,
        }))
      ) {
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const token = await getWheelToken(id);
        await deleteWheel(id, { ownerToken: token, channelKey });
        await removeWheelToken(id);
        deletedIdsRef.current.add(id);
        const nextWheels = wheels.filter((w) => w.id !== id);
        wheelsRef.current = nextWheels;
        setWheels(nextWheels);
        if (activeId === id) {
          if (nextWheels[0]) {
            await selectWheel(nextWheels[0].id);
          } else {
            setActiveId(null);
            setActive(null);
            setOwnerToken(null);
          }
        }
        showToast("Wheel deleted");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete wheel");
      } finally {
        setBusy(false);
      }
    },
    [activeId, channelKey, selectWheel, showToast, wheels],
  );

  const copyAllOptions = useCallback(async () => {
    if (draftOptions.length === 0) return;
    try {
      await navigator.clipboard.writeText(draftOptions.join("\n"));
      setCopiedOptions(true);
      window.setTimeout(() => setCopiedOptions(false), 1500);
    } catch {
      setError("Could not copy options");
    }
  }, [draftOptions]);

  const addOption = useCallback(() => {
    const value = newOption.trim().slice(0, MAX_WHEEL_OPTION_LENGTH);
    if (!value) return;
    setDraftOptions((prev) => {
      if (
        !draftAllowDuplicates &&
        prev.some((o) => o.toLowerCase() === value.toLowerCase())
      ) {
        return prev;
      }
      if (prev.length >= MAX_WHEEL_OPTIONS) return prev;
      return [...prev, value];
    });
    setNewOption("");
  }, [newOption, draftAllowDuplicates]);

  const handleAllowDuplicates = useCallback((checked: boolean) => {
    setDraftAllowDuplicates(checked);
    if (!checked) {
      // Turning the option off tidies the draft straight away.
      setDraftOptions((prev) => {
        const seen = new Set<string>();
        return prev.filter((o) => {
          const key = o.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      });
    }
  }, []);

  const removeOption = useCallback((index: number) => {
    setDraftOptions((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const removeAllOptions = useCallback(async () => {
    if (
      !(await confirmAction("Delete every option on this wheel?", {
        confirmLabel: "Delete",
        destructive: true,
      }))
    ) {
      return;
    }
    setDraftOptions([]);
  }, []);

  const addBulk = useCallback(() => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim().slice(0, MAX_WHEEL_OPTION_LENGTH))
      .filter(Boolean);
    if (lines.length === 0) return;
    // Build the next array outside the setter so the updater stays pure
    // (React may invoke updaters more than once under Strict Mode).
    const seen = draftAllowDuplicates
      ? null
      : new Set(draftOptions.map((o) => o.toLowerCase()));
    const next = [...draftOptions];
    for (const line of lines) {
      if (seen) {
        const key = line.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
      }
      next.push(line);
      if (next.length >= MAX_WHEEL_OPTIONS) break;
    }
    setDraftOptions(next);
    setBulkText("");
  }, [bulkText, draftAllowDuplicates, draftOptions]);

  const handleWinner = useCallback(
    (option: string) => {
      setWinner(option);
      // A read-only viewer (legacy share link) has neither credential, so
      // there is nowhere to persist the winner. Show it locally only.
      if (!activeId || (!ownerToken && !channelKey)) return;
      const wheelId = activeId;
      const entry = { name: option, time: formatHistoryTime(new Date()) };
      void updateWheel(
        wheelId,
        { addHistory: entry },
        { ownerToken, channelKey },
      )
        .then((updated) => {
          // The viewer may have selected another wheel while this was in
          // flight. Never let the old response replace the new selection.
          if (activeIdRef.current !== wheelId) return;
          activeRef.current = updated;
          setActive(updated);
        })
        .catch(() => {
          if (activeIdRef.current === wheelId) {
            setError("Could not save winner");
          }
        });
    },
    [activeId, channelKey, ownerToken],
  );

  const copyHistory = useCallback(async () => {
    if (history.length === 0) return;
    const text = history.map((h) => `${h.time} - ${h.name}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      showToast("History copied");
    } catch {
      setError("Could not copy history");
    }
  }, [history, showToast]);

  const handleClearHistory = useCallback(async () => {
    if (history.length === 0) return;
    if (!activeId || (!ownerToken && !channelKey)) return;
    if (
      !(await confirmAction("Clear the winners history for this wheel?", {
        confirmLabel: "Clear",
        destructive: true,
      }))
    ) {
      return;
    }
    if (!activeId) return;
    const wheelId = activeId;
    void updateWheel(
      wheelId,
      { clearHistory: true },
      { ownerToken, channelKey },
    )
      .then((updated) => {
        if (activeIdRef.current !== wheelId) return;
        activeRef.current = updated;
        setActive(updated);
      })
      .catch(() => {
        if (activeIdRef.current === wheelId) {
          setError("Could not clear winners");
        }
      });
  }, [activeId, channelKey, ownerToken, history.length]);

  return (
    <div className="wheel-page">
      <header className="wheel-header">
        <div className="wheel-header-brand">
          <span className="wheel-header-logo" aria-hidden="true">
            <FaTrophy size={16} />
          </span>
          <div>
            <h1>Wheel Spin</h1>
            <p>A streamer tool by Mixchat</p>
          </div>
        </div>
        {channelKey && (
          <span className="wheel-header-channel">{channelKey}</span>
        )}
      </header>

      <WheelBanners
        isModerator={isModerator}
        error={error}
        onDismissError={() => setError(null)}
      />

      <div className={`wheel-layout${canManage ? "" : " wheel-layout--solo"}`}>
        {canManage && (
          <WheelSidebar
            wheels={wheels}
            activeId={activeId}
            spinning={spinning}
            busy={busy}
            newWheelName={newWheelName}
            onNewWheelNameChange={setNewWheelName}
            onSelect={selectWheel}
            onDelete={handleDelete}
            onCreate={handleCreate}
          />
        )}

        <div className="wheel-main">
          <WheelMainContent
            booting={booting}
            loadingWheel={loadingWheel}
            canManage={canManage}
            active={active}
            editable={editable}
            draftName={draftName}
            spinning={spinning}
            dirty={dirty}
            saving={saving}
            spinDisabled={spinDisabled}
            draftOptions={draftOptions}
            newOption={newOption}
            bulkText={bulkText}
            copiedOptions={copiedOptions}
            allowDuplicates={draftAllowDuplicates}
            history={history}
            historyOpen={historyOpen}
            onSave={handleSave}
            onWinner={handleWinner}
            onSpinStateChange={setSpinning}
            onDraftNameChange={setDraftName}
            onNewOptionChange={setNewOption}
            onAddOption={addOption}
            onRemoveOption={removeOption}
            onCopyAllOptions={copyAllOptions}
            onBulkTextChange={setBulkText}
            onAddBulk={addBulk}
            onRemoveAllOptions={removeAllOptions}
            onAllowDuplicatesChange={handleAllowDuplicates}
            onHistoryToggle={() => setHistoryOpen((o) => !o)}
            onHistoryCopy={copyHistory}
            onHistoryClear={handleClearHistory}
          />
        </div>
      </div>

      {winner !== null && (
        <WheelWinnerOverlay winner={winner} onClose={() => setWinner(null)} />
      )}

      {toast && <div className="wheel-toast">{toast}</div>}
    </div>
  );
}
