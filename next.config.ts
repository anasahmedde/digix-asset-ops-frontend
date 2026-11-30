import type { NextConfig } from "next";

// STATIC_EXPORT=1 builds plain HTML/JS into .next-export/ for AWS Amplify, which serves the pages and
// forwards /api/* and /admin/* to the backend (ops-api.wizioners.com). Live notifications
// connect to the backend directly (NEXT_PUBLIC_WS_URL): Amplify cannot forward WebSockets.
// Without it the app builds as a standalone Node server (local development, Docker).
const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = staticExport
  ? {
      output: "export",
      distDir: ".next-export",   // keeps a running dev server's .next intact
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : {
      output: "standalone",
      images: {
        remotePatterns: [
          {
            protocol: "https",
            hostname: "*.amazonaws.com",
          },
        ],
      },
      async rewrites() {
        const backendUrl = process.env.BACKEND_URL || "http://backend:8000";
        return [
          {
            source: "/api/:path*",
            destination: `${backendUrl}/api/:path*`,
          },
          {
            source: "/ws/:path*",
            destination: `${backendUrl}/ws/:path*`,
          },
        ];
      },
    };

export default nextConfig;
