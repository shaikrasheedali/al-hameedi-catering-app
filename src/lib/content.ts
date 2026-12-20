import sanitizeHtml from "sanitize-html";

/** Sanitize founder-authored rich text before it is stored or rendered publicly. */
export function cleanRichText(value: unknown): string {
  return sanitizeHtml(String(value ?? ""), {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2", "h3", "blockquote"],
    allowedAttributes: {},
  });
}

/** Convert a title into a URL-safe unique-friendly slug. */
export function slugify(value: unknown): string {
  const slug = String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `item-${Date.now().toString(36)}`;
}

const UPLOAD_PATH_PATTERN = /^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]{0,160}$/;

/** Only allow empty values, uploaded asset paths or http(s) URLs for media fields. */
export function isSafeAssetUrl(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2000) return false;
  if (UPLOAD_PATH_PATTERN.test(trimmed)) return true;
  try {
    const url = new URL(trimmed);
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname) && !trimmed.includes(" ");
  } catch {
    return false;
  }
}

/** Strip formatting characters from phone fields, leaving digits only. */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** Round a monetary amount to two decimal places. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
