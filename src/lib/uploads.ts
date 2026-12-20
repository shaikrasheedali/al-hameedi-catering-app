import path from "node:path";

/** File name accepted for uploaded media served under `/uploads/<file>`. */
export const UPLOAD_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,160}$/;

/**
 * Durable location for uploaded media. `public/assets` survives redeploys on
 * managed Node hosting (unlike files written elsewhere in the app directory).
 * Can be overridden with `UPLOAD_DIR` (for example to `/private/uploads`).
 */
export function uploadDirectory(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  return configured || path.join(process.cwd(), "public", "assets", "uploads");
}

/** Legacy upload directory kept readable so pre-existing `/uploads/...` links keep working. */
export function legacyUploadDirectory(): string {
  return path.join(process.cwd(), "public", "uploads");
}

/** Resolve a safe uploaded file path inside the durable upload directory. */
export function uploadFilePath(fileName: string): string {
  return path.join(/*turbopackIgnore: true*/ uploadDirectory(), path.basename(fileName));
}
