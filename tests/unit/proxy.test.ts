import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildContentSecurityPolicy } from "@/lib/csp";
import { config, proxy } from "@/proxy";

function cspNonce(policy: string | null): string {
  const match = /'nonce-([^']+)'/.exec(policy ?? "");
  expect(match, "policy must include a nonce").toBeTruthy();
  return (match as RegExpExecArray)[1];
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("CSP proxy", () => {
  it("attaches a fresh nonce CSP to both the response and the forwarded request", () => {
    const request = new NextRequest("http://localhost:3000/");
    const response = proxy(request);
    const csp = response.headers.get("content-security-policy");

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(csp).toBeTruthy();
    const nonce = cspNonce(csp);
    const policy = csp ?? "";

    // The request-scoped nonce is forwarded with x-middleware-request-*.
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    const overridden = (response.headers.get("x-middleware-override-headers") ?? "").split(",");
    expect(overridden).toContain("x-nonce");
    expect(overridden).toContain("content-security-policy");

    // Default Vitest environment is not development, so dev directives stay off.
    expect(policy).toBe(buildContentSecurityPolicy({ nonce, isDev: false, isHttps: false }));
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain(`'nonce-${nonce}'`);
    expect(policy).toContain("'strict-dynamic'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain("ws:");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("issues a different nonce for every request while keeping the policy shape stable", () => {
    const nonces = new Set<string>();
    let baseline: string | null = null;
    for (let index = 0; index < 10; index += 1) {
      const response = proxy(new NextRequest("http://localhost:3000/"));
      const csp = response.headers.get("content-security-policy") ?? "";
      const nonce = cspNonce(csp);
      nonces.add(nonce);
      const shape = csp.replace(`'nonce-${nonce}'`, "'nonce-X'");
      baseline ??= shape;
      expect(shape).toBe(baseline);
    }
    expect(nonces.size).toBe(10);
  });

  it("adds development directives only when NODE_ENV is development", () => {
    vi.stubEnv("NODE_ENV", "development");
    const response = proxy(new NextRequest("http://localhost:3000/staff"));
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("adds upgrade-insecure-requests for HTTPS or HTTPS-terminated proxy requests", () => {
    vi.stubEnv("NODE_ENV", "production");

    const directHttps = proxy(new NextRequest("https://catering.example/"));
    expect(directHttps.headers.get("content-security-policy")).toContain("upgrade-insecure-requests");

    const forwardedHttps = new NextRequest("http://catering.example/", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(proxy(forwardedHttps).headers.get("content-security-policy")).toContain(
      "upgrade-insecure-requests",
    );

    const forwardedHttp = new NextRequest("http://catering.example/", {
      headers: { "x-forwarded-proto": "http" },
    });
    expect(proxy(forwardedHttp).headers.get("content-security-policy")).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("covers HTML pages and APIs while skipping static assets, images, favicon and uploads", () => {
    const matcher = config.matcher[0];
    expect(matcher.missing).toEqual(
      expect.arrayContaining([
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ]),
    );

    const pattern = new RegExp(`^${matcher.source}$`);
    for (const skipped of [
      "/_next/static/chunks/main.js",
      "/_next/image?url=%2Fhero.webp&w=640",
      "/favicon.ico",
      "/uploads/photo.webp",
      "/uploads/nested/file.webp",
    ]) {
      expect(pattern.test(skipped), `expected ${skipped} to be skipped`).toBe(false);
    }
    for (const covered of ["/", "/menu", "/packages", "/staff", "/staff/login", "/api/health", "/api/auth/login"]) {
      expect(pattern.test(covered), `expected ${covered} to be covered`).toBe(true);
    }
  });
});
