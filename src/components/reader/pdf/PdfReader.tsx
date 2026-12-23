import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ReaderService, type ReadingPosition } from "@/services/reader/readerService";
import { TextSearch } from "../txt/TextSearch";
import { PdfPage } from "./PdfPage";
import { PdfThumbnails } from "./PdfThumbnails";
import {
  clampPdfPage,
  clampPdfZoom,
  computeFitScale,
  MAX_PDF_ZOOM,
  MIN_PDF_ZOOM,
  PDF_ZOOM_STEP,
  searchPageTexts,
  type PdfFitMode,
  type PdfSearchMatch,
} from "./pdfUtils";

// Configure locally bundled PDF.js worker (no CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderProps {
  documentId: string;
  initialPosition: ReadingPosition | null;
  extractedText?: string;
  onStatusDetailChange?: (detail: string) => void;
}

export const PdfReader: React.FC<PdfReaderProps> = ({
  documentId,
  initialPosition,
  extractedText,
  onStatusDetailChange,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoomPercent, setZoomPercent] = useState(100);
  const [fitMode, setFitMode] = useState<PdfFitMode>("width");
  const [basePageSize, setBasePageSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792,
  });
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 900,
    height: 700,
  });

  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showThumbnails, setShowThumbnails] = useState(false);

  // Search state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matches, setMatches] = useState<PdfSearchMatch[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestStateRef = useRef<{ page: number; scrollTop: number; zoom: number }>({
    page: 1,
    scrollTop: 0,
    zoom: 100,
  });
  const isReadyForSessionRef = useRef(false);
  const activeDocIdRef = useRef(documentId);
  const searchSeqRef = useRef(0);

  const isScannedWarning = Boolean(
    extractedText?.includes("Scanned documents requiring OCR are not yet supported")
  );

  const persistPosition = useCallback((docId: string, page: number, scrollTop: number, zoom: number) => {
    ReaderService.saveReadingPosition(docId, {
      version: 1,
      format: "pdf",
      page,
      scrollTop: Math.max(0, scrollTop),
      zoom: clampPdfZoom(zoom),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }, []);

  // Load PDF bytes & initialize PDF.js document
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    activeDocIdRef.current = documentId;
    isReadyForSessionRef.current = false;
    setLoadState("loading");
    setErrorMsg(null);
    setPdfDoc(null);
    setNumPages(0);
    setMatches([]);
    setSearchQuery("");
    setIsSearchOpen(false);

    ReaderService.readDocumentBytes(documentId)
      .then(async (bytes) => {
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({
          data: bytes,
        });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.cleanup().catch(() => {});
          return;
        }
        if (doc.numPages === 0) {
          await doc.cleanup().catch(() => {});
          setLoadState("error");
          setErrorMsg("This PDF document contains 0 pages.");
          return;
        }

        loadedDoc = doc;
        const firstPage = await doc.getPage(1);
        if (cancelled) return;
        const vp = firstPage.getViewport({ scale: 1 });
        setBasePageSize({ width: vp.width, height: vp.height });

        const restoredPage = clampPdfPage(initialPosition?.page ?? 1, doc.numPages);
        const restoredZoom = clampPdfZoom(initialPosition?.zoom ?? 100);
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(restoredPage);
        setPageInput(String(restoredPage));
        setZoomPercent(restoredZoom);
        if (initialPosition?.zoom) {
          setFitMode("custom");
        }
        latestStateRef.current = {
          page: restoredPage,
          scrollTop: initialPosition?.scrollTop ?? 0,
          zoom: restoredZoom,
        };
        setLoadState("ready");
        isReadyForSessionRef.current = true;
        onStatusDetailChange?.(`Page ${restoredPage} of ${doc.numPages}`);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadState("error");
        if (err?.name === "PasswordException") {
          setErrorMsg("This PDF is password-protected. Encrypted PDFs are not supported.");
        } else {
          setErrorMsg(err instanceof Error ? err.message : String(err) || "Failed to load PDF.");
        }
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (isReadyForSessionRef.current) {
        const s = latestStateRef.current;
        persistPosition(documentId, s.page, s.scrollTop, s.zoom);
      }
      isReadyForSessionRef.current = false;
      loadingTask?.destroy().catch(() => {});
      loadedDoc?.cleanup().catch(() => {});
    };
  }, [documentId, initialPosition, onStatusDetailChange, persistPosition]);

  // ResizeObserver for responsive fit-width / fit-page
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setContainerSize({ width: el.clientWidth || 900, height: el.clientHeight || 700 });
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({
          width: entry.contentRect.width || 900,
          height: entry.contentRect.height || 700,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loadState]);

  const effectiveScale = useMemo(
    () =>
      computeFitScale(
        fitMode,
        zoomPercent,
        basePageSize.width,
        basePageSize.height,
        containerSize.width,
        containerSize.height
      ),
    [fitMode, zoomPercent, basePageSize, containerSize]
  );

  const scheduleSave = useCallback(
    (page: number, scrollTop: number, zoom: number) => {
      latestStateRef.current = { page, scrollTop, zoom };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      const docIdForTimer = activeDocIdRef.current;
      saveTimerRef.current = window.setTimeout(() => {
        if (isReadyForSessionRef.current && activeDocIdRef.current === docIdForTimer) {
          persistPosition(docIdForTimer, page, scrollTop, zoom);
        }
      }, 400);
    },
    [persistPosition]
  );

  const goToPage = useCallback(
    (target: number) => {
      const clamped = clampPdfPage(target, numPages);
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      onStatusDetailChange?.(`Page ${clamped} of ${numPages}`);
      scheduleSave(clamped, scrollContainerRef.current?.scrollTop ?? 0, Math.round(effectiveScale * 100));
    },
    [numPages, effectiveScale, onStatusDetailChange, scheduleSave]
  );

  // Full-document text search across all pages
  useEffect(() => {
    if (!pdfDoc || !searchQuery.trim()) {
      setMatches([]);
      setActiveMatchIdx(0);
      return;
    }

    const seq = ++searchSeqRef.current;
    let cancelled = false;

    (async () => {
      const pageTexts: { pageNumber: number; text: string }[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        if (cancelled || seq !== searchSeqRef.current) return;
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        pageTexts.push({ pageNumber: p, text });
      }
      if (cancelled || seq !== searchSeqRef.current) return;
      const found = searchPageTexts(pageTexts, searchQuery, caseSensitive);
      setMatches(found);
      setActiveMatchIdx(0);
      if (found.length > 0) {
        goToPage(found[0].pageNumber);
      }
    })().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, searchQuery, caseSensitive, goToPage]);

  // Keyboard shortcuts (Ctrl+F, PageUp, PageDown)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        setIsSearchOpen(true);
        return;
      }
      if (activeTag === "input" || activeTag === "textarea") return;

      if (e.key === "PageDown") {
        e.preventDefault();
        goToPage(currentPage + 1);
      } else if (e.key === "PageUp") {
        e.preventDefault();
        goToPage(currentPage - 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [currentPage, goToPage]);

  // Virtualized 5-page window centered on currentPage
  const visiblePages = useMemo(() => {
    if (numPages <= 0) return [];
    const start = Math.max(1, currentPage - 2);
    const end = Math.min(numPages, currentPage + 2);
    const list: number[] = [];
    for (let p = start; p <= end; p++) list.push(p);
    return list;
  }, [currentPage, numPages]);

  if (loadState === "loading") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        <p className="text-xs">Loading PDF document…</p>
      </div>
    );
  }

  if (loadState === "error" || !pdfDoc) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="fluent-card max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-[var(--status-danger)] mx-auto" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Unable to render PDF</h2>
          <p className="text-xs text-[var(--text-secondary)]">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* PDF Controls Bar */}
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowThumbnails((p) => !p)}
            aria-pressed={showThumbnails}
            className={`fluent-button py-1 px-2 text-[11px] ${showThumbnails ? "fluent-button-primary" : ""}`}
            title="Toggle page thumbnails"
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span>Thumbnails</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="fluent-button p-1"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number.parseInt(pageInput, 10);
                if (Number.isFinite(parsed)) goToPage(parsed);
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                className="fluent-input w-12 py-0.5 px-1.5 text-center text-[11px] font-mono"
                aria-label="Current page number"
              />
              <span className="text-[11px] text-[var(--text-tertiary)] font-mono">/ {numPages}</span>
            </form>
            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
              className="fluent-button p-1"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = clampPdfZoom(Math.round(effectiveScale * 100) - PDF_ZOOM_STEP);
              setFitMode("custom");
              setZoomPercent(next);
              scheduleSave(currentPage, scrollContainerRef.current?.scrollTop ?? 0, next);
            }}
            disabled={Math.round(effectiveScale * 100) <= MIN_PDF_ZOOM}
            className="fluent-button p-1"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] min-w-[44px] text-center">
            {Math.round(effectiveScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              const next = clampPdfZoom(Math.round(effectiveScale * 100) + PDF_ZOOM_STEP);
              setFitMode("custom");
              setZoomPercent(next);
              scheduleSave(currentPage, scrollContainerRef.current?.scrollTop ?? 0, next);
            }}
            disabled={Math.round(effectiveScale * 100) >= MAX_PDF_ZOOM}
            className="fluent-button p-1"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFitMode("width")}
            className={`fluent-button py-0.5 px-2 text-[11px] ${fitMode === "width" ? "fluent-button-primary" : ""}`}
            title="Fit to width"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit Width</span>
          </button>
          <button
            type="button"
            onClick={() => setFitMode("page")}
            className={`fluent-button py-0.5 px-2 text-[11px] ${fitMode === "page" ? "fluent-button-primary" : ""}`}
            title="Fit to page"
          >
            <Minimize2 className="w-3 h-3" />
            <span>Fit Page</span>
          </button>

          <button
            type="button"
            onClick={() => setIsSearchOpen((p) => !p)}
            className={`fluent-button py-0.5 px-2 text-[11px] ${isSearchOpen ? "fluent-button-primary" : ""}`}
            title="Find in PDF (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Find</span>
          </button>
        </div>
      </div>

      {isScannedWarning && (
        <div className="px-4 py-1.5 bg-[var(--status-warning)]/10 border-b border-[var(--border-subtle)] flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <Info className="w-3.5 h-3.5 text-[var(--status-warning)] shrink-0" />
          <span>
            Scanned/image-only PDF detected. Optical Character Recognition (OCR) is not supported in this release; text selection may be unavailable.
          </span>
        </div>
      )}

      {isSearchOpen && (
        <TextSearch
          query={searchQuery}
          onQueryChange={setSearchQuery}
          caseSensitive={caseSensitive}
          onToggleCaseSensitive={() => setCaseSensitive((p) => !p)}
          matchCount={matches.length}
          activeMatchIndex={activeMatchIdx}
          onNext={() => {
            if (matches.length === 0) return;
            const next = (activeMatchIdx + 1) % matches.length;
            setActiveMatchIdx(next);
            goToPage(matches[next].pageNumber);
          }}
          onPrev={() => {
            if (matches.length === 0) return;
            const prev = (activeMatchIdx - 1 + matches.length) % matches.length;
            setActiveMatchIdx(prev);
            goToPage(matches[prev].pageNumber);
          }}
          onClose={() => setIsSearchOpen(false)}
        />
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {showThumbnails && (
          <PdfThumbnails
            pdfDoc={pdfDoc}
            numPages={numPages}
            currentPage={currentPage}
            onSelectPage={goToPage}
          />
        )}

        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            scheduleSave(currentPage, e.currentTarget.scrollTop, Math.round(effectiveScale * 100));
          }}
          className="flex-1 overflow-auto p-6 bg-[var(--bg-app)] space-y-6"
          role="region"
          aria-label="PDF document pages"
          tabIndex={0}
        >
          {visiblePages.map((pNum) => (
            <PdfPage
              key={pNum}
              pdfDoc={pdfDoc}
              pageNumber={pNum}
              scale={effectiveScale}
              searchQuery={searchQuery}
              caseSensitive={caseSensitive}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default PdfReader;
