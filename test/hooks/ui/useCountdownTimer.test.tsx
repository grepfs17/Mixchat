import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCountdownTimer } from "../../../src/hooks/ui/useCountdownTimer";

describe("useCountdownTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resyncs when endsAt is extended", () => {
    const { result, rerender } = renderHook(
      ({ endsAt }) => useCountdownTimer(endsAt),
      {
        initialProps: { endsAt: new Date("2026-01-01T00:00:10Z") },
      },
    );

    expect(result.current.timeLeft).toBe(10);
    expect(result.current.timeDisplay).toBe("10s");

    rerender({ endsAt: new Date("2026-01-01T00:00:30Z") });

    expect(result.current.timeLeft).toBe(30);
    expect(result.current.timeDisplay).toBe("30s");
    expect(result.current.isExpired).toBe(false);
  });
});
