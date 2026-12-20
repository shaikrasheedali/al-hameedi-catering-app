"use client";

import { useId, useState } from "react";
import { Modal } from "./ui";

export type FieldDef = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "textarea" | "select" | "checkbox" | "tel";
  options?: { value: string | number; label: string }[];
  required?: boolean;
  step?: string;
  min?: number;
  wide?: boolean;
  placeholder?: string;
};

type RecordEditorProps = {
  title: string;
  initial: Record<string, unknown>;
  fields: FieldDef[];
  onClose: () => void;
  onSave: (data: Record<string, unknown>) => Promise<boolean>;
  /** Optionally derive/update dependent fields whenever one field changes. */
  onFieldChange?: (
    key: string,
    value: unknown,
    values: Record<string, unknown>,
  ) => Record<string, unknown> | void;
};

function validateField(field: FieldDef, value: unknown): string | null {
  if (field.type === "checkbox") return null;
  const empty =
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "");
  if (field.required && empty) return `${field.label} is required`;
  if (empty) return null;
  if (field.type === "number") {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return `${field.label} must be a number`;
    if (field.min !== undefined && numeric < field.min) {
      return `${field.label} must be at least ${field.min}`;
    }
  }
  if (field.type === "date" && typeof value === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${field.label} must be a valid date`;
  }
  if (field.type === "time" && typeof value === "string" && !/^\d{2}:\d{2}/.test(value)) {
    return `${field.label} must be a valid time`;
  }
  return null;
}

export function RecordEditor({
  title,
  initial,
  fields,
  onClose,
  onSave,
  onFieldChange,
}: RecordEditorProps) {
  const idPrefix = useId();
  const [data, setData] = useState<Record<string, unknown>>(() => ({ ...initial }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const update = (key: string, value: unknown) => {
    setData((current) => {
      let next: Record<string, unknown> = { ...current, [key]: value };
      if (onFieldChange) {
        const patch = onFieldChange(key, value, next);
        if (patch) next = { ...next, ...patch };
      }
      return next;
    });
    setErrors((current) => {
      if (!current[key]) return current;
      const rest = { ...current };
      delete rest[key];
      return rest;
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    for (const field of fields) {
      const message = validateField(field, data[field.key]);
      if (message) nextErrors[field.key] = message;
    }
    const firstInvalid = fields.find((field) => nextErrors[field.key]);
    if (firstInvalid) {
      setErrors(nextErrors);
      document.getElementById(`${idPrefix}-${firstInvalid.key}`)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    const payload: Record<string, unknown> = { ...data };
    for (const field of fields) {
      if (field.type === "number" && (payload[field.key] === "" || payload[field.key] === undefined)) {
        payload[field.key] = 0;
      }
    }
    const saved = await onSave(payload);
    setBusy(false);
    if (saved) onClose();
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => {
            const id = `${idPrefix}-${field.key}`;
            const error = errors[field.key];
            const errorId = `${id}-error`;
            const wideClass =
              field.wide || field.type === "textarea" || field.type === "checkbox"
                ? "sm:col-span-2"
                : "";
            const shared = {
              id,
              name: field.key,
              "aria-invalid": error ? true : undefined,
              "aria-describedby": error ? errorId : undefined,
            };

            if (field.type === "checkbox") {
              return (
                <div key={field.key} className={wideClass}>
                  <label
                    htmlFor={id}
                    className="flex min-h-12 items-center gap-3 rounded-xl bg-[#eef2eb] px-4"
                  >
                    <input
                      {...shared}
                      type="checkbox"
                      className="h-5 w-5 accent-[#173f35]"
                      checked={Boolean(data[field.key])}
                      onChange={(e) => update(field.key, e.target.checked)}
                    />
                    <span className="text-sm font-semibold">{field.label}</span>
                  </label>
                  {error && (
                    <p id={errorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-700">
                      {error}
                    </p>
                  )}
                </div>
              );
            }

            const rawValue = data[field.key];
            return (
              <div key={field.key} className={wideClass}>
                <label htmlFor={id} className="staff-label block">
                  {field.label}
                  {field.required ? " *" : ""}
                </label>
                {field.type === "textarea" ? (
                  <textarea
                    {...shared}
                    className="staff-input min-h-24"
                    value={String(rawValue ?? "")}
                    placeholder={field.placeholder}
                    onChange={(e) => update(field.key, e.target.value)}
                  />
                ) : field.type === "select" ? (
                  <select
                    {...shared}
                    className="staff-input"
                    value={
                      rawValue === null || rawValue === undefined || rawValue === ""
                        ? String(
                            field.options?.find((option) => String(option.value) === "0")?.value ??
                              field.options?.[0]?.value ??
                              "",
                          )
                        : String(rawValue)
                    }
                    onChange={(e) => {
                      const option = field.options?.find(
                        (item) => String(item.value) === e.target.value,
                      );
                      update(field.key, option?.value ?? e.target.value);
                    }}
                  >
                    {field.options?.map((option) => (
                      <option key={String(option.value)} value={String(option.value)}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    {...shared}
                    type={field.type ?? "text"}
                    inputMode={field.type === "number" ? "decimal" : undefined}
                    step={field.step}
                    min={field.type === "number" ? field.min : undefined}
                    placeholder={field.placeholder}
                    className="staff-input"
                    value={rawValue === undefined || rawValue === null ? "" : String(rawValue)}
                    onChange={(e) =>
                      update(
                        field.key,
                        field.type === "number"
                          ? e.target.value === ""
                            ? ""
                            : Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )}
                {error && (
                  <p id={errorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-700">
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-7 grid grid-cols-2 gap-3">
          <button type="button" className="staff-btn staff-btn-soft" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className="staff-btn staff-btn-primary">
            {busy ? "Saving…" : "Save record"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
