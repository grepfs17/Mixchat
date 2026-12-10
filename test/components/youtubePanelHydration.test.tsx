import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import YouTubePanel from "../../src/components/chat/shared/YouTubePanel";

const baseProps = {
  linkedYoutubeUrl: "https://www.youtube.com/@channel",
  youtubeVideoId: "abc123",
  ytNotice: null,
  channel: "chan",
  useYoutubeEmbed: true,
  ytMessages: [],
  ytOptimisticMessages: [],
  ytLoading: false,
  ytError: null,
  onSetManualVideoId: vi.fn(),
  onSetShowYoutubeSection: vi.fn(),
  fontSize: 13,
  chatFont: "inter" as const,
  splitChatEnabled: false,
  showDeletedMessages: false,
  onYtMessages: vi.fn(),
  onOptimisticMessage: vi.fn(),
  onOptimisticFailed: vi.fn(),
  onError: vi.fn(),
};

describe("YouTubePanel embed hydration", () => {
  it("does not render the embed iframe on the server", () => {
    const html = renderToString(<YouTubePanel {...baseProps} />);

    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("YouTube Live Chat");
  });

  it("mounts the embed iframe after hydration", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<YouTubePanel {...baseProps} />);
    document.body.appendChild(container);

    render(<YouTubePanel {...baseProps} />, { container, hydrate: true });

    await waitFor(() => {
      expect(container.querySelector("iframe")).not.toBeNull();
    });
    expect(
      container.querySelector("iframe")?.getAttribute("src"),
    ).toContain("youtube.com/live_chat");

    container.remove();
  });
});
