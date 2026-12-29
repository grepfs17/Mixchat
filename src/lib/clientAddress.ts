/**
 * Resolve the client IP used as a rate-limit key.
 *
 * Forwarded headers are trusted by default for proxy deployments. Set
 * TRUST_PROXY to false (`0`, `false`, `no`, `off`) for direct/desktop
 * deployments so forwarded headers are ignored and the adapter-provided socket
 * address is used. When enabled, the rightmost X-Forwarded-For entry is used
 * because it is appended by the proxy closest to this server. Returns
 * "unknown" when neither is available so callers can fall back to a shared
 * limit instead of a spoofable per-IP bucket.
 */

const ASTRO_CLIENT_ADDRESS = Symbol.for("astro.clientAddress");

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
  if (trustProxyEnabled()) {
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
    if (realIp) return realIp;
  }

  const socketAddress = Reflect.get(request, ASTRO_CLIENT_ADDRESS);
  if (typeof socketAddress === "string" && socketAddress.trim()) {
    return socketAddress.trim();
  }
  return "unknown";
}
