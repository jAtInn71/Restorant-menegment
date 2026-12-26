import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Everything the live server needs in one small folder, for the Dockerfile.
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // Photos and papers may be 5 MB; the default for server actions is 1 MB.
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    return [
      {
        // A new version must reach every device at once.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
