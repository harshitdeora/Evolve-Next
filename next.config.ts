import type { NextConfig } from "next";

const BACKEND = process.env.EVOLVE_API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  distDir: process.env.EVOLVE_DIST_DIR || ".next",
  // SSE needs unbuffered streaming through the dev proxy
  compress: false,
  // allow dev HMR from loopback hosts (preview gateway rewrites the Host header)
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${BACKEND}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
