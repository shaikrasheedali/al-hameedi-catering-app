import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";
import sharp from "sharp";
import { enforceRateLimit, jsonNoStore, withApi } from "@/lib/api";
import { getStaffSession } from "@/lib/auth";
import { AppError, badRequest, serviceUnavailable, unauthorized } from "@/lib/errors";
import { audit, serializeError } from "@/lib/logger";
import { rateLimitRules } from "@/lib/rate-limit";
import { uploadDirectory } from "@/lib/uploads";

const execute = promisify(execFile);
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Resolve a real on-disk ffmpeg executable. Bundlers can rewrite the virtual
 * `__dirname` path exported by `ffmpeg-static` (for example to `\ROOT\...`), so
 * prefer explicit configuration and the project's `node_modules` directory and
 * only fall back to the package export.
 */
function resolveFfmpegBinary(): string | null {
  const executable = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const candidates = [
    process.env.FFMPEG_BIN?.trim(),
    path.join(process.cwd(), "node_modules", "ffmpeg-static", executable),
    typeof ffmpegStatic === "string" ? ffmpegStatic : undefined,
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

const IMAGE_MIME_TYPES = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["image/avif", "avif"],
]);

const VIDEO_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/x-msvideo",
  "video/ogg",
]);

function tooLarge(): AppError {
  return new AppError("File must be under 40 MB", 413, "PAYLOAD_TOO_LARGE");
}

export const POST = withApi(
  "POST /api/staff/upload",
  async (request, { log }) => {
    const session = await getStaffSession();
    if (!session) throw unauthorized();
    enforceRateLimit(`uploads:${session.sub}`, rateLimitRules.uploads(), log, { actor: session.username });

    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_BYTES + MULTIPART_OVERHEAD_BYTES) {
      throw tooLarge();
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch (error) {
      log.warn("upload.form.invalid", { actor: session.username, error: serializeError(error) });
      throw badRequest("Could not read the uploaded file");
    }

    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Choose an image or video");
    if (file.size === 0) throw badRequest("The uploaded file is empty");
    if (file.size > MAX_FILE_BYTES) throw tooLarge();

    const mime = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
    const isImage = IMAGE_MIME_TYPES.has(mime);
    const isVideo = VIDEO_MIME_TYPES.has(mime);
    if (!isImage && !isVideo) {
      throw badRequest(
        "Only JPEG, PNG, WebP, GIF or AVIF images and MP4, WebM, MOV, MKV, AVI or OGG videos are supported",
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_FILE_BYTES) throw tooLarge();

    const directory = uploadDirectory();
    await mkdir(directory, { recursive: true });
    const base = `${Date.now()}-${randomBytes(8).toString("hex")}`;

    if (isImage) {
      let output: Buffer;
      try {
        output = await sharp(bytes, { animated: true, limitInputPixels: 100_000_000 })
          .rotate()
          .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82, effort: 5 })
          .toBuffer();
      } catch (error) {
        log.warn("upload.image.invalid", {
          actor: session.username,
          bytes: bytes.length,
          mime,
          error: serializeError(error),
        });
        throw badRequest("Could not process the uploaded file. Please upload a valid image.");
      }

      const outputName = `${base}.webp`;
      const outputPath = path.join(directory, outputName);
      try {
        await writeFile(outputPath, output);
      } catch (error) {
        await unlink(outputPath).catch(() => undefined);
        log.error("upload.write.failed", { actor: session.username, kind: "image", error: serializeError(error) });
        throw new Error("Could not store uploaded file");
      }

      const url = `/uploads/${outputName}`;
      audit(log, "upload.created", {
        actor: session.username,
        kind: "image",
        url,
        bytes: output.length,
        originalBytes: bytes.length,
        mime,
      });
      return jsonNoStore({ ok: true, url, format: "webp", bytes: output.length });
    }

    const ffmpeg = resolveFfmpegBinary();
    if (!ffmpeg) throw serviceUnavailable("Video conversion is unavailable on this server");

    const inputPath = path.join(directory, `${base}-source`);
    const outputName = `${base}.webm`;
    const outputPath = path.join(directory, outputName);

    try {
      await writeFile(inputPath, bytes);
    } catch (error) {
      log.error("upload.write.failed", { actor: session.username, kind: "video", error: serializeError(error) });
      throw new Error("Could not store uploaded file");
    }

    try {
      await execute(
        ffmpeg,
        [
          "-y",
          "-i",
          inputPath,
          "-vf",
          "scale='min(1280,iw)':-2",
          "-c:v",
          "libvpx-vp9",
          "-crf",
          "34",
          "-b:v",
          "0",
          "-c:a",
          "libopus",
          "-b:a",
          "96k",
          "-f",
          "webm",
          outputPath,
        ],
        { timeout: 55_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      );
    } catch (error) {
      log.warn("upload.video.failed", {
        actor: session.username,
        bytes: bytes.length,
        mime,
        error: serializeError(error),
      });
      await unlink(outputPath).catch(() => undefined);
      throw badRequest("Video conversion failed. Please try another video file.");
    } finally {
      await unlink(inputPath).catch(() => undefined);
    }

    const outputInfo = await stat(outputPath).catch(() => null);
    const url = `/uploads/${outputName}`;
    audit(log, "upload.created", {
      actor: session.username,
      kind: "video",
      url,
      bytes: outputInfo?.size ?? 0,
      originalBytes: bytes.length,
      mime,
    });
    return jsonNoStore({ ok: true, url, format: "webm", bytes: outputInfo?.size ?? 0 });
  },
  { fallbackMessage: "Upload failed. Please try again." },
);
