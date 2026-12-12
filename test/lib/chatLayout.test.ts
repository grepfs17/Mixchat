import { describe, expect, it } from "vitest";
import {
  normalizeChatLayoutChannelOverrides,
  resolveChatLayout,
} from "../../src/lib/chatLayout";

describe("resolveChatLayout", () => {
  it("follows the global settings when the channel has no override", () => {
    expect(resolveChatLayout(true, false, {}, "foochannel")).toEqual({
      unifyChatEnabled: true,
      useYoutubeEmbed: false,
    });
    expect(resolveChatLayout(false, false, {}, "foochannel")).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: false,
    });
    expect(resolveChatLayout(false, true, {}, "foochannel")).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: true,
    });
  });

  it("lets unified chat win when both global modes are on", () => {
    expect(resolveChatLayout(true, true, {}, "foochannel")).toEqual({
      unifyChatEnabled: true,
      useYoutubeEmbed: false,
    });
  });

  it("applies an explicit layout override", () => {
    const overrides = {
      foochannel: "split" as const,
      barchannel: "unified" as const,
      bazchannel: "embed" as const,
    };
    expect(resolveChatLayout(true, false, overrides, "foochannel")).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: false,
    });
    expect(resolveChatLayout(false, true, overrides, "barchannel")).toEqual({
      unifyChatEnabled: true,
      useYoutubeEmbed: false,
    });
    expect(resolveChatLayout(true, false, overrides, "bazchannel")).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: true,
    });
  });

  it("matches channel names case-insensitively and trims whitespace", () => {
    const overrides = { foochannel: "embed" as const };
    expect(resolveChatLayout(true, false, overrides, "FooChannel")).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: true,
    });
    expect(
      resolveChatLayout(true, false, overrides, " foochannel "),
    ).toEqual({
      unifyChatEnabled: false,
      useYoutubeEmbed: true,
    });
  });

  it("falls back to the global settings without a channel name", () => {
    const overrides = { foochannel: "embed" as const };
    expect(resolveChatLayout(true, false, overrides, undefined)).toEqual({
      unifyChatEnabled: true,
      useYoutubeEmbed: false,
    });
    expect(resolveChatLayout(true, false, overrides, "")).toEqual({
      unifyChatEnabled: true,
      useYoutubeEmbed: false,
    });
  });
});

describe("normalizeChatLayoutChannelOverrides", () => {
  it("lowercases and trims keys so saved overrides resolve", () => {
    const normalized = normalizeChatLayoutChannelOverrides({
      FooChannel: "unified",
      "  BarChannel ": "embed",
    });
    expect(normalized).toEqual({ foochannel: "unified", barchannel: "embed" });
    expect(resolveChatLayout(false, false, normalized ?? {}, "FooChannel")).toEqual(
      { unifyChatEnabled: true, useYoutubeEmbed: false },
    );
  });

  it("migrates legacy boolean values", () => {
    expect(
      normalizeChatLayoutChannelOverrides({ Foo: true, Bar: false }),
    ).toEqual({ foo: "unified", bar: "split" });
  });

  it("drops empty keys and keeps the last duplicate value", () => {
    expect(
      normalizeChatLayoutChannelOverrides({
        " ": "split",
        Foo: "split",
        foo: "embed",
      }),
    ).toEqual({ foo: "embed" });
  });

  it("drops invalid entries without wiping valid overrides", () => {
    expect(
      normalizeChatLayoutChannelOverrides({
        Foo: "yes",
        Bar: "embed",
        Baz: 1,
        Qux: true,
      }),
    ).toEqual({ bar: "embed", qux: "unified" });
  });

  it("returns null only for non-object maps", () => {
    expect(normalizeChatLayoutChannelOverrides(["Foo"])).toBeNull();
    expect(normalizeChatLayoutChannelOverrides(null)).toBeNull();
  });
});
