import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The statement PDF reads its fonts from disk at runtime; make sure they ship with the function.
  outputFileTracingIncludes: {
    "/api/v1/statements/**": ["./src/lib/server/fonts/**"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
