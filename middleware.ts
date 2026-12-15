import { NextResponse, type NextRequest } from "next/server";

/* Password gate for the demo. Set DEMO_PASSWORD (in .env.local, or in Vercel's environment variables) to
   switch it on; without it the app is open, which is how it runs on a laptop. The API checks the same cookie. */
const COOKIE = "roa_pass";

async function token(password: string) {
  const data = new TextEncoder().encode(`roa:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function middleware(req: NextRequest) {
  const password = process.env.DEMO_PASSWORD;
  const path = req.nextUrl.pathname;
  if (!password || path.startsWith("/api/") || path === "/robots.txt" || path.includes("/_next/") || path.endsWith("favicon.ico")) return NextResponse.next();
  if (req.cookies.get(COOKIE)?.value === (await token(password))) return NextResponse.next();
  const wrong = req.nextUrl.searchParams.has("wrong");
  return new NextResponse(loginPage(wrong), {
    status: 401,
    headers: { "content-type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow, noarchive", "cache-control": "no-store" },
  });
}


function loginPage(wrong: boolean) {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Return on Action</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fcfaf6;color:#0d1117;font:15px/1.5 ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif}
form{background:#fff;border:1px solid #ece4dc;border-radius:20px;padding:30px 32px;width:min(360px,90vw);box-shadow:0 24px 60px rgba(68,38,44,.08);display:grid;gap:14px}
h1{font:400 30px/1.1 Georgia,serif;margin:0}h1 span{color:#db7a30}p{margin:0;color:#6b6870}
input{border:1px solid #ece4dc;border-radius:12px;padding:11px 12px;font:inherit}input:focus{outline:0;border-color:#db7a30}
button{border:0;border-radius:999px;background:#db7a30;color:#fff;font:500 15px inherit;padding:11px;cursor:pointer}
.err{color:#a6521a;font-size:13.5px}
</style></head><body><form method="post" action="/api/login">
<h1>Return on Action<span>.</span></h1><p>This demo is private. Enter the password you were sent.</p>
${wrong ? '<div class="err">That password didn’t match. Try again.</div>' : ""}
<input type="password" name="password" placeholder="Password" autofocus required autocomplete="current-password">
<button type="submit">Open the demo</button></form></body></html>`;
}
