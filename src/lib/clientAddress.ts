/**
 * Resolve the client IP used as a rate-limit key.
 *
 * TRUST_PROXY=auto (default): prefer the adapter-provided socket address and
 * fall back to forwarded headers only when no adapter address is present.
 * TRUST_PROXY=true: trust the rightmost X-Forwarded-For entry (appended by the
 * proxy closest to this server) or X-Real-IP, falling back to the adapter
 * address. TRUST_PROXY=false: always ignore forwarded headers.
 */

const ASTRO_CLIENT_ADDRESS = Symbol.for("astro.clientAddress");

type TrustProxyMode = "auto" | "true" | "false";

function trustProxyMode(): TrustProxyMode {
  if (typeof process === "undefined") return "auto";
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  if (!raw) return "auto";
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
    return "false";
  }
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") {
    return "true";
  }
  return "auto";
}

function forwardedAddress(request: Request): string | null {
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
  return realIp || null;
}

function adapterAddress(request: Request): string | null {
  const value = Reflect.get(request, ASTRO_CLIENT_ADDRESS);
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

export function clientAddress(request: Request): string {
  const mode = trustProxyMode();
  if (mode === "true") {
    return forwardedAddress(request) ?? adapterAddress(request) ?? "unknown";
  }
  const socketAddress = adapterAddress(request);
  if (socketAddress) return socketAddress;
  if (mode === "false") return "unknown";
  return forwardedAddress(request) ?? "unknown";
}
