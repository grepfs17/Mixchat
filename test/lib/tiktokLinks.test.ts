import { describe, it, expect, beforeEach } from "vitest";
import {
  normalizeTikTokUsername,
  tiktokProfileUrl,
  getTikTokLinks,
  addTikTokLink,
  removeTikTokLink,
  toggleTikTokLinkActive,
  updateTikTokLink,
  getTikTokLinkForChannel,
} from "../../src/lib/tiktokLinks";

describe("normalizeTikTokUsername", () => {
  it("accepts bare handles, @handles, and live URLs", () => {
    expect(normalizeTikTokUsername("someuser")).toBe("someuser");
    expect(normalizeTikTokUsername("@some.user")).toBe("some.user");
    expect(
      normalizeTikTokUsername("https://www.tiktok.com/@someuser/live"),
    ).toBe("someuser");
    expect(
      normalizeTikTokUsername("https://www.tiktok.com/@someuser?lang=en"),
    ).toBe("someuser");
    expect(normalizeTikTokUsername("tiktok.com/@some_user")).toBe("some_user");
  });

  it("rejects invalid values", () => {
    expect(normalizeTikTokUsername("")).toBeNull();
    expect(normalizeTikTokUsername("not a username")).toBeNull();
    expect(normalizeTikTokUsername("@with/slash")).toBeNull();
    expect(normalizeTikTokUsername("..")).toBeNull();
    expect(
      normalizeTikTokUsername("https://www.tiktok.com/video/123"),
    ).toBeNull();
    expect(normalizeTikTokUsername("tiktok.com/explore/foo")).toBeNull();
  });

  it("builds profile URLs", () => {
    expect(tiktokProfileUrl("@someuser")).toBe(
      "https://www.tiktok.com/@someuser",
    );
  });
});

describe("tiktokLinks storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("adds, updates, toggles, and removes links", () => {
    addTikTokLink({
      twitchChannelId: "a",
      twitchDisplayName: "Channel A",
      tiktokUsername: "user_a",
    });

    expect(getTikTokLinkForChannel("a")).toBe("user_a");
    expect(getTikTokLinkForChannel("missing")).toBeNull();

    updateTikTokLink("a", "user_a2");
    expect(getTikTokLinkForChannel("a")).toBe("user_a2");

    toggleTikTokLinkActive("a");
    expect(getTikTokLinkForChannel("a")).toBeNull();
    expect(getTikTokLinks()[0].active).toBe(false);

    toggleTikTokLinkActive("a");
    expect(getTikTokLinkForChannel("a")).toBe("user_a2");

    removeTikTokLink("a");
    expect(getTikTokLinks()).toHaveLength(0);
  });

  it("defaults old links without active field to active", () => {
    localStorage.setItem(
      "mixchat_tiktok_links:v1",
      JSON.stringify([
        {
          twitchChannelId: "a",
          twitchDisplayName: "Channel A",
          tiktokUsername: "user_a",
        },
      ]),
    );
    expect(getTikTokLinks()[0].active).toBe(true);
  });
});
