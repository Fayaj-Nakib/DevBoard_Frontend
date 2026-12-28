import type { NextConfig } from "next";

/**
 * Domain settings (all optional; nothing changes until they are set in Vercel):
 *   NEXT_PUBLIC_SITE_URL  canonical origin, e.g. https://devboard.fayajnakib.com
 *                         (used as metadataBase for absolute metadata URLs)
 *   LEGACY_HOSTS          comma-separated hosts that should permanently redirect to
 *                         NEXT_PUBLIC_SITE_URL, e.g. dev-board-frontend.vercel.app.
 *                         Leave unset during the migration so the old URL keeps working.
 */
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
const legacyHosts = (process.env.LEGACY_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },

  async redirects() {
    if (!siteUrl || legacyHosts.length === 0) return [];
    return legacyHosts.map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: `${siteUrl}/:path*`,
      permanent: true,
    }));
  },
};

export default nextConfig;
