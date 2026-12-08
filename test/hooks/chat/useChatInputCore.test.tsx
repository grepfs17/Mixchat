import { act, renderHook, waitFor } from "@testing-library/react";
import { createRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { useChatInputCore } from "../../../src/hooks/chat/useChatInputCore";

vi.mock("../../../src/hooks/chat/useEmotes", () => ({
  useEmotes: () => ({
    twitchGlobal: [],
    twitchChannels: [],
    "7tv": [],
    bttv: [],
    ffz: [],
  }),
}));

function renderCore(
  onSend: (text: string) => Promise<void | boolean>,
  overrides: Partial<Parameters<typeof useChatInputCore>[0]> = {},
) {
  const inputRef = createRef<HTMLInputElement>();
  return renderHook(() =>
    useChatInputCore({
      inputRef,
      onSend,
      ...overrides,
    }),
  );
}

function pressEnter() {
  return {
    key: "Enter",
    shiftKey: false,
    preventDefault: vi.fn(),
  } as unknown as ReactKeyboardEvent;
}

describe("useChatInputCore send contract", () => {
  it("keeps the message and skips the cooldown when onSend resolves false", async () => {
    const onSend = vi.fn().mockResolvedValue(false);
    const { result } = renderCore(onSend, { slowModeWaitTime: 30 });

    act(() => result.current.setMessage("blocked message"));
    await act(async () => {
      result.current.handleKeyDown(pressEnter());
    });

    await waitFor(() => expect(onSend).toHaveBeenCalledWith("blocked message"));
    expect(result.current.message).toBe("blocked message");
    expect(result.current.slowModeCooldown).toBe(0);
  });

  it("clears the message and starts the cooldown when onSend resolves undefined", async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    const { result } = renderCore(onSend, { slowModeWaitTime: 30 });

    act(() => result.current.setMessage("sent message"));
    await act(async () => {
      result.current.handleKeyDown(pressEnter());
    });

    await waitFor(() => expect(result.current.message).toBe(""));
    expect(result.current.slowModeCooldown).toBe(30);
  });
});
