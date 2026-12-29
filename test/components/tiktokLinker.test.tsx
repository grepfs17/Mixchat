import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TikTokLinker from "../../src/components/TikTokLinker";
import {
  addTikTokLink,
  getTikTokLinkForChannel,
} from "../../src/lib/tiktokLinks";

const availableChannels = [
  {
    id: "a",
    name: "chanA",
    displayName: "Channel A",
    title: "Channel A title",
    profileImageUrl: "",
  },
  {
    id: "b",
    name: "chanB",
    displayName: "Channel B",
    title: "Channel B title",
    profileImageUrl: "",
  },
];

describe("TikTokLinker component", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("displays an existing link and allows removal", async () => {
    addTikTokLink({
      twitchChannelId: "a",
      twitchDisplayName: "Channel A",
      tiktokUsername: "user_a",
    });

    render(
      <TikTokLinker availableChannels={availableChannels} onClose={vi.fn()} />,
    );

    expect(screen.getByText("Channel A")).toBeInTheDocument();
    expect(screen.getByText("@user_a")).toBeInTheDocument();

    await userEvent.click(screen.getByTitle("Remove TikTok link"));
    await screen.findByText("No TikTok accounts linked yet");
  });

  it("adds a link from a live URL", async () => {
    const onLinksChanged = vi.fn();
    render(
      <TikTokLinker
        availableChannels={availableChannels}
        onClose={vi.fn()}
        onLinksChanged={onLinksChanged}
      />,
    );

    const channelSearch = screen.getByLabelText("Search followed channels");
    await userEvent.click(channelSearch);
    await userEvent.click(screen.getByText("Channel A"));

    await userEvent.type(
      screen.getByLabelText("TikTok username or URL"),
      "https://www.tiktok.com/@newuser/live",
    );
    await userEvent.click(screen.getByRole("button", { name: /Link/i }));

    expect(getTikTokLinkForChannel("a")).toBe("newuser");
    expect(onLinksChanged).toHaveBeenCalled();
  });

  it("rejects invalid TikTok input", async () => {
    render(
      <TikTokLinker availableChannels={availableChannels} onClose={vi.fn()} />,
    );

    await userEvent.click(screen.getByLabelText("Search followed channels"));
    await userEvent.click(screen.getByText("Channel A"));
    await userEvent.type(
      screen.getByLabelText("TikTok username or URL"),
      "not a valid user!",
    );
    const linkButton = screen.getByRole("button", { name: /Link/i });
    expect(linkButton).toBeDisabled();
  });

  it("links a TikTok channel to the logged-in Twitch account", async () => {
    const onLinksChanged = vi.fn();
    render(
      <TikTokLinker
        availableChannels={availableChannels}
        ownChannel={{
          id: "own-id",
          name: "mylogin",
          displayName: "My Login",
        }}
        onClose={vi.fn()}
        onLinksChanged={onLinksChanged}
      />,
    );

    expect(
      screen.getByText("Your TikTok channel (@mylogin)"),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText("Your TikTok username or URL"),
      "@my_tiktok",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Link your channel" }),
    );

    expect(getTikTokLinkForChannel("own-id")).toBe("my_tiktok");
    expect(screen.getByText("@my_tiktok")).toBeInTheDocument();
    expect(onLinksChanged).toHaveBeenCalled();
  });
});
