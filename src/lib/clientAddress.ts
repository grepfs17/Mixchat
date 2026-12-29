/**
 * Resolve the client IP used as a rate-limit key.
 *
 * Forwarded headers are trusted by default for proxy deployments: the rightmost
 * X-Forwarded-For entry is used because it is appended by the proxy closest to
 * this server. Set TRUST_PROXY to false (`0`, `false`, `no`, `off`) for direct
 * or desktop deployments so forwarded headers are ignored and clients share the
 * global ("unknown") limits instead of trusting spoofable headers.
 */

function trustProxyEnabled(): boolean {
  if (typeof process === "undefined") return true;
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  if (!raw) return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
    return false;
  }
  return true;
}

export function clientAddress(request: Request): string {
  if (!trustProxyEnabled()) return "unknown";

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const ips = forwarded
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const last = ips[ips.length - 1];
    if (last) return last;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}
