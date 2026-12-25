import React from "react";
import { ArrowLeft, PanelLeft, PanelLeftClose, BookOpen } from "lucide-react";

interface ReaderToolbarProps {
  filename: string;
  fileType: string;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onExit: () => void;
  exitButtonRef?: React.RefObject<HTMLButtonElement | null>;
}

function formatReaderLabel(fileType: string): string {
  switch (fileType.toLowerCase()) {
    case "pdf":
      return "PDF";
    case "md":
      return "Markdown";
    case "txt":
      return "Plain Text";
    default:
      return fileType.toUpperCase();
  }
}

export const ReaderToolbar: React.FC<ReaderToolbarProps> = ({
  filename,
  fileType,
  isSidebarOpen,
  onToggleSidebar,
  onExit,
  exitButtonRef,
}) => {
  return (
    <header
      className="h-12 shrink-0 flex items-center justify-between gap-3 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-titlebar)] fluent-glass-shell select-none"
      aria-label="Reader toolbar"
    >
      <div className="flex items-center gap-3 min-w-0">
        <button
          ref={exitButtonRef}
          type="button"
          onClick={onExit}
          className="fluent-button text-xs py-1.5 px-3 shrink-0"
          aria-label="Exit reader and return"
          title="Exit Reader (Esc)"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
          <h1 className="text-sm font-semibold text-[var(--text-primary)] truncate" title={filename}>
            {filename}
          </h1>
          {fileType && (
            <span className="fluent-badge text-[10px] uppercase font-mono shrink-0">
              {formatReaderLabel(fileType)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="fluent-button text-xs py-1.5 px-2.5"
          aria-expanded={isSidebarOpen}
          aria-label={isSidebarOpen ? "Hide document sidebar" : "Show document sidebar"}
          title={isSidebarOpen ? "Hide Sidebar (Ctrl+\\)" : "Show Sidebar (Ctrl+\\)"}
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="w-3.5 h-3.5" />
          ) : (
            <PanelLeft className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">Sidebar</span>
        </button>
      </div>
    </header>
  );
};
