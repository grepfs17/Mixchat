import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TwitchScopesModal from "../../src/components/TwitchScopesModal";

describe("TwitchScopesModal", () => {
  it("lists the missing scopes and offers reconnect", () => {
    const onReconnect = vi.fn();
    const onClose = vi.fn();

    render(
      <TwitchScopesModal
        missingScopes={[
          "channel:manage:vips",
          "moderator:manage:chat_settings",
        ]}
        onReconnect={onReconnect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Twitch login needs updating")).toBeInTheDocument();
    expect(screen.getByText("channel:manage:vips")).toBeInTheDocument();
    expect(
      screen.getByText("moderator:manage:chat_settings"),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 permissions/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Reconnect Twitch/ }));
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("closes with Not now, backdrop click, or Escape", () => {
    const onClose = vi.fn();

    render(
      <TwitchScopesModal
        missingScopes={["channel:manage:vips"]}
        onReconnect={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    fireEvent.click(screen.getByRole("presentation"));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
