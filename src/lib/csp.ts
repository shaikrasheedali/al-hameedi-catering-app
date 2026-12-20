export type ContentSecurityPolicyOptions = {
  /** Per-request cryptographic nonce shared with Next.js through the CSP header. */
  nonce: string;
  /** Development mode needs `unsafe-eval` for React/Turbopack debugging and WS for HMR. */
  isDev?: boolean;
  /** Only add `upgrade-insecure-requests` when the request arrived over HTTPS. */
  isHttps?: boolean;
};

/**
 * Build the application's Content Security Policy.
 *
 * Scripts are locked down with a nonce + `strict-dynamic`: Next.js extracts the
 * nonce from this header and stamps it on framework bundles, inline flight
 * scripts and inline styles. Inline style *attributes* are produced by React
 * for progress bars and error pages, so `style-src` keeps `'unsafe-inline'` for
 * styles only (never for scripts). Images/media allow catalog assets served
 * from HTTPS hosts (for example Pexels) plus server uploads from this origin.
 */
export function buildContentSecurityPolicy({
  nonce,
  isDev = false,
  isHttps = false,
}: ContentSecurityPolicyOptions): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob: https:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "script-src-attr 'none'",
    "style-src-attr 'unsafe-inline'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (isHttps) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

/** Generate a cryptographically random, URL/header-safe nonce. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
