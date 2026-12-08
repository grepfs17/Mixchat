import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("youtubei.js", () => ({
  Innertube: { create: mocks.create },
  Parser: { setParserErrorHandler: vi.fn() },
}));
vi.mock("../../src/lib/potoken", () => ({ getPoToken: vi.fn() }));

describe("getInnertube", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.create.mockReset();
    delete process.env.YT_PROXY;
    process.env.YT_POTOKEN = "test-po-token";
  });

  it("shares one initialization between concurrent callers", async () => {
    const client = { tag: "client" };
    let release!: (value: unknown) => void;
    mocks.create.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    const { getInnertube } = await import("../../src/lib/youtube");
    const first = getInnertube();
    const second = getInnertube();
    release(client);

    await expect(Promise.all([first, second])).resolves.toEqual([
      client,
      client,
    ]);
    expect(mocks.create).toHaveBeenCalledTimes(1);

    // Later callers reuse the cached client without initializing again.
    await expect(getInnertube()).resolves.toBe(client);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("allows a retry after initialization fails", async () => {
    mocks.create
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("client2");

    const { getInnertube } = await import("../../src/lib/youtube");
    await expect(getInnertube()).rejects.toThrow("boom");
    await expect(getInnertube()).resolves.toBe("client2");
  });
});
