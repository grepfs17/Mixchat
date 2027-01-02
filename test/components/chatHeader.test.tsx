import {
  render,
  screen,
  fireEvent,
  within,
  waitFor,
} from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import ChatHeader from "../../src/components/chat/display/ChatHeader";
import { ModerationContext } from "../../src/contexts/ModerationContext";

function openStatusModal() {
  fireEvent.doubleClick(
    screen.getByTitle("Double-click for event connection diagnostics"),
  );
}

describe("ChatHeader: stream tools", () => {
  it("opens stream tools without passing the click event", () => {
    const onOpenModTools = vi.fn();

    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        showModTools
        onOpenModTools={onOpenModTools}
      />,
    );

    fireEvent.click(screen.getByTitle("Stream tools (giveaway, etc.)"));

    expect(onOpenModTools).toHaveBeenCalledTimes(1);
    expect(onOpenModTools).toHaveBeenCalledWith();
  });
});

describe("ChatHeader: redemption PubSub status", () => {
  it("shows the PubSub feed status as connected in the modal", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        redemptionPubSubStatus="connected"
      />,
    );

    openStatusModal();

    expect(screen.getByText("Channel Points (PubSub)")).toBeInTheDocument();
    expect(screen.getByText("connected")).toBeInTheDocument();
  });

  it("labels a disabled PubSub feed as disabled", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        redemptionPubSubStatus="disconnected"
      />,
    );

    openStatusModal();

    const section = screen
      .getByText("Channel Points (PubSub)")
      .closest(".event-connections-section") as HTMLElement;
    expect(within(section).getByText("disabled")).toBeInTheDocument();
  });

  it("renders the error state for a dropped PubSub connection", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        redemptionPubSubStatus="error"
      />,
    );

    openStatusModal();

    expect(screen.getByText("Channel Points (PubSub)")).toBeInTheDocument();
    expect(screen.getByText("error")).toBeInTheDocument();
  });

  it("does not render the PubSub row when the status is not provided", () => {
    render(<ChatHeader subscriptionStatuses={new Map()} />);

    openStatusModal();

    expect(
      screen.queryByText("Channel Points (PubSub)"),
    ).not.toBeInTheDocument();
  });
});
describe("ChatHeader: event connections modal", () => {
  const diagnostics = {
    capturedAt: Date.UTC(2027, 0, 2, 12, 0, 0),
    enabled: true,
    status: "connected" as const,
    url: "wss://eventsub.wss.twitch.tv/ws",
    sessionId: "sess-123",
    connectedAt: Date.UTC(2027, 0, 2, 11, 59, 0),
    lastMessageAt: Date.UTC(2027, 0, 2, 11, 59, 55),
    lastKeepaliveAt: Date.UTC(2027, 0, 2, 11, 59, 50),
    lastKeepaliveTimeoutSeconds: 10,
    lastNotificationAt: Date.UTC(2027, 0, 2, 11, 59, 40),
    notificationCount: 4,
    lastCloseCode: 4001,
    lastCloseReason: "stale eventsub session",
    lastError: "Subscription failed",
    lastErrorAt: Date.UTC(2027, 0, 2, 11, 58, 0),
    reconnectAttempts: 2,
    nextReconnectAt: null,
    accessTokenPresent: true,
    clientIdPresent: true,
    subscriptions: [
      {
        key: 'channel.raid:{"to_broadcaster_user_id":"123"}',
        type: "channel.raid",
        version: "1",
        condition: { to_broadcaster_user_id: "123" },
        status: "error" as const,
        attempts: 3,
        lastAttemptAt: Date.UTC(2027, 0, 2, 11, 58, 0),
        lastConnectedAt: null,
        lastError: "bad condition",
        lastErrorStatus: 400,
        nextRetryAt: null,
      },
    ],
  };

  it("opens only on double-click of the live/offline mark", () => {
    render(<ChatHeader subscriptionStatuses={new Map()} isStreamLive />);

    const badge = screen.getByTitle(
      "Double-click for event connection diagnostics",
    );
    fireEvent.click(badge);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.doubleClick(badge);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows connection details and subscription errors", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        getConnectionDiagnostics={() => diagnostics}
        redemptionPubSubStatus="connected"
        channelName="streamer"
        isStreamLive
      />,
    );

    openStatusModal();

    expect(screen.getByText("Event Connections")).toBeInTheDocument();
    expect(screen.getByText("sess-123")).toBeInTheDocument();
    expect(
      screen.getAllByText("wss://eventsub.wss.twitch.tv/ws").length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Subscription failed").length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText(/HTTP 400: bad condition/)).toBeInTheDocument();
    expect(screen.getByText("Channel Points (PubSub)")).toBeInTheDocument();
  });

  it("copies all diagnostics from the modal", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    try {
      render(
        <ChatHeader
          subscriptionStatuses={new Map()}
          getConnectionDiagnostics={() => diagnostics}
          redemptionPubSubStatus="error"
          channelName="streamer"
          isStreamLive
        />,
      );

      openStatusModal();
      fireEvent.click(screen.getByTitle("Copy all connection diagnostics"));

      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      const report = writeText.mock.calls[0][0] as string;
      expect(report).toContain("Mixchat Event Connection Diagnostics");
      expect(report).toContain("Channel: streamer");
      expect(report).toContain("Session ID: sess-123");
      expect(report).toContain("lastErrorStatus=400");
      expect(report).toContain("lastError=bad condition");
      expect(report).toContain("Last error: Subscription failed");
      expect(report).toContain("[Channel Points PubSub]");
      expect(report).toContain("Status: error");
    } finally {
      if (clipboardDescriptor) {
        Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "clipboard");
      }
    }
  });
});

describe("ChatHeader: stream notes", () => {
  it("opens stream notes from the stream info bar", () => {
    const onOpenStreamNotes = vi.fn();

    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        onOpenStreamNotes={onOpenStreamNotes}
      />,
    );

    fireEvent.click(screen.getByTitle("Stream notes"));

    expect(onOpenStreamNotes).toHaveBeenCalledTimes(1);
  });
});

describe("ChatHeader: platform action menus", () => {
  it("groups Twitch actions in a dropdown", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        isOnOwnChannel
        channelName="streamer"
      />,
    );

    fireEvent.click(screen.getByTitle("Twitch actions"));

    expect(
      screen.getByRole("menu", { name: "Twitch actions" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Open Twitch stream popout")).toBeInTheDocument();

    const modLink = screen.getByText("Open Twitch moderator page").closest("a");
    expect(modLink).toHaveAttribute(
      "href",
      "https://www.twitch.tv/moderator/streamer",
    );
    expect(modLink).toHaveAttribute("target", "_blank");
  });

  it("opens the Twitch stream popout from the menu", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        isOnOwnChannel
        channelName="streamer"
      />,
    );

    fireEvent.click(screen.getByTitle("Twitch actions"));
    fireEvent.click(screen.getByText("Open Twitch stream popout"));

    expect(openSpy).toHaveBeenCalledWith(
      "https://www.twitch.tv/popout/moderator/streamer/player?id=1",
      "twitch-stream-popout",
      "width=1280,height=720,noopener,noreferrer",
    );

    openSpy.mockRestore();
  });

  it("groups YouTube actions and links the current live stream", () => {
    render(
      <ModerationContext.Provider
        value={{
          isModerator: false,
          modModeActive: false,
          compactActions: false,
          youtubeVideoId: "abc123",
        }}
      >
        <ChatHeader subscriptionStatuses={new Map()} />
      </ModerationContext.Provider>,
    );

    fireEvent.click(screen.getByTitle("YouTube actions"));

    expect(
      screen.getByRole("menu", { name: "YouTube actions" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Open YouTube chat popout")).toBeInTheDocument();

    const streamLink = screen.getByText("Open YouTube stream").closest("a");
    expect(streamLink).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=abc123",
    );
    expect(streamLink).toHaveAttribute("target", "_blank");
  });

  it("closes an open menu on Escape", () => {
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        isOnOwnChannel
        channelName="streamer"
      />,
    );

    fireEvent.click(screen.getByTitle("Twitch actions"));
    expect(
      screen.getByRole("menu", { name: "Twitch actions" }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(
      screen.queryByRole("menu", { name: "Twitch actions" }),
    ).not.toBeInTheDocument();
  });
});

describe("ChatHeader: VOD mode", () => {
  it("shows the VOD badge, hides stats, and keeps stream notes", () => {
    const onOpenStreamNotes = vi.fn();
    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        vodMode
        isOnOwnChannel
        channelName="streamer"
        onOpenChatStats={vi.fn()}
        onOpenStreamNotes={onOpenStreamNotes}
      />,
    );

    expect(screen.getByText("VOD")).toBeInTheDocument();
    expect(screen.queryByTitle("Chat stats")).not.toBeInTheDocument();

    const notesButton = screen.getByTitle("Stream notes");
    fireEvent.click(notesButton);
    expect(onOpenStreamNotes).toHaveBeenCalledTimes(1);
  });

  it("downloads the VOD and offers JSON and HTML chat downloads", () => {
    const onDownloadVod = vi.fn();
    const onDownloadVodChat = vi.fn();

    render(
      <ChatHeader
        subscriptionStatuses={new Map()}
        vodMode
        onDownloadVod={onDownloadVod}
        onDownloadVodChat={onDownloadVodChat}
      />,
    );

    fireEvent.click(screen.getByTitle("Download VOD"));
    expect(onDownloadVod).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTitle("Download VOD chat"));
    fireEvent.click(screen.getByText("Download chat as JSON"));
    expect(onDownloadVodChat).toHaveBeenCalledWith("json");

    fireEvent.click(screen.getByTitle("Download VOD chat"));
    fireEvent.click(screen.getByText("Download chat as HTML"));
    expect(onDownloadVodChat).toHaveBeenCalledWith("html");
  });
});
