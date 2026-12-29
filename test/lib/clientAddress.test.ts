import { afterEach, describe, expect, it } from "vitest";
import { clientAddress } from "../../src/lib/clientAddress";

function requestWith(headers: Record<string, string> = {}) {
  return new Request("http://localhost/", { headers });
}

afterEach(() => {
  delete process.env.TRUST_PROXY;
});

describe("clientAddress", () => {
  it("trusts the rightmost forwarded hop by default", () => {
    const request = requestWith({
      "x-forwarded-for": "203.0.113.10, 198.51.100.7",
    });
    expect(clientAddress(request)).toBe("198.51.100.7");
  });

  it("uses X-Real-IP when no forwarded chain exists", () => {
    const request = requestWith({ "x-real-ip": "198.51.100.8" });
    expect(clientAddress(request)).toBe("198.51.100.8");
  });

  it("ignores forwarded headers when TRUST_PROXY is disabled", () => {
    process.env.TRUST_PROXY = "false";
    const request = requestWith({
      "x-forwarded-for": "203.0.113.10, 198.51.100.7",
      "x-real-ip": "198.51.100.8",
    });
    expect(clientAddress(request)).toBe("unknown");
  });

  it("falls back to unknown when no headers are present", () => {
    const request = requestWith();
    expect(clientAddress(request)).toBe("unknown");
  });
});
