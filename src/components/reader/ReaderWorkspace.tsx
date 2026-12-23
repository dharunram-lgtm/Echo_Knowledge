import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, BookOpen, Loader2 } from "lucide-react";
import { DocumentService } from "@/services/documents/documentService";
import { ReaderService, type ReadingPosition } from "@/services/reader/readerService";
import type { DocumentRecord } from "@/types/documents";
import { ReaderToolbar } from "./ReaderToolbar";
import { ReaderSidebar } from "./ReaderSidebar";
import { ReaderStatusBar } from "./ReaderStatusBar";
import { TextReader } from "./txt/TextReader";
import { MarkdownReader } from "./markdown/MarkdownReader";
import type { MarkdownHeading } from "./markdown/markdownUtils";

const PdfReader = React.lazy(() => import("./pdf/PdfReader"));
const DocxReader = React.lazy(() => import("./docx/DocxReader"));
const HtmlReader = React.lazy(() => import("./html/HtmlReader"));

interface ReaderWorkspaceProps {
  documentId: string;
  onExit: () => void;
}

const SUPPORTED_READER_TYPES = new Set(["pdf", "md", "web", "txt", "docx", "html", "htm"]);

function getFormatPreparationMessage(fileType: string): { title: string; detail: string } {
  switch (fileType.toLowerCase()) {
    case "pdf":
      return {
        title: "PDF reader is being prepared.",
        detail: "This document opened in the immersive reader workspace. The visual PDF rendering engine will be enabled in a subsequent stage.",
      };
    case "md":
      return {
        title: "Markdown reader is being prepared.",
        detail: "This document opened in the immersive reader workspace. Formatted Markdown rendering and outline navigation will be enabled in a subsequent stage.",
      };
    case "txt":
      return {
        title: "Text reader is being prepared.",
        detail: "This document opened in the immersive reader workspace. Configurable plain-text reading and search will be enabled in the next stage.",
      };
    default:
      return {
        title: "Unsupported reader format.",
        detail: `The '.${fileType}' format is not supported in the immersive document reader.`,
      };
  }
}

export const ReaderWorkspace: React.FC<ReaderWorkspaceProps> = ({ documentId, onExit }) => {
  const [documentRecord, setDocumentRecord] = useState<DocumentRecord | null>(null);
  const [savedPosition, setSavedPosition] = useState<ReadingPosition | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [mdHeadings, setMdHeadings] = useState<MarkdownHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [scrollToHeadingId, setScrollToHeadingId] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const exitButtonRef = useRef<HTMLButtonElement | null>(null);

  const loadDocument = useCallback(async (docId: string) => {
    const seq = ++requestSeqRef.current;
    setStatus("loading");
    setErrorMessage(null);
    setDocumentRecord(null);
    setSavedPosition(null);

    try {
      const [doc, pos] = await Promise.all([
        DocumentService.getDocument(docId),
        ReaderService.getReadingPosition(docId).catch(() => null),
      ]);

      if (seq !== requestSeqRef.current) return;

      const normalizedType = doc.file_type.toLowerCase();
      if (!SUPPORTED_READER_TYPES.has(normalizedType)) {
        setDocumentRecord(doc);
        setStatus("error");
        setErrorMessage(
          `Format '.${doc.file_type}' is not supported by the immersive reader. Only PDF, Markdown (.md), Web Clipper articles (.web), TXT, DOCX, and HTML/HTM files are supported.`
        );
        return;
      }

      setDocumentRecord(doc);
      setSavedPosition(pos);
      setStatus("ready");
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : String(err) || "Document could not be loaded."
      );
    }
  }, []);

  useEffect(() => {
    loadDocument(documentId);
    return () => {
      // Invalidate any in-flight load when documentId changes or reader unmounts
      requestSeqRef.current += 1;
    };
  }, [documentId, loadDocument]);

  useEffect(() => {
    exitButtonRef.current?.focus();
  }, [documentId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Never intercept Ctrl+K global search or other modifier shortcuts
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        return;
      }

      if (e.ctrlKey && e.key === "\\") {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
        return;
      }

      if (e.key === "Escape") {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag === "input" || activeTag === "textarea" || activeTag === "select") {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        onExit();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onExit]);

  const formatInfo = documentRecord
    ? getFormatPreparationMessage(documentRecord.file_type)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] fluent-mica-canvas"
      role="dialog"
      aria-modal="true"
      aria-label="Immersive Document Reader"
    >
      <ReaderToolbar
        filename={documentRecord?.filename ?? "Loading document..."}
        fileType={documentRecord?.file_type ?? ""}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onExit={onExit}
        exitButtonRef={exitButtonRef}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {isSidebarOpen && documentRecord && status === "ready" && (
          <ReaderSidebar
            document={documentRecord}
            markdownHeadings={mdHeadings}
            activeHeadingId={activeHeadingId}
            onSelectHeading={(id) => {
              setActiveHeadingId(id);
              setScrollToHeadingId(id);
            }}
          />
        )}

        <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--bg-app)]">
          {status === "loading" && (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <p className="text-xs">Opening document in reader…</p>
            </div>
          )}

          {status === "error" && (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="fluent-card max-w-md w-full p-6 text-center space-y-4">
                <div className="w-10 h-10 rounded-full bg-[var(--status-danger)]/10 text-[var(--status-danger)] flex items-center justify-center mx-auto">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Unable to open document
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onExit}
                  className="fluent-button fluent-button-primary text-xs py-1.5 px-4"
                >
                  Return to Library
                </button>
              </div>
            </div>
          )}

          {status === "ready" && documentRecord && documentRecord.file_type.toLowerCase() === "txt" && (
            <TextReader
              documentId={documentRecord.id}
              initialPosition={savedPosition}
              onStatusDetailChange={setStatusDetail}
            />
          )}

          {status === "ready" && documentRecord && ["md", "web"].includes(documentRecord.file_type.toLowerCase()) && (
            <MarkdownReader
              documentId={documentRecord.id}
              initialPosition={savedPosition}
              onHeadingsExtracted={setMdHeadings}
              onActiveHeadingChange={setActiveHeadingId}
              scrollToHeadingId={scrollToHeadingId}
              onStatusDetailChange={setStatusDetail}
            />
          )}

            { status === "ready" && documentRecord && documentRecord.file_type.toLowerCase() === "pdf" && (
              <Suspense
                fallback={
                  <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                    <p className="text-xs">Initializing PDF engine…</p>
                  </div>
                }
              >
                <PdfReader
                  documentId={documentRecord.id}
                  initialPosition={savedPosition}
                  extractedText={documentRecord.extracted_text}
                  onStatusDetailChange={setStatusDetail}
                />
              </Suspense>
            )}

          {status === "ready" && documentRecord && documentRecord.file_type.toLowerCase() === "docx" && (
            <Suspense
              fallback={
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                  <p className="text-xs">Initializing DOCX reader…</p>
                </div>
              }
            >
              <DocxReader
                documentId={documentRecord.id}
                initialPosition={savedPosition}
                onStatusDetailChange={setStatusDetail}
              />
            </Suspense>
          )}

          {status === "ready" && documentRecord && ["html", "htm"].includes(documentRecord.file_type.toLowerCase()) && (
            <Suspense
              fallback={
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                  <p className="text-xs">Initializing HTML reader…</p>
                </div>
              }
            >
              <HtmlReader
                documentId={documentRecord.id}
                initialPosition={savedPosition}
                onStatusDetailChange={setStatusDetail}
              />
            </Suspense>
          )}

          {status === "ready" && documentRecord && !["txt", "md", "web", "pdf", "docx", "html", "htm"].includes(documentRecord.file_type.toLowerCase()) && formatInfo && (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="fluent-card max-w-lg w-full p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--accent-primary)] flex items-center justify-center mx-auto">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {formatInfo.title}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {formatInfo.detail}
                  </p>
                </div>
                <div className="pt-2 text-[11px] text-[var(--text-tertiary)] font-mono">
                  {documentRecord.filename}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      <ReaderStatusBar
        fileType={documentRecord?.file_type ?? null}
        status={status}
        savedPosition={savedPosition}
        detailText={statusDetail}
      />
    </div>
  );
};
