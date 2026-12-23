import React, { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

interface TextSearchProps {
  query: string;
  onQueryChange: (value: string) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  matchCount: number;
  activeMatchIndex: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export const TextSearch: React.FC<TextSearchProps> = ({
  query,
  onQueryChange,
  caseSensitive,
  onToggleCaseSensitive,
  matchCount,
  activeMatchIndex,
  onNext,
  onPrev,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) {
        onPrev();
      } else {
        onNext();
      }
    }
  };

  return (
    <div
      className="flex items-center gap-2 px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] shrink-0"
      role="search"
      aria-label="Search within text document"
    >
      <div className="relative flex-1 max-w-sm">
        <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Find in document..."
          className="fluent-input w-full pl-8 pr-2 py-1 text-xs"
          aria-label="Find in document"
        />
      </div>

      <button
        type="button"
        onClick={onToggleCaseSensitive}
        aria-pressed={caseSensitive}
        className={`fluent-button text-[11px] font-mono py-1 px-2 ${
          caseSensitive ? "fluent-button-primary" : ""
        }`}
        title="Match case"
      >
        Aa
      </button>

      <span className="text-[11px] text-[var(--text-tertiary)] font-mono min-w-[68px] text-center" aria-live="polite">
        {query
          ? matchCount > 0
            ? `${activeMatchIndex + 1} / ${matchCount}`
            : "0 results"
          : ""}
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onPrev}
          disabled={matchCount === 0}
          className="fluent-button p-1 text-xs"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={matchCount === 0}
          className="fluent-button p-1 text-xs"
          aria-label="Next match"
          title="Next match (Enter)"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="fluent-button-subtle p-1 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        aria-label="Close search"
        title="Close search (Esc)"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
