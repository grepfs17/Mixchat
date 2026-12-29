import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import EmbedConfigModal from "../../src/components/EmbedConfigModal";
import { isFirstMessageChannelInScope } from "../../src/components/chat/ChatAppContent";
import { SettingsProvider } from "../../src/contexts/SettingsContext";
import type { UseChatSettingsResult } from "../../src/hooks/app/useChatSettings";

vi.mock("../../src/lib/driveSync", () => ({
  backupSettingsToDrive: vi.fn(),
  restoreSettingsFromDrive: vi.fn(),
}));

vi.mock("../../src/hooks/chat/useTwitchChat", () => ({
  playMentionSoundPreview: vi.fn(),
  MENTION_SOUND_OPTIONS: [],
}));

const FOLLOWING = [
  { name: "foochannel", displayName: "FooChannel" },
  { name: "barchannel", displayName: "BarChannel" },
];

function makeSettings(
  overrides: Partial<UseChatSettingsResult> = {},
): UseChatSettingsResult {
  const noop = vi.fn();
  return {
    embedDefaultOpen: false,
    setEmbedDefaultOpen: noop,
    showStreamEmbed: false,
    setShowStreamEmbed: noop,
    unifyChatEnabled: true,
    setUnifyChatEnabled: noop,
    chatLayoutChannelOverrides: {},
    setChatLayoutChannelOverride: noop,
    useYoutubeEmbed: false,
    setUseYoutubeEmbed: noop,
    fontSize: 14,
    setFontSize: noop,
    chatFont: "inter",
    setChatFont: noop,
    mentionSoundEnabled: false,
    setMentionSoundEnabled: noop,
    mentionVolume: 0.2,
    setMentionVolume: noop,
    mentionSoundType: "ding",
    setMentionSoundType: noop,
    showDeletedMessages: true,
    setShowDeletedMessages: noop,
    markFirstMessages: false,
    setMarkFirstMessages: noop,
    markFirstMessageChannels: [],
    setMarkFirstMessageChannels: noop,
    maxDisplayedMessages: 300,
    setMaxDisplayedMessages: noop,
    compactActions: false,
    setCompactActions: noop,
    keepModActionsVisible: false,
    setKeepModActionsVisible: noop,
    modActionsFirst: false,
    setModActionsFirst: noop,
    doubleClickConfirmModActions: false,
    setDoubleClickConfirmModActions: noop,
    splitChatEnabled: false,
    setSplitChatEnabled: noop,
    chatTheme: "default",
    setChatTheme: noop,
    hideViewerCount: false,
    setHideViewerCount: noop,
    hideChatTimestamps: false,
    setHideChatTimestamps: noop,
    eventSounds: {},
    eventSoundVolume: 1,
    setEventSoundVolume: noop,
    ignoredUsers: [],
    setIgnoredUsers: noop,
    handleEventSoundChange: noop,
    modModeTargets: {},
    setModModeTargetForChannel: noop,
    streamerToolsEnabled: false,
    setStreamerToolsEnabled: noop,
    defaultPlayerType: "embed",
    setDefaultPlayerType: noop,
    defaultResolution: "1080p",
    setDefaultResolution: noop,
    renderThirdPartyEmotesOnYoutube: false,
    setRenderThirdPartyEmotesOnYoutube: noop,
    showEmoteAutocompleteOnYoutube: false,
    setShowEmoteAutocompleteOnYoutube: noop,
    autoFoldSidebar: false,
    setAutoFoldSidebar: noop,
    emoteAutocompleteMode: "default",
    setEmoteAutocompleteMode: noop,
    autoBackupDrive: false,
    setAutoBackupDrive: noop,
    ...overrides,
  };
}

function renderModal(
  settings: UseChatSettingsResult = makeSettings(),
  allTwitchChannels = FOLLOWING,
  search = "Mark first messages",
) {
  const utils = render(
    <SettingsProvider value={settings}>
      <EmbedConfigModal
        onClose={vi.fn()}
        hasYoutubeSession={false}
        hasDriveScope={false}
        onReauthYoutube={vi.fn()}
        onYoutubeDriveLogin={vi.fn()}
        allTwitchChannels={allTwitchChannels}
      />
    </SettingsProvider>,
  );
  fireEvent.change(screen.getByLabelText("Search settings"), {
    target: { value: search },
  });
  return utils;
}

describe("Mark first messages per stream setting", () => {
  it("shows the channel picker when the setting is enabled", () => {
    renderModal(makeSettings({ markFirstMessages: true }));
    expect(
      screen.getByRole("checkbox", { name: "Mark first messages per stream" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "FooChannel" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "BarChannel" }),
    ).toBeInTheDocument();
  });

  it("hides the channel picker when the setting is disabled", () => {
    renderModal(makeSettings({ markFirstMessages: false }));
    expect(
      screen.getByRole("checkbox", { name: "Mark first messages per stream" }),
    ).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "FooChannel" })).toBeNull();
  });

  it("adds a channel to the scope when checked", () => {
    const setMarkFirstMessageChannels = vi.fn();
    renderModal(
      makeSettings({
        markFirstMessages: true,
        setMarkFirstMessageChannels,
      }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "FooChannel" }));
    expect(setMarkFirstMessageChannels).toHaveBeenCalledWith(["foochannel"]);
  });

  it("removes a selected channel when unchecked", () => {
    const setMarkFirstMessageChannels = vi.fn();
    renderModal(
      makeSettings({
        markFirstMessages: true,
        markFirstMessageChannels: ["foochannel", "barchannel"],
        setMarkFirstMessageChannels,
      }),
    );
    const foo = screen.getByRole("checkbox", { name: "FooChannel" });
    expect(foo).toBeChecked();
    fireEvent.click(foo);
    expect(setMarkFirstMessageChannels).toHaveBeenCalledWith(["barchannel"]);
  });

  it("filters channels with the search input", () => {
    renderModal(makeSettings({ markFirstMessages: true }));
    fireEvent.change(screen.getByLabelText("Search followed channels"), {
      target: { value: "bar" },
    });
    expect(screen.queryByRole("checkbox", { name: "FooChannel" })).toBeNull();
    expect(
      screen.getByRole("checkbox", { name: "BarChannel" }),
    ).toBeInTheDocument();
  });

  it("still lists stale selected channels when the following list is empty", () => {
    const setMarkFirstMessageChannels = vi.fn();
    renderModal(
      makeSettings({
        markFirstMessages: true,
        markFirstMessageChannels: ["oldchannel"],
        setMarkFirstMessageChannels,
      }),
      [],
    );
    expect(screen.getByText(/No followed channels found/)).toBeInTheDocument();
    const stale = screen.getByRole("checkbox", { name: /oldchannel/ });
    expect(stale).toBeChecked();
    fireEvent.click(stale);
    expect(setMarkFirstMessageChannels).toHaveBeenCalledWith([]);
  });

  it("searches saved channels when the following list is empty", () => {
    renderModal(
      makeSettings({
        markFirstMessages: true,
        markFirstMessageChannels: ["oldchannel"],
      }),
      [],
    );
    const search = screen.getByLabelText("Search followed channels");
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.queryByRole("checkbox", { name: /oldchannel/ })).toBeNull();
    expect(
      screen.getByText("No channels match your search."),
    ).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: /oldchannel/ })).toBeChecked();
  });
});

describe("Per-channel unify chat layout", () => {
  it("lists followed channels with a default option derived from the global setting", () => {
    renderModal(
      makeSettings({ unifyChatEnabled: false }),
      FOLLOWING,
      "Unify chats",
    );
    const foo = screen.getByLabelText("Chat layout for FooChannel");
    expect(foo).toHaveValue("");
    expect(
      within(foo).getByRole("option", { name: "Default (Split)" }),
    ).toBeInTheDocument();
  });

  it("labels the default option with the global official embed mode", () => {
    renderModal(
      makeSettings({ unifyChatEnabled: false, useYoutubeEmbed: true }),
      FOLLOWING,
      "Unify chats",
    );
    const foo = screen.getByLabelText("Chat layout for FooChannel");
    expect(
      within(foo).getByRole("option", { name: "Default (Official embed)" }),
    ).toBeInTheDocument();
  });

  it("shows a saved override and passes the chosen layout to the setter", () => {
    const setChatLayoutChannelOverride = vi.fn();
    renderModal(
      makeSettings({
        chatLayoutChannelOverrides: { foochannel: "split" },
        setChatLayoutChannelOverride,
      }),
      FOLLOWING,
      "Unify chats",
    );

    const foo = screen.getByLabelText("Chat layout for FooChannel");
    expect(foo).toHaveValue("split");

    fireEvent.change(foo, { target: { value: "embed" } });
    expect(setChatLayoutChannelOverride).toHaveBeenCalledWith(
      "foochannel",
      "embed",
    );

    fireEvent.change(foo, { target: { value: "unified" } });
    expect(setChatLayoutChannelOverride).toHaveBeenCalledWith(
      "foochannel",
      "unified",
    );

    fireEvent.change(foo, { target: { value: "" } });
    expect(setChatLayoutChannelOverride).toHaveBeenCalledWith(
      "foochannel",
      null,
    );
  });

  it("searches channels by login and ignores a leading @", () => {
    renderModal(makeSettings(), FOLLOWING, "Unify chats");
    fireEvent.change(
      screen.getByLabelText("Search followed channels for chat layout"),
      { target: { value: "@bar" } },
    );
    expect(
      screen.getByLabelText("Chat layout for BarChannel"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Chat layout for FooChannel")).toBeNull();
  });

  it("shows the login beside a different display name", () => {
    renderModal(
      makeSettings(),
      [{ name: "foo_login", displayName: "Foo Display" }],
      "Unify chats",
    );
    expect(screen.getByText("Foo Display")).toBeInTheDocument();
    expect(screen.getByText("@foo_login")).toBeInTheDocument();
  });

  it("keeps saved overrides for channels that are no longer followed", () => {
    renderModal(
      makeSettings({ chatLayoutChannelOverrides: { oldchannel: "unified" } }),
      [],
      "Unify chats",
    );
    expect(screen.getByText(/No followed channels found/)).toBeInTheDocument();
    expect(screen.getByLabelText("Chat layout for oldchannel")).toHaveValue(
      "unified",
    );
  });

  it("searches saved overrides when the following list is empty", () => {
    renderModal(
      makeSettings({ chatLayoutChannelOverrides: { oldchannel: "unified" } }),
      [],
      "Unify chats",
    );
    const search = screen.getByLabelText(
      "Search followed channels for chat layout",
    );
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.queryByLabelText("Chat layout for oldchannel")).toBeNull();
    expect(
      screen.getByText("No channels match your search."),
    ).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByLabelText("Chat layout for oldchannel")).toHaveValue(
      "unified",
    );
  });
});

describe("isFirstMessageChannelInScope", () => {
  it("applies on every channel when no channels are selected", () => {
    expect(isFirstMessageChannelInScope("anything", [])).toBe(true);
    expect(isFirstMessageChannelInScope(undefined, [])).toBe(true);
  });

  it("matches the selected channel case-insensitively", () => {
    expect(isFirstMessageChannelInScope("FooChannel", ["foochannel"])).toBe(
      true,
    );
    expect(isFirstMessageChannelInScope("foochannel", ["FooChannel"])).toBe(
      true,
    );
    expect(isFirstMessageChannelInScope(" foochannel ", ["foochannel"])).toBe(
      true,
    );
  });

  it("disables marks outside the selected channels", () => {
    expect(isFirstMessageChannelInScope("barchannel", ["foochannel"])).toBe(
      false,
    );
    expect(isFirstMessageChannelInScope(undefined, ["foochannel"])).toBe(false);
    expect(isFirstMessageChannelInScope("", ["foochannel"])).toBe(false);
  });
});
