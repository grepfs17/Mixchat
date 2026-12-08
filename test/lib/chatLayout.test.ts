import { describe, expect, it } from "vitest";
import {
  isUnifyChatChannelOverrides,
  normalizeUnifyChatChannelOverrides,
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

  it("lets the official YouTube embed beat a per-channel Unified choice", () => {
    const overrides = { foochannel: true, barchannel: false };
    expect(resolveUnifyChatEnabled(false, overrides, "foochannel", true)).toBe(
      false,
    );
    expect(resolveUnifyChatEnabled(true, overrides, "barchannel", true)).toBe(
      false,
    );
    // Without an override the global setting still decides.
    expect(resolveUnifyChatEnabled(true, {}, "foochannel", true)).toBe(true);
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

describe("normalizeUnifyChatChannelOverrides", () => {
  it("lowercases and trims keys so saved overrides resolve", () => {
    const normalized = normalizeUnifyChatChannelOverrides({
      FooChannel: true,
      "  BarChannel ": false,
    });
    expect(normalized).toEqual({ foochannel: true, barchannel: false });
    expect(
      resolveUnifyChatEnabled(false, normalized ?? {}, "FooChannel"),
    ).toBe(true);
  });

  it("drops empty keys and keeps the last duplicate value", () => {
    expect(
      normalizeUnifyChatChannelOverrides({
        " ": true,
        Foo: false,
        foo: true,
      }),
    ).toEqual({ foo: true });
  });

  it("rejects invalid maps without normalizing values", () => {
    expect(normalizeUnifyChatChannelOverrides({ Foo: "yes" })).toBeNull();
    expect(normalizeUnifyChatChannelOverrides(["Foo"])).toBeNull();
    expect(normalizeUnifyChatChannelOverrides(null)).toBeNull();
  });
});
