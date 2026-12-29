/**
 * TikTok account linking helpers.
 * Stores a Twitch channel ID -> TikTok username mapping in localStorage.
 */

const STORAGE_KEY = "mixchat_tiktok_links:v1";

export interface TikTokLink {
  twitchChannelId: string;
  twitchDisplayName: string;
  tiktokUsername: string;
  active?: boolean;
}

/**
 * Accepts a bare handle (with or without `@`), a profile URL, or a live URL
 * and returns the normalized TikTok username (without `@`).
 */
export function normalizeTikTokUsername(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  const isUrlForm = /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\//i.test(
    candidate,
  );
  if (isUrlForm) {
    const urlMatch = candidate.match(
      /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([^/?#\s]+)/i,
    );
    if (!urlMatch) return null;
    candidate = urlMatch[1];
  }

  candidate = candidate.replace(/^@+/, "").trim();
  if (!/^[A-Za-z0-9._]{1,24}$/.test(candidate)) return null;
  if (candidate === "." || candidate === "..") return null;
  return candidate;
}

export function tiktokProfileUrl(username: string): string {
  const clean = username.replace(/^@+/, "");
  return `https://www.tiktok.com/@${encodeURIComponent(clean)}`;
}

export function getTikTokLinks(): TikTokLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown[] = JSON.parse(raw);
    // Backward compat: default `active` to true for old entries
    return parsed.map((l) =>
      l && typeof l === "object" && "active" in l
        ? (l as TikTokLink)
        : { ...(l as Omit<TikTokLink, "active">), active: true },
    );
  } catch {
    return [];
  }
}

export function addTikTokLink(link: TikTokLink): void {
  const links = getTikTokLinks();
  const idx = links.findIndex(
    (l) => l.twitchChannelId === link.twitchChannelId,
  );
  if (idx >= 0) {
    links[idx] = link;
  } else {
    links.push(link);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

export function removeTikTokLink(twitchChannelId: string): void {
  const links = getTikTokLinks().filter(
    (l) => l.twitchChannelId !== twitchChannelId,
  );
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

export function toggleTikTokLinkActive(twitchChannelId: string): void {
  const links = getTikTokLinks();
  const found = links.find((l) => l.twitchChannelId === twitchChannelId);
  if (found) {
    found.active = found.active === false ? true : false;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
  }
}

export function updateTikTokLink(
  twitchChannelId: string,
  tiktokUsername: string,
): void {
  const links = getTikTokLinks();
  const found = links.find((l) => l.twitchChannelId === twitchChannelId);
  if (found) {
    found.tiktokUsername = tiktokUsername;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
  }
}

export function getTikTokLinkForChannel(
  twitchChannelId: string,
): string | null {
  const links = getTikTokLinks();
  const found = links.find(
    (l) => l.twitchChannelId === twitchChannelId && l.active !== false,
  );
  return found?.tiktokUsername ?? null;
}
