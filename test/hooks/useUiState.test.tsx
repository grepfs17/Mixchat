import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useUiState } from "../../src/hooks/app/useUiState";

const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");

function setWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  window.dispatchEvent(new Event("resize"));
}

describe("useUiState sidebar visibility", () => {
  beforeEach(() => {
    setWidth(1600);
  });

  afterEach(() => {
    if (originalWidth) {
      Object.defineProperty(window, "innerWidth", originalWidth);
    }
  });

  it("opens the sidebar initially on wide screens", () => {
    const { result } = renderHook(() => useUiState());
    expect(result.current.leftColumnVisible).toBe(true);
  });

  it("keeps a collapsed sidebar collapsed after minimize and restore", () => {
    const { result } = renderHook(() => useUiState());
    act(() => result.current.setLeftColumnVisible(false));

    act(() => setWidth(0));
    act(() => setWidth(1600));

    expect(result.current.leftColumnVisible).toBe(false);
  });

  it("forces the sidebar open when resizing from narrow to wide", () => {
    setWidth(1000);
    const { result } = renderHook(() => useUiState());
    expect(result.current.leftColumnVisible).toBe(false);

    act(() => setWidth(1600));

    expect(result.current.leftColumnVisible).toBe(true);
  });
});
