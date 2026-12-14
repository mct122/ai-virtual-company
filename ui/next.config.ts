import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Demo mode reads ui/demo-data/ at runtime; make sure Vercel bundles it with the API routes.
  outputFileTracingIncludes: {
    "/api/**/*": ["./demo-data/**/*"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
  },
};

export default nextConfig;
