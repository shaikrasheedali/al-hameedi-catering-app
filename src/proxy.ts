import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "@/lib/csp";

/**
 * Per-request Content Security Policy with a fresh cryptographic nonce.
 *
 * The nonce is placed in BOTH the request CSP header (so Next.js extracts it
 * and stamps it on framework/inline scripts) and the response CSP header (so
 * the browser enforces the policy). The request-only `x-nonce` header is
 * available to server components that render custom inline scripts.
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = createNonce();
  const isDev = process.env.NODE_ENV === "development";
  const isHttps =
    request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const csp = buildContentSecurityPolicy({ nonce, isDev, isHttps });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Apply CSP to HTML pages, RSC payloads and API responses; skip hashed
      // build assets, optimized images, the favicon and public uploads.
      source: "/((?!_next/static|_next/image|favicon.ico|uploads/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
