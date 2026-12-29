import { afterEach, describe, expect, it } from "vitest";
import { clientAddress } from "../../src/lib/clientAddress";

const ASTRO_CLIENT_ADDRESS = Symbol.for("astro.clientAddress");

function requestWith(
  headers: Record<string, string> = {},
  socketAddress?: string,
) {
  const request = new Request("http://localhost/", { headers });
  if (socketAddress) {
    Reflect.set(request, ASTRO_CLIENT_ADDRESS, socketAddress);
  }
  return request;
}

afterEach(() => {
  delete process.env.TRUST_PROXY;
});

describe("clientAddress", () => {
  it("prefers the adapter address over forwarded headers by default", () => {
    const request = requestWith(
      { "x-forwarded-for": "203.0.113.10, 198.51.100.7" },
      "192.0.2.25",
    );
    expect(clientAddress(request)).toBe("192.0.2.25");
  });

  it("falls back to forwarded headers by default when no adapter address is present", () => {
    const request = requestWith({
      "x-forwarded-for": "203.0.113.10, 198.51.100.7",
    });
    expect(clientAddress(request)).toBe("198.51.100.7");
  });

  it("uses X-Real-IP when no forwarded chain exists", () => {
    const request = requestWith({ "x-real-ip": "198.51.100.8" });
    expect(clientAddress(request)).toBe("198.51.100.8");
  });

  it("trusts forwarded headers over the adapter address when TRUST_PROXY is enabled", () => {
    process.env.TRUST_PROXY = "true";
    const request = requestWith(
      { "x-forwarded-for": "203.0.113.10, 198.51.100.7" },
      "192.0.2.25",
    );
    expect(clientAddress(request)).toBe("198.51.100.7");
  });

  it("ignores forwarded headers when TRUST_PROXY is disabled and uses the adapter socket address", () => {
    process.env.TRUST_PROXY = "false";
    const request = requestWith(
      {
        "x-forwarded-for": "203.0.113.10, 198.51.100.7",
        "x-real-ip": "198.51.100.8",
      },
      "192.0.2.25",
    );
    expect(clientAddress(request)).toBe("192.0.2.25");
  });

  it("falls back to unknown when trust is disabled and no socket address is available", () => {
    process.env.TRUST_PROXY = "0";
    const request = requestWith({ "x-forwarded-for": "203.0.113.10" });
    expect(clientAddress(request)).toBe("unknown");
  });
});
