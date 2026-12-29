import { describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";
import { inAppAnchorClick } from "../../src/lib/click";

function anchorClick(
  overrides: Partial<MouseEvent<HTMLAnchorElement>> = {},
): MouseEvent<HTMLAnchorElement> {
  return {
    button: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as MouseEvent<HTMLAnchorElement>;
}

describe("inAppAnchorClick", () => {
  it("runs the in-app action on a plain left click", () => {
    const action = vi.fn();
    const event = anchorClick();

    inAppAnchorClick(action)(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("leaves modified clicks to the browser", () => {
    for (const modifier of [
      "ctrlKey",
      "metaKey",
      "shiftKey",
      "altKey",
    ] as const) {
      const action = vi.fn();
      const event = anchorClick({ [modifier]: true });

      inAppAnchorClick(action)(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(action).not.toHaveBeenCalled();
    }
  });

  it("leaves middle clicks to the browser", () => {
    const action = vi.fn();
    const event = anchorClick({ button: 1 });

    inAppAnchorClick(action)(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });
});
