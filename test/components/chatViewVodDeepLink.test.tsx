import { useCallback, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import ChatView from "../../src/components/app/ChatView";
import type { MixchatVodDeepLink } from "../../src/lib/notes/types";
import { dispatchOpenVodEvent } from "../../src/lib/openVodEvent";

vi.mock("../../src/components/chat/ChatApp", () => ({
  default: (props: {
    unifyChatEnabled?: boolean;
    useYoutubeEmbed?: boolean;
  }) => (
    <div
      data-testid="chat-app"
      data-unify-chat={String(props.unifyChatEnabled)}
      data-use-youtube-embed={String(props.useYoutubeEmbed)}
    />
  ),
}));
vi.mock("../../src/components/chat/shared/YoutubeStreamSelect", () => ({
  default: () => null,
}));
vi.mock("../../src/components/StreamEmbed", () => ({
  default: () => null,
}));
vi.mock("../../src/components/TwitchVods", () => ({
  default: ({
    activeMedia,
  }: {
    activeMedia: { type: string; id: string; startTimeMs?: number } | null;
  }) => (
    <div
      data-testid="twitch-vods"
      data-active-vod={activeMedia?.type === "vod" ? activeMedia.id : ""}
      data-start-time-ms={String(activeMedia?.startTimeMs ?? "")}
    />
  ),
  clipExplorerUrl: (url: string) => url,
}));

interface HarnessProps {
  deepLink: MixchatVodDeepLink | null;
  show: boolean;
  consumed: () => void;
}

/**
 * Mirrors AppContainer: the deep link lives above ChatView and is dropped when
 * ChatView reports it consumed, while ChatView itself unmounts when the viewer
 * goes home and comes back.
 */
function DeepLinkHarness({ deepLink, show, consumed }: HarnessProps) {
  const [initialVod, setInitialVod] = useState<MixchatVodDeepLink | null>(
    deepLink,
  );
  const handleConsumed = useCallback(() => {
    consumed();
    setInitialVod(null);
  }, [consumed]);

  if (!show) return null;
  return (
    <ChatView
      {...makeProps({ initialVod, onInitialVodConsumed: handleConsumed })}
    />
  );
}

type ChatViewProps = Parameters<typeof ChatView>[0];

function makeProps(overrides: Partial<ChatViewProps> = {}): ChatViewProps {
  return {
    selectedTwitchChannel: "1",
    selectedTwitchChannelName: "alpha",
    selectedTwitchChannelDisplayName: "Alpha",
    showStreamEmbed: true,
    setShowStreamEmbed: vi.fn(),
    viewerCount: null,
    channelIsLive: false,
    leftColumnVisible: false,
    setLeftColumnVisible: vi.fn(),
    linkedYoutubeUrl: null,
    youtubeStreams: {
      videos: [],
      selectedVideoId: null,
      channelId: null,
      loading: false,
      error: null,
      notice: null,
      selectVideo: vi.fn(),
      setManualVideoId: vi.fn(),
    },
    playerType: "embed",
    setPlayerType: vi.fn(),
    hlsQualities: [],
    setHlsQualities: vi.fn(),
    selectedHlsQualityIdx: 0,
    setSelectedHlsQualityIdx: vi.fn(),
    showHlsQualityMenu: false,
    setShowHlsQualityMenu: vi.fn(),
    embedRef: { current: null },
    isDragging: false,
    setIsDragging: vi.fn(),
    streamTransition: null,
    setStreamTransition: vi.fn(),
    onTwitchLogin: vi.fn(),
    onYoutubeLogin: vi.fn(),
    onChannelSelect: vi.fn(),
    chatSettings: { chatLayoutChannelOverrides: {} },
    initialVod: null,
    ...overrides,
  } as ChatViewProps;
}

describe("ChatView per-channel layout", () => {
  it("passes the resolved layout and official embed flags to ChatApp", () => {
    render(
      <ChatView
        {...makeProps({
          selectedTwitchChannelName: "foochannel",
          chatSettings: {
            chatLayoutChannelOverrides: { foochannel: "embed" },
            unifyChatEnabled: true,
            useYoutubeEmbed: false,
          } as unknown as ChatViewProps["chatSettings"],
        })}
      />,
    );

    const chatApp = screen.getByTestId("chat-app");
    expect(chatApp).toHaveAttribute("data-unify-chat", "false");
    expect(chatApp).toHaveAttribute("data-use-youtube-embed", "true");
  });
});

describe("ChatView deep-linked VOD", () => {
  it("applies the link once and never again after a remount", async () => {
    const deepLink: MixchatVodDeepLink = {
      channel: "alpha",
      vodId: "123",
      offsetMs: 65_000,
    };
    const consumed = vi.fn();

    const view = render(
      <DeepLinkHarness deepLink={deepLink} show consumed={consumed} />,
    );

    await waitFor(() => {
      const vods = screen.getByTestId("twitch-vods");
      expect(vods).toHaveAttribute("data-active-vod", "123");
      expect(vods).toHaveAttribute("data-start-time-ms", "65000");
    });
    expect(consumed).toHaveBeenCalledTimes(1);

    // Viewer goes home: ChatView unmounts while the deep link is already gone.
    view.rerender(
      <DeepLinkHarness deepLink={deepLink} show={false} consumed={consumed} />,
    );
    expect(screen.queryByTestId("twitch-vods")).toBeNull();

    view.rerender(
      <DeepLinkHarness deepLink={deepLink} show consumed={consumed} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("twitch-vods")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("twitch-vods")).toHaveAttribute(
      "data-active-vod",
      "",
    );
    expect(consumed).toHaveBeenCalledTimes(1);
  });

  it("drops the link when another channel is selected first", async () => {
    const deepLink: MixchatVodDeepLink = {
      channel: "alpha",
      vodId: "123",
      offsetMs: 65_000,
    };
    const consumed = vi.fn();

    render(
      <ChatView
        {...makeProps({
          selectedTwitchChannelName: "beta",
          selectedTwitchChannelDisplayName: "Beta",
          initialVod: deepLink,
          onInitialVodConsumed: consumed,
        })}
      />,
    );

    await waitFor(() => expect(consumed).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("twitch-vods")).toHaveAttribute(
      "data-active-vod",
      "",
    );
  });

  it("opens a VOD in-app when the archive asks and leaves other channels alone", async () => {
    render(<ChatView {...makeProps()} />);

    await waitFor(() =>
      expect(screen.getByTestId("twitch-vods")).toBeInTheDocument(),
    );

    expect(
      dispatchOpenVodEvent({
        channel: "alpha",
        vodId: "555",
        offsetMs: 60_000,
      }),
    ).toBe(true);
    await waitFor(() => {
      const vods = screen.getByTestId("twitch-vods");
      expect(vods).toHaveAttribute("data-active-vod", "555");
      expect(vods).toHaveAttribute("data-start-time-ms", "60000");
    });

    // Another channel's note keeps its normal deep-link navigation.
    expect(
      dispatchOpenVodEvent({ channel: "beta", vodId: "777", offsetMs: null }),
    ).toBe(false);
    expect(screen.getByTestId("twitch-vods")).toHaveAttribute(
      "data-active-vod",
      "555",
    );
  });
});
