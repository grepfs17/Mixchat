import { describe, expect, it } from "vitest";
import {
  isUnifyChatChannelOverrides,
  resolveUnifyChatEnabled,
} from "../../src/lib/chatLayout";

describe("resolveUnifyChatEnabled", () => {
  it("follows the global setting when the channel has no override", () => {
    expect(resolveUnifyChatEnabled(true, {}, "foochannel")).toBe(true);
    expect(resolveUnifyChatEnabled(false, {}, "foochannel")).toBe(false);
  });

  it("applies an explicit override", () => {
    const overrides = { foochannel: false, barchannel: true };
    expect(resolveUnifyChatEnabled(true, overrides, "foochannel")).toBe(false);
    expect(resolveUnifyChatEnabled(false, overrides, "barchannel")).toBe(true);
  });

  it("matches channel names case-insensitively and trims whitespace", () => {
    const overrides = { foochannel: false };
    expect(resolveUnifyChatEnabled(true, overrides, "FooChannel")).toBe(false);
    expect(resolveUnifyChatEnabled(true, overrides, " foochannel ")).toBe(
      false,
    );
  });

  it("falls back to the global setting without a channel name", () => {
    const overrides = { foochannel: false };
    expect(resolveUnifyChatEnabled(true, overrides, undefined)).toBe(true);
    expect(resolveUnifyChatEnabled(true, overrides, "")).toBe(true);
  });
});

describe("isUnifyChatChannelOverrides", () => {
  it("accepts boolean records", () => {
    expect(isUnifyChatChannelOverrides({ foochannel: true })).toBe(true);
    expect(isUnifyChatChannelOverrides({})).toBe(true);
  });

  it("rejects arrays and non-boolean values", () => {
    expect(isUnifyChatChannelOverrides([])).toBe(false);
    expect(isUnifyChatChannelOverrides({ foochannel: "true" })).toBe(false);
    expect(isUnifyChatChannelOverrides(null)).toBe(false);
    expect(isUnifyChatChannelOverrides("foochannel")).toBe(false);
  });
});
