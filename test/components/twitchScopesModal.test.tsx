import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TwitchScopesModal from "../../src/components/TwitchScopesModal";
import EventConnectionsModal from "../../src/components/chat/shared/EventConnectionsModal";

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
    const overlay = screen.getByRole("presentation");
    fireEvent.mouseDown(overlay);
    fireEvent.click(overlay);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("ignores a backdrop click when the press started inside the modal", () => {
    const onClose = vi.fn();

    render(
      <TwitchScopesModal
        missingScopes={["channel:manage:vips"]}
        onReconnect={vi.fn()}
        onClose={onClose}
      />,
    );

    const overlay = screen.getByRole("presentation");
    fireEvent.mouseDown(screen.getByRole("dialog"));
    fireEvent.click(overlay);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("moves focus into the dialog, traps Tab, and restores focus on unmount", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(
      <TwitchScopesModal
        missingScopes={["channel:manage:vips"]}
        onReconnect={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveFocus();

    const last = screen.getByRole("button", { name: "Not now" });
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(
      screen.getByRole("button", { name: /Reconnect Twitch/ }),
    ).toHaveFocus();

    unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it("only closes the topmost modal on Escape", () => {
    const onEventClose = vi.fn();
    const onScopesClose = vi.fn();

    render(
      <>
        <EventConnectionsModal
          subscriptionStatuses={new Map()}
          onClose={onEventClose}
        />
        <TwitchScopesModal
          missingScopes={["channel:manage:vips"]}
          onReconnect={vi.fn()}
          onClose={onScopesClose}
        />
      </>,
    );

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onScopesClose).toHaveBeenCalledTimes(1);
    expect(onEventClose).not.toHaveBeenCalled();
  });
});
