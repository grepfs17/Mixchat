/**
 * Asks the mounted `ChatView` to open a VOD in the archive player without
 * reloading the app. The dispatch is cancelable, so "handled" is a false
 * return and callers fall back to their normal link navigation when no
 * viewer is on that channel (landing page, home view, another channel).
 */
const OPEN_VOD_EVENT = "mixchat:open-vod";

export interface OpenVodEventDetail {
  channel: string;
  vodId: string | null;
  offsetMs: number | null;
}

export function dispatchOpenVodEvent(detail: OpenVodEventDetail): boolean {
  if (typeof window === "undefined") return false;
  return !window.dispatchEvent(
    new CustomEvent(OPEN_VOD_EVENT, { detail, cancelable: true }),
  );
}

export function listenToOpenVodEvents(
  handler: (event: CustomEvent<OpenVodEventDetail>) => void,
): () => void {
  const listener = (event: Event) =>
    handler(event as CustomEvent<OpenVodEventDetail>);
  window.addEventListener(OPEN_VOD_EVENT, listener);
  return () => window.removeEventListener(OPEN_VOD_EVENT, listener);
}
