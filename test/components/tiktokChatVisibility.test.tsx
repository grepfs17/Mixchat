import { describe, expect, it } from "vitest";
import { shouldMountTikTokChat } from "../../src/components/chat/ChatAppContent";

describe("shouldMountTikTokChat", () => {
  it("keeps the unified collector mounted even when the split pane was removed", () => {
    expect(shouldMountTikTokChat(false, "alice", true, false)).toBe(true);
  });

  it("mounts the split pane only while the section is visible", () => {
    expect(shouldMountTikTokChat(false, "alice", false, true)).toBe(true);
    expect(shouldMountTikTokChat(false, "alice", false, false)).toBe(false);
  });

  it("unmounts whenever there is no linked account or VOD playback is active", () => {
    expect(shouldMountTikTokChat(false, null, true, true)).toBe(false);
    expect(shouldMountTikTokChat(true, "alice", true, true)).toBe(false);
  });
});
