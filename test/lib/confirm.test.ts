import { describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/dom";
import { confirmAction } from "../../src/lib/confirm";

describe("confirmAction", () => {
  it("resolves true when the confirm button is clicked", async () => {
    const result = confirmAction("Delete this wheel?", {
      confirmLabel: "Delete",
      destructive: true,
    });

    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Delete this wheel?");

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await expect(result).resolves.toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("resolves false when cancelled", async () => {
    const result = confirmAction("Continue?");

    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await expect(result).resolves.toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("resolves false on Escape and backdrop clicks", async () => {
    const escaped = confirmAction("Escape?");
    fireEvent.keyDown(document, { key: "Escape" });
    await expect(escaped).resolves.toBe(false);

    const backdrop = confirmAction("Backdrop?");
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(dialog.parentElement as HTMLElement);
    await expect(backdrop).resolves.toBe(false);
  });

  it("dismisses an earlier prompt when another one opens", async () => {
    const first = confirmAction("First?");
    const second = confirmAction("Second?");

    await expect(first).resolves.toBe(false);
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(second).resolves.toBe(false);
  });
});
