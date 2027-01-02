const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

const modalLayers: symbol[] = [];

export function registerModalLayer(): symbol {
  const id = Symbol("modal-layer");
  modalLayers.push(id);
  return id;
}

export function unregisterModalLayer(id: symbol): void {
  const index = modalLayers.indexOf(id);
  if (index >= 0) modalLayers.splice(index, 1);
}

export function isTopModalLayer(id: symbol): boolean {
  return modalLayers[modalLayers.length - 1] === id;
}

export function trapTabKey(container: HTMLElement, event: KeyboardEvent): void {
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((element) => {
    if (element.hasAttribute("hidden")) return false;
    if (element.getAttribute("aria-hidden") === "true") return false;
    return !element.closest("[hidden]");
  });
  if (focusable.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  const inside =
    active instanceof HTMLElement &&
    (active === container || container.contains(active));

  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (!inside || active === last) {
    event.preventDefault();
    first.focus();
  }
}
