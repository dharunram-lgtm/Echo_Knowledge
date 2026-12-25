import React from "react";
import type { ReadingPosition } from "@/services/reader/readerService";

interface ReaderStatusBarProps {
  fileType: string | null;
  status: "loading" | "ready" | "error";
  savedPosition: ReadingPosition | null;
  detailText?: string | null;
}

export const ReaderStatusBar: React.FC<ReaderStatusBarProps> = ({
  fileType,
  status,
  savedPosition,
  detailText,
}) => {
  const positionSummary = React.useMemo(() => {
    if (!savedPosition) return "No saved reading position";
    if (savedPosition.page != null) {
      return `Saved position: Page ${savedPosition.page}`;
    }
    if (savedPosition.scrollTop != null) {
      return `Saved position: ${Math.round(savedPosition.scrollTop)}px`;
    }
    return "Saved position available";
  }, [savedPosition]);

  return (
    <footer
      className="h-7 shrink-0 px-4 border-t border-[var(--border-subtle)] bg-[var(--bg-statusbar)] fluent-glass-shell flex items-center justify-between text-[11px] text-[var(--text-tertiary)] select-none"
      aria-label="Reader status bar"
    >
      <div className="flex items-center gap-3">
        <span>
          {status === "loading"
            ? "Loading document..."
            : status === "error"
              ? "Document unavailable"
              : "Reader Ready"}
        </span>
        {fileType && (
          <>
            <span>•</span>
            <span className="uppercase font-mono">{fileType}</span>
          </>
        )}
        {detailText && (
          <>
            <span>•</span>
            <span>{detailText}</span>
          </>
        )}
      </div>

      <div>{status === "ready" ? positionSummary : ""}</div>
    </footer>
  );
};
