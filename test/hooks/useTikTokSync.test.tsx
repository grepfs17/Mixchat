import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTikTokSync } from "../../src/hooks/chat/chatAppStateHelpers/useTikTokSync";

type Props = Parameters<typeof useTikTokSync>[0];

function baseProps(overrides: Partial<Props> = {}): Props {
  return {
    linkedTikTokUsername: "alice",
    selectedTwitchChannelName: "channel-a",
    ...overrides,
  };
}

describe("useTikTokSync", () => {
  it("re-enables the TikTok section when the linked account changes", () => {
    const { result, rerender } = renderHook(
      (props: Props) => useTikTokSync(props),
      { initialProps: baseProps() },
    );
    act(() => result.current.setShowTikTokSection(false));
    expect(result.current.showTikTokSection).toBe(false);

    rerender(baseProps({ linkedTikTokUsername: "bob" }));
    expect(result.current.showTikTokSection).toBe(true);
  });

  it("re-enables the TikTok section when the Twitch channel changes", () => {
    const { result, rerender } = renderHook(
      (props: Props) => useTikTokSync(props),
      { initialProps: baseProps() },
    );
    act(() => result.current.setShowTikTokSection(false));
    expect(result.current.showTikTokSection).toBe(false);

    rerender(baseProps({ selectedTwitchChannelName: "channel-b" }));
    expect(result.current.showTikTokSection).toBe(true);
  });
});
