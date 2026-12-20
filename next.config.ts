import type { NextConfig } from "next";

/**
 * Static security headers applied to every response. The Content-Security-Policy
 * itself is generated per request in `src/proxy.ts` because it carries a fresh
 * cryptographic nonce that Next.js attaches to every framework and inline script.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  // Pin Turbopack to this project folder so a stray package-lock.json in a
  // parent directory can never widen the module root (or trigger a warning).
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  // Keep native/binary packages outside the server bundle and trace the ffmpeg
  // executable into the staff upload function so video conversion also works
  // in serverless production deployments.
  serverExternalPackages: ["sharp", "ffmpeg-static"],
  outputFileTracingIncludes: {
    "/api/staff/upload": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  // The floating dev tools indicator overlaps the fixed mobile staff dock and
  // is not part of the product UI (runtime errors still surface via the app's
  // own error boundaries, reporter and server logs).
  devIndicators: false,
  images: {
    // Uploads are pre-optimised to WebP/WebM on the server and catalog images may
    // reference arbitrary https hosts, so images are served directly with the
    // next/image component for layout, sizing and lazy-loading behaviour.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.pexels.com", pathname: "/**" },
    ],
  },
  async headers() {
    return [
      { source: "/uploads/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }, ...securityHeaders] },
      { source: "/:path*", headers: securityHeaders },
    ];
  },
};

export default nextConfig;
