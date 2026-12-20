"use client";

import { FileUp, LoaderCircle, Trash2 } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState } from "react";

type MediaUploadProps = {
  kind: "image" | "video";
  value: string;
  onChange: (url: string) => void;
  /** Visible label associated with the URL field (and hidden file picker). */
  label?: string;
  id?: string;
};

export function MediaUpload({ kind, value, onChange, label, id }: MediaUploadProps) {
  const generatedId = useId();
  const urlId = id ?? `${generatedId}-url`;
  const fileId = `${generatedId}-file`;
  const labelId = `${generatedId}-label`;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kindLabel = kind === "image" ? "image" : "video";
  const upload = async (file?: File) => {
    if (!file) return; setBusy(true); setError("");
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch("/api/staff/upload", { method: "POST", body: form });
      const result = await response.json() as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error || "Upload failed");
      onChange(result.url);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Upload failed"); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <label id={labelId} htmlFor={urlId} className="staff-label block">
        {label ?? `Or paste ${kindLabel} URL`}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          id={fileId}
          name={`${kind}File`}
          type="file"
          accept={kind === "image" ? "image/*" : "video/*"}
          className="hidden"
          aria-label={`Upload ${kindLabel} file`}
          onChange={(e) => upload(e.target.files?.[0])}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="staff-btn staff-btn-soft"
          aria-describedby={labelId}
        >
          {busy ? <LoaderCircle className="animate-spin" size={16} /> : <FileUp size={16} />}
          {busy ? `Converting to ${kind === "image" ? "WebP" : "WebM"}…` : `Upload ${kindLabel}`}
        </button>
        <input
          id={urlId}
          name={`${kind}Url`}
          className="staff-input min-w-52 flex-1 text-xs"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`Or paste ${kindLabel} URL`}
          aria-label={`${kindLabel} URL`}
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="staff-btn staff-btn-danger !px-3"
            aria-label={`Remove ${kindLabel}`}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {value && kind === "image" && (
        <div className="relative mt-3 h-32 w-full overflow-hidden rounded-xl bg-[#eef1e9]">
          <Image src={value} alt="Upload preview" fill sizes="400px" loading="eager" className="object-cover" />
        </div>
      )}
      {value && kind === "video" && (
        <video src={value} controls className="mt-3 h-40 w-full rounded-xl bg-black" />
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <p className="mt-2 text-[.65rem] text-[#7a857d]">
        Uploads are automatically optimized to {kind === "image" ? "WebP, max 1800 px" : "WebM VP9, max 1280 px"} on the server.
      </p>
    </div>
  );
}
