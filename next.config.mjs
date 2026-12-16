/** The app is served at /, behind the password page when DEMO_PASSWORD is set.
 *  In development the Python API runs on :8000; on Vercel, /api/* is served by api/index.py directly. */
const nextConfig = {
  // A full run with the AI on can take 30–40 seconds; the dev proxy's default would cut it off at 30.
  experimental: { proxyTimeout: 120_000 },
  async rewrites() {
    return process.env.NODE_ENV === "development"
      ? [
          { source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" },
          { source: "/robots.txt", destination: "http://127.0.0.1:8000/robots.txt" },
        ]
      : [];
  },
  async headers() {
    // Belt and braces with the robots meta tag and robots.txt: no page is to be indexed.
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] }];
  },
};
export default nextConfig;
