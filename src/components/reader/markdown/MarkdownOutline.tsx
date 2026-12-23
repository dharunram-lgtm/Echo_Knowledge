import React from "react";
import type { MarkdownHeading } from "./markdownUtils";

interface MarkdownOutlineProps {
  headings: MarkdownHeading[];
  activeHeadingId: string | null;
  onSelectHeading: (id: string) => void;
}

export const MarkdownOutline: React.FC<MarkdownOutlineProps> = ({
  headings,
  activeHeadingId,
  onSelectHeading,
}) => {
  if (headings.length === 0) {
    return (
      <p className="text-[11px] text-[var(--text-tertiary)] italic">
        No headings found in this document.
      </p>
    );
  }

  return (
    <nav aria-label="Document outline" className="space-y-0.5">
      {headings.map((h) => {
        const isActive = h.id === activeHeadingId;
        const indentPx = Math.max(0, (h.level - 1) * 12);
        return (
          <button
            key={h.id}
            type="button"
            onClick={() => onSelectHeading(h.id)}
            style={{ paddingLeft: `${8 + indentPx}px` }}
            className={`w-full text-left py-1 pr-2 rounded-[var(--radius-sm)] text-xs truncate cursor-pointer transition-colors ${
              isActive
                ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-semibold"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
            }`}
            title={h.text}
          >
            {h.text}
          </button>
        );
      })}
    </nav>
  );
};
