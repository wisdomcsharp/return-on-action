/** The app lives at /Annwn only; nothing is served at /.
 *  In development the Python API runs on :8000; on Vercel, /api/* is served by api/index.py directly. */
const nextConfig = {
  basePath: "/Annwn",
  async rewrites() {
    return process.env.NODE_ENV === "development"
      ? [
          { source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*", basePath: false },
          { source: "/robots.txt", destination: "http://127.0.0.1:8000/robots.txt", basePath: false },
        ]
      : [];
  },
  async headers() {
    // Belt and braces with the robots meta tag and robots.txt: no page is to be indexed.
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }], basePath: false }];
  },
};
export default nextConfig;
