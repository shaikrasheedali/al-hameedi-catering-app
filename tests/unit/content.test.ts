import { describe, expect, it } from "vitest";
import { cleanRichText, digitsOnly, isSafeAssetUrl, roundMoney, slugify } from "@/lib/content";

describe("rich text sanitisation", () => {
  it("keeps allow-listed formatting tags and removes dangerous markup", () => {
    const cleaned = cleanRichText(
      '<p>Hello <strong>world</strong><script>alert("xss")</script><a href="javascript:alert(1)" onclick="evil()">link</a></p><ul><li>One</li></ul><img src=x onerror=alert(1)>',
    );
    expect(cleaned).toContain("<p>Hello <strong>world</strong>");
    expect(cleaned).toContain("<ul><li>One</li></ul>");
    expect(cleaned).not.toContain("<script");
    expect(cleaned).not.toContain("javascript:");
    expect(cleaned).not.toContain("onclick");
    expect(cleaned).not.toContain("<img");
    expect(cleaned).not.toContain("onerror");
  });

  it("supports headings, blockquotes, line breaks and strips attributes", () => {
    expect(cleanRichText('<h2 class="x">Title</h2><blockquote cite="x">Quote</blockquote><p>A<br/>B</p>')).toBe(
      "<h2>Title</h2><blockquote>Quote</blockquote><p>A<br />B</p>",
    );
  });

  it("handles empty and non-string input", () => {
    expect(cleanRichText(null)).toBe("");
    expect(cleanRichText(undefined)).toBe("");
    expect(cleanRichText("")).toBe("");
    expect(cleanRichText(123)).toBe("123");
  });
});

describe("slugify", () => {
  it("creates URL-safe slugs", () => {
    expect(slugify("Chicken Dum Biryani")).toBe("chicken-dum-biryani");
    expect(slugify("  Hyderabadi  Dawat -- 2026!  ")).toBe("hyderabadi-dawat-2026");
    expect(slugify("Mutton/Shami & Kebabs")).toBe("mutton-shami-kebabs");
  });

  it("falls back to a generated slug when nothing usable remains", () => {
    expect(slugify("")).toMatch(/^item-[a-z0-9]+$/);
    expect(slugify("!!!")).toMatch(/^item-[a-z0-9]+$/);
    expect(slugify(null)).toMatch(/^item-[a-z0-9]+$/);
    expect(slugify("अ")).toMatch(/^item-[a-z0-9]+$/);
  });
});

describe("asset URL safety", () => {
  it("accepts empty values, upload paths and http(s) URLs", () => {
    expect(isSafeAssetUrl(null)).toBe(true);
    expect(isSafeAssetUrl(undefined)).toBe(true);
    expect(isSafeAssetUrl("")).toBe(true);
    expect(isSafeAssetUrl("   ")).toBe(true);
    expect(isSafeAssetUrl("/uploads/1766000000000-ab12cd34.webp")).toBe(true);
    expect(isSafeAssetUrl("/uploads/video-1_source.webm")).toBe(true);
    expect(isSafeAssetUrl("https://images.pexels.com/photos/1/a.jpeg?auto=compress&w=1400")).toBe(true);
    expect(isSafeAssetUrl("http://localhost:3000/uploads/a.png")).toBe(true);
  });

  it("rejects unsafe protocols, paths and oversized values", () => {
    expect(isSafeAssetUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeAssetUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isSafeAssetUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeAssetUrl("ftp://example.com/file.png")).toBe(false);
    expect(isSafeAssetUrl("//evil.example.com/x.png")).toBe(false);
    expect(isSafeAssetUrl("/uploads/")).toBe(false);
    expect(isSafeAssetUrl("/uploads/../secret.txt")).toBe(false);
    expect(isSafeAssetUrl("/uploads/<script>.png")).toBe(false);
    expect(isSafeAssetUrl("/etc/passwd")).toBe(false);
    expect(isSafeAssetUrl("https://example.com/a b.png")).toBe(false);
    expect(isSafeAssetUrl("https://")).toBe(false);
    expect(isSafeAssetUrl(`https://example.com/${"a".repeat(2100)}`)).toBe(false);
    expect(isSafeAssetUrl(123)).toBe(false);
    expect(isSafeAssetUrl({})).toBe(false);
    expect(isSafeAssetUrl("/uploads/.hidden")).toBe(false);
  });
});

describe("small value helpers", () => {
  it("keeps only digits from phone input", () => {
    expect(digitsOnly("+91 98765-43210")).toBe("919876543210");
    expect(digitsOnly("(040) 2455 1234")).toBe("04024551234");
    expect(digitsOnly("abc")).toBe("");
  });

  it("rounds money to two decimals", () => {
    expect(roundMoney(10.005)).toBe(10.01);
    expect(roundMoney(1.1 * 1.1)).toBe(1.21);
    expect(roundMoney(0)).toBe(0);
    expect(roundMoney(99.999)).toBe(100);
    expect(roundMoney(-2.346)).toBe(-2.35);
    expect(roundMoney(-2.344)).toBe(-2.34);
  });
});
