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
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f6f3;color:#0f141a;font:15px/1.5 "Noto Sans",ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif}
form{background:#fff;border:1px solid #d9d6cf;border-radius:4px;padding:30px 32px;width:min(380px,90vw);display:grid;gap:14px}
h1{font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.01em;margin:0}h1 span{color:#e8710a}p{margin:0;color:#4b5563}
input{border:1px solid #b7b3ab;border-radius:2px;padding:10px 12px;font:inherit}input:focus{outline:2px solid #0b63b5;outline-offset:-1px;border-color:transparent}
button{border:1px solid #0f141a;border-radius:4px;background:#0f141a;color:#fff;font-size:15px;font-weight:600;font-family:inherit;padding:10px;cursor:pointer}button:hover{background:#2b3440}
.err{color:#c4320a;font-size:13.5px}
</style></head><body><form method="post" action="/api/login">
<h1>Return on Action<span>.</span></h1><p>This demo is private. Enter the password you were sent.</p>
${wrong ? '<div class="err">That password didn’t match. Try again.</div>' : ""}
<input type="password" name="password" placeholder="Password" autofocus required autocomplete="current-password">
<button type="submit">Open the demo</button></form></body></html>`;
}
