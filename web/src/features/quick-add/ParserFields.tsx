import type { RefObject } from "react";
import { ONBOARDING_EXAMPLES } from "../../lib/onboarding";

export function ParserFields({
  inputRef,
  input,
  description,
  showExamples,
  onInputChange,
  onDescriptionChange,
  onPickExample,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  input: string;
  description: string;
  showExamples: boolean;
  onInputChange: (input: string) => void;
  onDescriptionChange: (description: string) => void;
  onPickExample: (example: string) => void;
}) {
  return (
    <>
      <label className="block">
        <span className="sr-only">Task parser</span>
        <textarea
          autoFocus
          ref={inputRef}
          data-onboarding-target="quick-add-parser"
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          rows={1}
          placeholder="Pay rent monthly 9am p1 #bills !30m"
          className="min-h-[44px] w-full resize-none border-0 bg-transparent px-0 py-0 text-base font-semibold text-[#1E2D2F] outline-none placeholder:text-[#9A9188]"
        />
      </label>
      <p className="mt-1 text-xs text-[#8A8076]">
        Type it naturally. Dates, projects, priorities, reminders, and
        repeats all work.
      </p>
      {showExamples ? (
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Example tasks">
          {ONBOARDING_EXAMPLES.map((example) => (
            <button
              key={example.id}
              type="button"
              onClick={() => onPickExample(example.label)}
              className="rounded-full border border-[#F3B7A4] bg-[#FFF5F1] px-3 py-1.5 text-xs font-semibold text-[#8A5A44] transition hover:bg-[#FDE9E1]"
            >
              {example.label}
            </button>
          ))}
        </div>
      ) : null}

      <label className="mt-3 block">
        <span className="sr-only">Description</span>
        <textarea
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          rows={2}
          placeholder="Notes (optional)"
          className="w-full resize-none border-0 bg-transparent px-0 py-0 text-sm text-[#6D5C50] outline-none placeholder:text-[#9A9188]"
        />
      </label>
    </>
  );
}
