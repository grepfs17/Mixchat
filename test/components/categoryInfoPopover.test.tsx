import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import CategoryInfoPopover from "../../src/components/chat/display/CategoryInfoPopover";

describe("CategoryInfoPopover", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fetches and shows game info on hover, then hides on leave", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: "Hades",
        coverUrl: "https://example.com/hades.jpg",
        releaseDate: "2020-07-10",
        genres: ["Action", "Indie"],
        summary: "A rogue-like dungeon crawler.",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <CategoryInfoPopover name="Hades">
        <button type="button">Hades</button>
      </CategoryInfoPopover>,
    );

    const trigger = container.querySelector(
      ".category-info-trigger",
    ) as HTMLElement;
    fireEvent.mouseEnter(trigger);

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/category-info?name=${encodeURIComponent("Hades")}`,
    );
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Hades");
    expect(tooltip).toHaveTextContent("2020");
    expect(tooltip).toHaveTextContent("Action, Indie");
    expect(tooltip).toHaveTextContent("A rogue-like dungeon crawler.");
    expect(screen.getByAltText("Hades cover")).toHaveAttribute(
      "src",
      "https://example.com/hades.jpg",
    );

    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("does not fetch when the category name is empty", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <CategoryInfoPopover name="">
        <span>No category</span>
      </CategoryInfoPopover>,
    );

    fireEvent.mouseEnter(
      container.querySelector(".category-info-trigger") as HTMLElement,
    );
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
