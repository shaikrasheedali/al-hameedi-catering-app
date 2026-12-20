import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { legacyUploadDirectory, uploadDirectory, UPLOAD_NAME_PATTERN } from "@/lib/uploads";

const CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".webm": "video/webm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
};

function notFound() {
  return NextResponse.json(
    { error: "File not found", code: "NOT_FOUND" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!UPLOAD_NAME_PATTERN.test(file) || file.includes("..") || path.basename(file) !== file) {
    return notFound();
  }
  const extension = path.extname(file).toLowerCase();
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return notFound();

  for (const directory of [uploadDirectory(), legacyUploadDirectory()]) {
    const filePath = path.join(directory, file);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) continue;
      const bytes = await readFile(filePath);
      return new NextResponse(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(bytes.length),
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      // Try the next directory.
    }
  }
  return notFound();
}
