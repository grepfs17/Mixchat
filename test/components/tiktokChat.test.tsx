import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, screen } from "@testing-library/react";
import TikTokChat from "../../src/components/chat/shared/TikTokChat";
import { saveMessage } from "../../src/lib/chatHistoryStorage";

vi.mock("../../src/lib/chatHistoryStorage", () => ({
  saveMessage: vi.fn().mockResolvedValue(undefined),
}));

const mockedSaveMessage = saveMessage as unknown as ReturnType<typeof vi.fn>;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  listeners: Record<string, ((e: { data: string }) => void)[]> = {};
  url: string;
  closed = false;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, cb: (e: { data: string }) => void) {
    (this.listeners[name] ||= []).push(cb);
  }

  close() {
    this.closed = true;
  }

  emit(name: string, data: unknown) {
    const payload = typeof data === "string" ? data : JSON.stringify(data);
    for (const cb of this.listeners[name] || []) cb({ data: payload });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
  mockedSaveMessage.mockClear();
  vi.stubGlobal(
    "EventSource",
    FakeEventSource as unknown as typeof EventSource,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderChat(
  extra: Partial<React.ComponentProps<typeof TikTokChat>> = {},
) {
  const onConnectionChange = vi.fn();
  const result = render(
    <TikTokChat
      username="someuser"
      channel="chan"
      enableLazyHistory={false}
      onConnectionChange={onConnectionChange}
      {...extra}
    />,
  );
  const es = FakeEventSource.instances[0];
  expect(es).toBeDefined();
  return { result, es, onConnectionChange };
}

describe("TikTokChat SSE handling", () => {
  it("opens a single EventSource without a probe fetch", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderChat();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("handles malformed connected payload through the error path", () => {
    const { es, onConnectionChange } = renderChat();
    act(() => {
      es.emit("connected", "not-json");
    });
    const calls = onConnectionChange.mock.calls;
    const last = calls[calls.length - 1]?.[0];
    expect(last).toEqual(
      expect.objectContaining({
        connected: false,
        loading: false,
        error: "Invalid response from TikTok chat",
      }),
    );
    expect(es.closed).toBe(true);
  });

  it("persists gift update events with gift metadata", () => {
    const { es } = renderChat();
    act(() => {
      es.emit("connected", { messages: [], count: 0, canSend: false });
    });
    act(() => {
      es.emit("update", {
        message: {
          id: "gift:g1",
          author: "Gifter",
          parts: [{ type: "text", text: "Rose × 5" }],
          timestamp: new Date().toISOString(),
          messageType: "gift",
          giftName: "Rose",
          giftCount: 5,
          diamondCount: 1,
          diamondTotal: 5,
        },
      });
    });
    expect(mockedSaveMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "gift:g1",
        platform: "tiktok",
        content: "Rose × 5",
        giftName: "Rose",
        giftCount: 5,
        diamondCount: 1,
        diamondTotal: 5,
      }),
      "chan",
    );
  });

  it("skips messages with invalid timestamps without closing the connection", () => {
    const { es, onConnectionChange } = renderChat();
    act(() => {
      es.emit("connected", { messages: [], count: 0, canSend: false });
    });
    act(() => {
      es.emit("message", {
        id: "m1",
        author: "User",
        parts: [{ type: "text", text: "hello" }],
        timestamp: "not-a-date",
      });
    });
    const calls = onConnectionChange.mock.calls;
    const last = calls[calls.length - 1]?.[0];
    expect(last).toEqual(
      expect.objectContaining({
        connected: true,
        error: null,
      }),
    );
    expect(es.closed).toBe(false);
    expect(mockedSaveMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "m1" }),
      expect.anything(),
    );
  });

  it("skips re-persisting stored messages already seen on reconnect", () => {
    const { es } = renderChat();
    const stored = {
      id: "stored-1",
      author: "User",
      parts: [{ type: "text", text: "hello" }],
      timestamp: new Date().toISOString(),
    };
    act(() => {
      es.emit("connected", { messages: [stored], count: 1, canSend: false });
    });
    expect(mockedSaveMessage).toHaveBeenCalledTimes(1);

    act(() => {
      es.emit("connected", { messages: [stored], count: 1, canSend: false });
    });
    expect(mockedSaveMessage).toHaveBeenCalledTimes(1);
  });

  it("skips malformed stored entries in the connected payload", () => {
    const { es, onConnectionChange } = renderChat();
    act(() => {
      es.emit("connected", {
        messages: [
          {
            id: "bad",
            author: "Bad",
            parts: [{ type: "text", text: "bad" }],
            timestamp: "not-a-date",
          },
          {
            id: "good",
            author: "Good",
            parts: [{ type: "text", text: "still works" }],
            timestamp: new Date().toISOString(),
          },
        ],
        count: 2,
        canSend: false,
      });
    });
    const calls = onConnectionChange.mock.calls;
    const last = calls[calls.length - 1]?.[0];
    expect(last).toEqual(
      expect.objectContaining({
        connected: true,
        error: null,
      }),
    );
    expect(es.closed).toBe(false);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(mockedSaveMessage).toHaveBeenCalledWith(
      expect.objectContaining({ id: "good" }),
      "chan",
    );
    expect(mockedSaveMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "bad" }),
      expect.anything(),
    );
  });

  it("skips malformed update events without closing the connection", () => {
    const { es } = renderChat();
    act(() => {
      es.emit("connected", { messages: [], count: 0, canSend: false });
    });
    act(() => {
      es.emit("update", {
        message: {
          id: "gift:bad",
          author: "Gifter",
          parts: [{ type: "text", text: "Rose × 1" }],
          timestamp: "not-a-date",
        },
      });
    });
    expect(es.closed).toBe(false);
    expect(mockedSaveMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "gift:bad" }),
      expect.anything(),
    );
  });

  it("does not auto-retry non-retryable stream errors", async () => {
    const { es } = renderChat();
    act(() => {
      es.emit("stream-error", {
        error: "TikTok user is not live",
        status: 404,
        retryable: false,
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(screen.getByText(/TikTok user is not live/)).toBeDefined();
  });

  it("retries retryable stream errors", async () => {
    const { es } = renderChat();
    act(() => {
      es.emit("connected", { messages: [], count: 0, canSend: false });
    });
    act(() => {
      es.emit("stream-error", {
        error: "TikTok chat connection lost",
        status: 0,
        retryable: true,
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(FakeEventSource.instances).toHaveLength(2);
  });
});
