import type { NextConfig } from "next";

const PUBLIC = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_API_URL",
];
if (process.env.VERCEL) {
  const missing = PUBLIC.filter((name) => !process.env[name]);
  if (missing.length)
    throw new Error(`Set these in the Vercel project first: ${missing.join(", ")}`);
}

const nextConfig: NextConfig = {
  // The browser tests build against their own API without touching the normal build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactCompiler: true,
  poweredByHeader: false,
  // Its button would sit on top of our own navigation. Errors still show.
  devIndicators: false,
  transpilePackages: ["@alita/api-client", "@alita/tokens"],
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Permissions-Policy",
          value: "camera=(self), display-capture=(self), geolocation=(), microphone=(self)",
        },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
  ],
};

export default nextConfig;
