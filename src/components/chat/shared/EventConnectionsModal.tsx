import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MdCheck, MdClose, MdContentCopy } from "react-icons/md";
import type {
  EventSubConnectionDiagnostics,
  EventSubConnectionStatus,
  EventSubSubscriptionDiagnostics,
  SubscriptionStatus,
} from "../../../hooks/chat/useEventSub";
import {
  isTopModalLayer,
  registerModalLayer,
  trapTabKey,
  unregisterModalLayer,
} from "../../../lib/modalA11y";
import "../../../styles/chat/EventConnectionsModal.css";

const FRIENDLY_NAMES: Record<string, string> = {
  "automod.message.hold": "AutoMod message held",
  "automod.message.update": "AutoMod message resolved",
  "channel.raid": "Raid",
  "channel.hype_train.begin": "Hype Train started",
  "channel.hype_train.progress": "Hype Train progress",
  "channel.hype_train.end": "Hype Train ended",
  "channel.poll.begin": "Poll started",
  "channel.poll.progress": "Poll progress",
  "channel.poll.end": "Poll ended",
  "channel.prediction.begin": "Prediction started",
  "channel.prediction.progress": "Prediction progress",
  "channel.prediction.lock": "Prediction locked",
  "channel.prediction.end": "Prediction resolved",
  "channel.bits.use": "Bits used",
  "channel.moderate": "Chat moderation",
};

function connectionStatusLabel(status: EventSubConnectionStatus): string {
  switch (status) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "reconnecting":
      return "reconnecting";
    case "error":
      return "error";
    case "disabled":
      return "disabled";
  }
}

function subscriptionStatusLabel(
  status: SubscriptionStatus | "disconnected",
): string {
  switch (status) {
    case "connected":
      return "connected";
    case "pending":
      return "connecting";
    case "error":
      return "error";
    case "scope_error":
      return "scope missing";
    case "disconnected":
      return "disabled";
  }
}

function statusTone(status: string): string {
  switch (status) {
    case "connected":
      return "connected";
    case "pending":
    case "connecting":
    case "reconnecting":
      return "pending";
    case "error":
      return "error";
    case "scope_error":
      return "scope_error";
    default:
      return "disconnected";
  }
}

function formatTime(ms: number | null): string {
  if (!ms) return "Not available";
  return new Date(ms).toLocaleString();
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function formatTimeWithAge(ms: number | null, now: number): string {
  if (!ms) return "Not available";
  return `${formatTime(ms)} (${formatElapsed(now - ms)} ago)`;
}

function parseCondition(key: string, type: string): Record<string, string> {
  const prefix = `${type}:`;
  if (!key.startsWith(prefix)) return {};
  try {
    return JSON.parse(key.slice(prefix.length)) as Record<string, string>;
  } catch {
    return {};
  }
}

function buildFallbackDiagnostics(
  statuses?: Map<string, SubscriptionStatus>,
): EventSubConnectionDiagnostics {
  const subscriptions: EventSubSubscriptionDiagnostics[] = statuses
    ? Array.from(statuses.entries()).map(([key, status]) => {
        const separator = key.indexOf(":");
        const type = separator >= 0 ? key.slice(0, separator) : key;
        return {
          key,
          type,
          version: "unknown",
          condition: parseCondition(key, type),
          status,
          attempts: 0,
          lastAttemptAt: null,
          lastConnectedAt: null,
          lastError: null,
          lastErrorStatus: null,
          nextRetryAt: null,
        };
      })
    : [];

  let status: EventSubConnectionStatus = "disabled";
  if (subscriptions.length > 0) {
    if (subscriptions.every((sub) => sub.status === "connected")) {
      status = "connected";
    } else if (
      subscriptions.some(
        (sub) => sub.status === "error" || sub.status === "scope_error",
      )
    ) {
      status = "error";
    } else {
      status = "connecting";
    }
  }

  return {
    capturedAt: Date.now(),
    enabled: subscriptions.length > 0,
    status,
    url: "wss://eventsub.wss.twitch.tv/ws",
    sessionId: null,
    connectedAt: null,
    lastMessageAt: null,
    lastKeepaliveAt: null,
    lastKeepaliveTimeoutSeconds: null,
    lastNotificationAt: null,
    notificationCount: 0,
    lastCloseCode: null,
    lastCloseReason: null,
    lastError: null,
    lastErrorAt: null,
    reconnectAttempts: 0,
    nextReconnectAt: null,
    accessTokenPresent: false,
    clientIdPresent: false,
    subscriptions,
  };
}

interface ReportMeta {
  channelName?: string;
  isStreamLive?: boolean;
  vodMode?: boolean;
  redemptionPubSubStatus?: SubscriptionStatus | "disconnected";
}

function buildDiagnosticsReport(
  diagnostics: EventSubConnectionDiagnostics,
  meta: ReportMeta,
): string {
  const lines: string[] = [];
  lines.push("Mixchat Event Connection Diagnostics");
  lines.push(`Captured: ${new Date(diagnostics.capturedAt).toISOString()}`);
  lines.push(`Channel: ${meta.channelName || "unknown"}`);
  lines.push(
    `Stream status: ${meta.vodMode ? "VOD" : meta.isStreamLive ? "Live" : "Offline"}`,
  );
  if (typeof window !== "undefined") {
    lines.push(`Page: ${window.location.href}`);
    lines.push(`Browser online: ${navigator.onLine ? "yes" : "no"}`);
    lines.push(`User agent: ${navigator.userAgent}`);
  }
  lines.push("");
  lines.push("[EventSub connection]");
  lines.push(`Status: ${connectionStatusLabel(diagnostics.status)}`);
  lines.push(`Enabled: ${diagnostics.enabled ? "yes" : "no"}`);
  lines.push(`Endpoint: ${diagnostics.url}`);
  lines.push(`Session ID: ${diagnostics.sessionId || "none"}`);
  lines.push(
    `Connected at: ${diagnostics.connectedAt ? new Date(diagnostics.connectedAt).toISOString() : "never"}`,
  );
  lines.push(
    `Last message at: ${diagnostics.lastMessageAt ? new Date(diagnostics.lastMessageAt).toISOString() : "never"}`,
  );
  lines.push(
    `Last keepalive at: ${diagnostics.lastKeepaliveAt ? new Date(diagnostics.lastKeepaliveAt).toISOString() : "never"}`,
  );
  lines.push(
    `Keepalive timeout: ${diagnostics.lastKeepaliveTimeoutSeconds !== null ? `${diagnostics.lastKeepaliveTimeoutSeconds}s` : "unknown"}`,
  );
  lines.push(
    `Last notification at: ${diagnostics.lastNotificationAt ? new Date(diagnostics.lastNotificationAt).toISOString() : "never"}`,
  );
  lines.push(`Notifications received: ${diagnostics.notificationCount}`);
  lines.push(`Reconnect attempts: ${diagnostics.reconnectAttempts}`);
  lines.push(
    `Next reconnect at: ${diagnostics.nextReconnectAt ? new Date(diagnostics.nextReconnectAt).toISOString() : "none"}`,
  );
  lines.push(
    `Last close: ${diagnostics.lastCloseCode !== null ? `${diagnostics.lastCloseCode}${diagnostics.lastCloseReason ? ` ${diagnostics.lastCloseReason}` : ""}` : "none"}`,
  );
  lines.push(
    `Last error: ${diagnostics.lastError || "none"}${diagnostics.lastErrorAt ? ` (at ${new Date(diagnostics.lastErrorAt).toISOString()})` : ""}`,
  );
  lines.push(
    `Access token present: ${diagnostics.accessTokenPresent ? "yes" : "no"}`,
  );
  lines.push(
    `Client ID present: ${diagnostics.clientIdPresent ? "yes" : "no"}`,
  );
  lines.push("");
  lines.push(`[Subscriptions] (${diagnostics.subscriptions.length})`);
  if (diagnostics.subscriptions.length === 0) {
    lines.push("No subscriptions registered.");
  }
  for (const sub of diagnostics.subscriptions) {
    lines.push(
      `- ${subscriptionStatusLabel(sub.status)} ${sub.type} v${sub.version} | attempts=${sub.attempts} | lastAttempt=${sub.lastAttemptAt ? new Date(sub.lastAttemptAt).toISOString() : "never"} | lastConnected=${sub.lastConnectedAt ? new Date(sub.lastConnectedAt).toISOString() : "never"} | lastErrorStatus=${sub.lastErrorStatus ?? "none"} | lastError=${sub.lastError || "none"} | nextRetry=${sub.nextRetryAt ? new Date(sub.nextRetryAt).toISOString() : "none"}`,
    );
    lines.push(`  condition: ${JSON.stringify(sub.condition)}`);
  }
  if (meta.redemptionPubSubStatus !== undefined) {
    lines.push("");
    lines.push("[Channel Points PubSub]");
    lines.push(
      `Status: ${subscriptionStatusLabel(meta.redemptionPubSubStatus)}`,
    );
    lines.push("Endpoint: wss://pubsub-edge.twitch.tv");
    lines.push("Feed: Channel point redemptions");
  }
  return lines.join("\n");
}

function StatusPill({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={`event-connections-status event-connections-status--${statusTone(status)}`}
    >
      <span className="event-connections-status-dot" />
      <span>{label}</span>
    </span>
  );
}

function InfoRow({
  label,
  children,
  title,
}: {
  label: string;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <div className="event-connections-info-row">
      <span className="event-connections-info-label">{label}</span>
      <span className="event-connections-info-value" title={title}>
        {children}
      </span>
    </div>
  );
}

function getStreamStatusText(vodMode: boolean, isStreamLive?: boolean) {
  if (vodMode) return "VOD";
  return isStreamLive ? "Live" : "Offline";
}

function formatSessionId(sessionId: string | null): string {
  return sessionId || "Not available";
}

function formatConnectedAt(ms: number | null, now: number): string {
  if (!ms) return "Not connected";
  return `${formatTime(ms)} (${formatElapsed(now - ms)})`;
}

function formatKeepaliveTimeout(seconds: number | null): string {
  return seconds !== null ? `${seconds}s` : "Unknown";
}

function formatNextReconnect(ms: number | null, now: number): string {
  if (!ms) return "Not scheduled";
  return `${formatTime(ms)} (${formatElapsed(ms - now)})`;
}

function formatLastClose(code: number | null, reason: string | null): string {
  if (code === null) return "None";
  return `${code}${reason ? ` ${reason}` : ""}`;
}

function formatPresence(present: boolean): string {
  return present ? "Present" : "Missing";
}

function getBrowserDisplayInfo() {
  if (typeof navigator === "undefined") {
    return { online: "No", userAgent: "Unavailable" };
  }
  return {
    online: navigator.onLine ? "Yes" : "No",
    userAgent: navigator.userAgent,
  };
}

function diagnosticsFingerprint(
  diagnostics: EventSubConnectionDiagnostics,
): string {
  return JSON.stringify({ ...diagnostics, capturedAt: 0 });
}

function getAlertText(diagnostics: EventSubConnectionDiagnostics) {
  const errorSubscriptions = diagnostics.subscriptions.filter(
    (sub) => sub.status === "error" || sub.status === "scope_error",
  );
  if (diagnostics.lastError && diagnostics.status !== "connected") {
    return diagnostics.lastError;
  }
  if (errorSubscriptions.length === 0) return null;
  return `${errorSubscriptions.length} subscription${errorSubscriptions.length === 1 ? "" : "s"} failed. Check the error column below.`;
}

function resolveDiagnostics(
  getConnectionDiagnostics?: () => EventSubConnectionDiagnostics,
  subscriptionStatuses?: Map<string, SubscriptionStatus>,
): EventSubConnectionDiagnostics {
  return getConnectionDiagnostics
    ? getConnectionDiagnostics()
    : buildFallbackDiagnostics(subscriptionStatuses);
}

function handleBackdropClick(
  event: React.MouseEvent<HTMLDivElement>,
  backdropPressedRef: React.RefObject<boolean>,
  onClose: () => void,
) {
  if (!backdropPressedRef.current) return;
  if (event.target !== event.currentTarget) return;
  onClose();
}

function ConnectionOverviewSection({
  diagnostics,
  now,
  isStreamLive,
  vodMode,
}: {
  diagnostics: EventSubConnectionDiagnostics;
  now: number;
  isStreamLive?: boolean;
  vodMode: boolean;
}) {
  const browser = getBrowserDisplayInfo();
  return (
    <section className="event-connections-section">
      <h3>Connection overview</h3>
      <div className="event-connections-grid">
        <InfoRow label="EventSub status">
          <StatusPill
            status={diagnostics.status}
            label={connectionStatusLabel(diagnostics.status)}
          />
        </InfoRow>
        <InfoRow label="Stream status">
          {getStreamStatusText(vodMode, isStreamLive)}
        </InfoRow>
        <InfoRow label="Endpoint" title={diagnostics.url}>
          <code>{diagnostics.url}</code>
        </InfoRow>
        <InfoRow label="Session ID" title={diagnostics.sessionId ?? undefined}>
          <code>{formatSessionId(diagnostics.sessionId)}</code>
        </InfoRow>
        <InfoRow label="Connected">
          {formatConnectedAt(diagnostics.connectedAt, now)}
        </InfoRow>
        <InfoRow label="Last message">
          {formatTimeWithAge(diagnostics.lastMessageAt, now)}
        </InfoRow>
        <InfoRow label="Last keepalive">
          {formatTimeWithAge(diagnostics.lastKeepaliveAt, now)}
        </InfoRow>
        <InfoRow label="Keepalive timeout">
          {formatKeepaliveTimeout(diagnostics.lastKeepaliveTimeoutSeconds)}
        </InfoRow>
        <InfoRow label="Last event notification">
          {formatTimeWithAge(diagnostics.lastNotificationAt, now)}
        </InfoRow>
        <InfoRow label="Events received">
          {diagnostics.notificationCount}
        </InfoRow>
        <InfoRow label="Reconnect attempts">
          {diagnostics.reconnectAttempts}
        </InfoRow>
        <InfoRow label="Next reconnect">
          {formatNextReconnect(diagnostics.nextReconnectAt, now)}
        </InfoRow>
        <InfoRow label="Last close">
          {formatLastClose(
            diagnostics.lastCloseCode,
            diagnostics.lastCloseReason,
          )}
        </InfoRow>
        <InfoRow label="Access token">
          {formatPresence(diagnostics.accessTokenPresent)}
        </InfoRow>
        <InfoRow label="Client ID">
          {formatPresence(diagnostics.clientIdPresent)}
        </InfoRow>
        <InfoRow label="Captured">{formatTime(diagnostics.capturedAt)}</InfoRow>
        <InfoRow label="Browser online">{browser.online}</InfoRow>
        <InfoRow label="User agent" title={browser.userAgent}>
          <span className="event-connections-truncate">
            {browser.userAgent}
          </span>
        </InfoRow>
      </div>
      {diagnostics.lastError && (
        <div className="event-connections-error-detail">
          <span>Last error</span>
          <code>{diagnostics.lastError}</code>
          {diagnostics.lastErrorAt && (
            <span>{formatTime(diagnostics.lastErrorAt)}</span>
          )}
        </div>
      )}
    </section>
  );
}

function SubscriptionRow({
  sub,
  now,
}: {
  sub: EventSubSubscriptionDiagnostics;
  now: number;
}) {
  const errorText = sub.lastError
    ? `${sub.lastErrorStatus ? `HTTP ${sub.lastErrorStatus}: ` : ""}${sub.lastError}`
    : "None";
  const nextRetry = sub.nextRetryAt
    ? `${formatTime(sub.nextRetryAt)} (${formatElapsed(sub.nextRetryAt - now)})`
    : "None";
  return (
    <tr>
      <td>
        <StatusPill
          status={sub.status}
          label={subscriptionStatusLabel(sub.status)}
        />
      </td>
      <td>
        <div className="event-connections-event-name">
          {FRIENDLY_NAMES[sub.type] || sub.type}
        </div>
        <code className="event-connections-event-type">{sub.type}</code>
      </td>
      <td>{sub.version}</td>
      <td>{sub.attempts}</td>
      <td>{formatTime(sub.lastAttemptAt)}</td>
      <td>{formatTime(sub.lastConnectedAt)}</td>
      <td>
        {sub.lastError ? (
          <span className="event-connections-error-cell">{errorText}</span>
        ) : (
          errorText
        )}
      </td>
      <td>{nextRetry}</td>
      <td>
        <code className="event-connections-condition">
          {JSON.stringify(sub.condition)}
        </code>
      </td>
    </tr>
  );
}

function SubscriptionsSection({
  diagnostics,
  now,
}: {
  diagnostics: EventSubConnectionDiagnostics;
  now: number;
}) {
  return (
    <section className="event-connections-section">
      <h3>Subscriptions ({diagnostics.subscriptions.length})</h3>
      {diagnostics.subscriptions.length === 0 ? (
        <p className="event-connections-empty">
          No EventSub subscriptions are registered.
        </p>
      ) : (
        <div className="event-connections-table-wrap">
          <table className="event-connections-table">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">Event</th>
                <th scope="col">Version</th>
                <th scope="col">Attempts</th>
                <th scope="col">Last attempt</th>
                <th scope="col">Last connected</th>
                <th scope="col">Last error</th>
                <th scope="col">Next retry</th>
                <th scope="col">Condition</th>
              </tr>
            </thead>
            <tbody>
              {diagnostics.subscriptions.map((sub) => (
                <SubscriptionRow key={sub.key} sub={sub} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PubSubSection({
  status,
}: {
  status: SubscriptionStatus | "disconnected";
}) {
  return (
    <section className="event-connections-section">
      <h3>Channel Points (PubSub)</h3>
      <div className="event-connections-grid">
        <InfoRow label="Status">
          <StatusPill status={status} label={subscriptionStatusLabel(status)} />
        </InfoRow>
        <InfoRow label="Endpoint">
          <code>wss://pubsub-edge.twitch.tv</code>
        </InfoRow>
        <InfoRow label="Feed">Channel point redemptions</InfoRow>
      </div>
    </section>
  );
}

function EventConnectionsHeader({
  copied,
  channelName,
  onCopy,
  onClose,
}: {
  copied: boolean;
  channelName?: string;
  onCopy: () => void;
  onClose: () => void;
}) {
  return (
    <div className="event-connections-header">
      <div>
        <h2 id="event-connections-title">Event Connections</h2>
        <p>
          Twitch EventSub and channel point connection diagnostics for{" "}
          {channelName || "this channel"}.
        </p>
      </div>
      <div className="event-connections-header-actions">
        <button
          type="button"
          className="event-connections-copy-button"
          onClick={onCopy}
          title="Copy all connection diagnostics"
        >
          {copied ? <MdCheck size={15} /> : <MdContentCopy size={15} />}
          <span>{copied ? "Copied" : "Copy diagnostics"}</span>
        </button>
        <button
          type="button"
          className="event-connections-close-button"
          onClick={onClose}
          title="Close"
          aria-label="Close"
        >
          <MdClose size={18} />
        </button>
      </div>
    </div>
  );
}

interface EventConnectionsModalProps {
  onClose: () => void;
  subscriptionStatuses?: Map<string, SubscriptionStatus>;
  redemptionPubSubStatus?: SubscriptionStatus | "disconnected";
  getConnectionDiagnostics?: () => EventSubConnectionDiagnostics;
  channelName?: string;
  isStreamLive?: boolean;
  vodMode?: boolean;
}

export default function EventConnectionsModal({
  onClose,
  subscriptionStatuses,
  redemptionPubSubStatus,
  getConnectionDiagnostics,
  channelName,
  isStreamLive,
  vodMode = false,
}: EventConnectionsModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const backdropPressedRef = useRef(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [diagnostics, setDiagnostics] = useState<EventSubConnectionDiagnostics>(
    () => resolveDiagnostics(getConnectionDiagnostics, subscriptionStatuses),
  );

  useEffect(() => {
    let lastFingerprint = "";
    const update = () => {
      const next = resolveDiagnostics(
        getConnectionDiagnostics,
        subscriptionStatuses,
      );
      const fingerprint = diagnosticsFingerprint(next);
      setNow(Date.now());
      if (fingerprint === lastFingerprint) return;
      lastFingerprint = fingerprint;
      setDiagnostics(next);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [getConnectionDiagnostics, subscriptionStatuses]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const layerId = registerModalLayer();
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModalLayer(layerId)) return;
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const container = dialogRef.current;
      if (!container) return;
      trapTabKey(container, event);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      unregisterModalLayer(layerId);
      previouslyFocusedRef.current?.focus();
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const report = useMemo(
    () =>
      buildDiagnosticsReport(diagnostics, {
        channelName,
        isStreamLive,
        vodMode,
        redemptionPubSubStatus,
      }),
    [diagnostics, channelName, isStreamLive, vodMode, redemptionPubSubStatus],
  );

  const handleCopy = async () => {
    const clipboard =
      typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clipboard?.writeText) {
      setCopied(false);
      return;
    }
    try {
      await clipboard.writeText(report);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const alertText = getAlertText(diagnostics);

  return createPortal(
    <div
      className="event-connections-overlay"
      role="presentation"
      onMouseDown={(event) => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) =>
        handleBackdropClick(event, backdropPressedRef, onClose)
      }
    >
      <div
        ref={dialogRef}
        className="event-connections-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-connections-title"
        tabIndex={-1}
      >
        <EventConnectionsHeader
          copied={copied}
          channelName={channelName}
          onCopy={handleCopy}
          onClose={onClose}
        />

        <div className="event-connections-body">
          {alertText && (
            <div className="event-connections-alert" role="alert">
              {alertText}
            </div>
          )}

          <ConnectionOverviewSection
            diagnostics={diagnostics}
            now={now}
            isStreamLive={isStreamLive}
            vodMode={vodMode}
          />
          <SubscriptionsSection diagnostics={diagnostics} now={now} />
          {redemptionPubSubStatus !== undefined && (
            <PubSubSection status={redemptionPubSubStatus} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
