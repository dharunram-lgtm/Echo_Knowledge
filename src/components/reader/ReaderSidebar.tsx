import React from "react";
import { Calendar, FileText, HardDrive, Hash, Info } from "lucide-react";
import type { DocumentRecord } from "@/types/documents";
import { formatBytes } from "@/utils";
import type { MarkdownHeading } from "./markdown/markdownUtils";
import { MarkdownOutline } from "./markdown/MarkdownOutline";

interface ReaderSidebarProps {
  document: DocumentRecord;
  markdownHeadings?: MarkdownHeading[];
  activeHeadingId?: string | null;
  onSelectHeading?: (id: string) => void;
}

  export const ReaderSidebar: React.FC<ReaderSidebarProps> = ({
    document,
    markdownHeadings,
    activeHeadingId = null,
    onSelectHeading,
  }) => {
    return (
      <aside
        className="w-72 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] fluent-glass-shell flex flex-col overflow-y-auto"
        aria-label="Document information sidebar"
      >
        <div className="p-4 space-y-5">
          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2.5">
              Document Info
            </h2>
            <div className="fluent-card p-3 space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <FileText className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text-primary)] break-words">
                    {document.filename}
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)] uppercase font-mono mt-0.5">
                    {document.file_type} • {formatBytes(document.file_size)}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-[11px] text-[var(--text-secondary)]">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                  <span className="truncate">
                    Imported {new Date(document.imported_at).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex items-center gap-1.5" title={document.content_hash}>
                  <Hash className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                  <span className="font-mono text-[10px] truncate">
                    {document.content_hash.slice(0, 16)}…
                  </span>
                </div>
            {document.source_url && (
                  <div className="flex items-center gap-1.5" title={document.source_url}>
                    <Info className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                    <span className="truncate">Source: {document.source_url}</span>
                  </div>
                )}
                {document.author && (
                  <div className="flex items-center gap-1.5" title={document.author}>
                    <FileText className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                    <span className="truncate">Author: {document.author}</span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
                  <span className="truncate">Local ECHO Vault (Read-only)</span>
                </div>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2.5">
              Navigation & Outline
            </h2>
            {["md", "web"].includes(document.file_type.toLowerCase()) && markdownHeadings && onSelectHeading ? (
              <MarkdownOutline
                headings={markdownHeadings}
                activeHeadingId={activeHeadingId}
                onSelectHeading={onSelectHeading}
              />
            ) : (
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-start gap-2 text-[11px] text-[var(--text-secondary)]">
                <Info className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Page thumbnails, headings outline, and in-document navigation will appear here when the format reading engine is enabled.
                </p>
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  };
