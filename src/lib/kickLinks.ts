/**
 * Kick channel linking helpers.
 * Stores a Twitch channel ID -> Kick channel slug mapping in localStorage.
 */

const STORAGE_KEY = "mixchat_kick_links:v1";

export interface KickLink {
  twitchChannelId: string;
  twitchDisplayName: string;
  kickSlug: string;
  active?: boolean;
}

const RESERVED_SLUGS = new Set([
  "login",
  "signup",
  "register",
  "logout",
  "categories",
  "following",
  "dashboard",
  "video",
  "videos",
  "clips",
  "settings",
  "search",
  "browse",
  "about",
  "terms",
  "privacy",
]);

/**
 * Accepts a bare slug (with or without `@`), a profile URL, or a channel URL
 * and returns the normalized Kick channel slug.
 */
export function normalizeKickSlug(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  const isUrlForm = /^(?:https?:\/\/)?(?:www\.|m\.)?kick\.com\//i.test(
    candidate,
  );
  if (isUrlForm) {
    const urlMatch = candidate.match(
      /^(?:https?:\/\/)?(?:www\.|m\.)?kick\.com\/([^/?#\s]+)/i,
    );
    if (!urlMatch) return null;
    candidate = urlMatch[1];
  } else if (/^kick\.com\//i.test(candidate)) {
    const urlMatch = candidate.match(/^kick\.com\/([^/?#\s]+)/i);
    if (!urlMatch) return null;
    candidate = urlMatch[1];
  }

  candidate = candidate.replace(/^@+/, "").trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(candidate)) return null;
  if (RESERVED_SLUGS.has(candidate.toLowerCase())) return null;
  return candidate;
}

export function kickProfileUrl(slug: string): string {
  const clean = slug.replace(/^@+/, "");
  return `https://kick.com/${encodeURIComponent(clean)}`;
}

export function getKickLinks(): KickLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown[] = JSON.parse(raw);
    return parsed.map((l) =>
      l && typeof l === "object" && "active" in l
        ? (l as KickLink)
        : { ...(l as Omit<KickLink, "active">), active: true },
    );
  } catch {
    return [];
  }
}

export function addKickLink(link: KickLink): void {
  const links = getKickLinks();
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

export function removeKickLink(twitchChannelId: string): void {
  const links = getKickLinks().filter(
    (l) => l.twitchChannelId !== twitchChannelId,
  );
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

export function toggleKickLinkActive(twitchChannelId: string): void {
  const links = getKickLinks();
  const found = links.find((l) => l.twitchChannelId === twitchChannelId);
  if (found) {
    found.active = found.active === false ? true : false;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
  }
}

export function updateKickLink(
  twitchChannelId: string,
  kickSlug: string,
): void {
  const links = getKickLinks();
  const found = links.find((l) => l.twitchChannelId === twitchChannelId);
  if (found) {
    found.kickSlug = kickSlug;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
  }
}

export function getKickLinkForChannel(twitchChannelId: string): string | null {
  const links = getKickLinks();
  const found = links.find(
    (l) => l.twitchChannelId === twitchChannelId && l.active !== false,
  );
  return found?.kickSlug ?? null;
}
