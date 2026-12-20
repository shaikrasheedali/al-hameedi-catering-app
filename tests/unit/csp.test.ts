import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, createNonce } from "@/lib/csp";

function parsePolicy(policy: string): Record<string, string[]> {
  const parsed: Record<string, string[]> = {};
  for (const part of policy.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    expect(parsed[name], `duplicate directive ${name}`).toBeUndefined();
    parsed[name] = values;
  }
  return parsed;
}

describe("content security policy builder", () => {
  it("locks scripts to a per-request nonce with strict-dynamic in production", () => {
    const policy = buildContentSecurityPolicy({ nonce: "abc123+/==" });
    const directives = parsePolicy(policy);

    expect(directives["default-src"]).toEqual(["'self'"]);
    expect(directives["script-src"]).toEqual(["'self'", "'nonce-abc123+/=='", "'strict-dynamic'"]);
    expect(directives["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives["img-src"]).toEqual(["'self'", "data:", "blob:", "https:"]);
    expect(directives["font-src"]).toEqual(["'self'", "data:"]);
    expect(directives["media-src"]).toEqual(["'self'", "blob:", "https:"]);
    expect(directives["connect-src"]).toEqual(["'self'"]);
    expect(directives["worker-src"]).toEqual(["'self'", "blob:"]);
    expect(directives["manifest-src"]).toEqual(["'self'"]);
    expect(directives["frame-src"]).toEqual(["'none'"]);
    expect(directives["object-src"]).toEqual(["'none'"]);
    expect(directives["script-src-attr"]).toEqual(["'none'"]);
    expect(directives["style-src-attr"]).toEqual(["'unsafe-inline'"]);
    expect(directives["base-uri"]).toEqual(["'self'"]);
    expect(directives["form-action"]).toEqual(["'self'"]);
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
    expect(directives).not.toHaveProperty("upgrade-insecure-requests");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain("ws:");
    expect(policy).not.toContain("wss:");
  });

  it("allows eval and dev websockets only in development mode", () => {
    const policy = buildContentSecurityPolicy({ nonce: "devNonce==", isDev: true });
    const directives = parsePolicy(policy);

    expect(directives["script-src"]).toEqual([
      "'self'",
      "'nonce-devNonce=='",
      "'strict-dynamic'",
      "'unsafe-eval'",
    ]);
    expect(directives["connect-src"]).toEqual(["'self'", "ws:", "wss:"]);
    // Development mode never loosens style, frame or object directives.
    expect(directives["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives["frame-src"]).toEqual(["'none'"]);
    expect(directives["object-src"]).toEqual(["'none'"]);
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("upgrades insecure requests only when the request arrived over HTTPS", () => {
    const httpPolicy = buildContentSecurityPolicy({ nonce: "n1", isHttps: false });
    expect(parsePolicy(httpPolicy)).not.toHaveProperty("upgrade-insecure-requests");

    const httpsPolicy = buildContentSecurityPolicy({ nonce: "n1", isHttps: true });
    expect(parsePolicy(httpsPolicy)["upgrade-insecure-requests"]).toEqual([]);

    const httpsDevPolicy = buildContentSecurityPolicy({ nonce: "n1", isDev: true, isHttps: true });
    const devDirectives = parsePolicy(httpsDevPolicy);
    expect(devDirectives["upgrade-insecure-requests"]).toEqual([]);
    expect(devDirectives["script-src"]).toContain("'unsafe-eval'");
  });

  it("keeps style-src unsafe-inline scoped away from scripts", () => {
    const policy = buildContentSecurityPolicy({ nonce: "n1" });
    const directives = parsePolicy(policy);
    expect(directives["script-src"]).not.toContain("'unsafe-inline'");
    expect(directives["style-src"]).toContain("'unsafe-inline'");
    expect(policy).toContain("script-src-attr 'none'");
  });
});

describe("csp nonce generator", () => {
  it("creates base64 encoded 16-byte values with no collisions", () => {
    const seen = new Set<string>();
    for (let index = 0; index < 200; index += 1) {
      const nonce = createNonce();
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      expect(atob(nonce)).toHaveLength(16);
      expect(seen.has(nonce)).toBe(false);
      seen.add(nonce);
    }
  });

  it("produces header and HTML attribute safe nonces", () => {
    const nonce = createNonce();
    expect(nonce).not.toMatch(/[\s;'"]/);
    const policy = buildContentSecurityPolicy({ nonce });
    expect(policy).toContain(`'nonce-${nonce}'`);
  });
});
