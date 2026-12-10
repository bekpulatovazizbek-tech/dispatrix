import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets production builds use an isolated output directory while `next dev`
  // continues to own the default `.next` directory.
  distDir: process.env.DISPATRIX_NEXT_DIST_DIR || ".next",
};

export default nextConfig;
