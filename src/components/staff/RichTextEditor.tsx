"use client";

import { Bold, Heading3, Italic, List, ListOrdered, Underline } from "lucide-react";
import { useEffect, useId, useRef } from "react";

type RichTextEditorProps = {
  value: string;
  onChange: (html: string) => void;
  /** DOM id of the editable area, used to associate an external label. */
  id?: string;
  name?: string;
  /** Accessible label for the editable region. */
  label?: string;
};

export function RichTextEditor({ value, onChange, id, name, label = "Rich text description" }: RichTextEditorProps) {
  const generatedId = useId();
  const editorId = id ?? `${generatedId}-editor`;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value; }, [value]);
  const command = (name: string, argument?: string) => {
    ref.current?.focus();
    document.execCommand(name, false, argument);
    onChange(ref.current?.innerHTML ?? "");
  };
  const tools: Array<[typeof Bold, string, string, string | undefined]> = [
    [Bold, "Bold", "bold", undefined],
    [Italic, "Italic", "italic", undefined],
    [Underline, "Underline", "underline", undefined],
    [Heading3, "Heading", "formatBlock", "h3"],
    [List, "Bullet list", "insertUnorderedList", undefined],
    [ListOrdered, "Numbered list", "insertOrderedList", undefined],
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-[#d8dfd7] bg-white">
      <div className="flex flex-wrap gap-1 border-b border-[#e1e6df] bg-[#f2f5ef] p-2" role="toolbar" aria-label={`${label} formatting`} aria-controls={editorId}>
        {tools.map(([EditorIcon, buttonLabel, cmd, argument]) => (
          <button
            type="button"
            key={buttonLabel}
            onClick={() => command(cmd, argument)}
            className="grid h-10 w-10 place-items-center rounded-lg text-[#486358] hover:bg-white"
            aria-label={buttonLabel}
          >
            <EditorIcon size={16} />
          </button>
        ))}
      </div>
      <div
        ref={ref}
        id={editorId}
        data-name={name ?? "description"}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onInput={() => onChange(ref.current?.innerHTML ?? "")}
        className="rich-text min-h-32 p-4 text-sm leading-6 outline-none"
      />
    </div>
  );
}
