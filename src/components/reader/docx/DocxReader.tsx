import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, RotateCcw, Search, ZoomIn, ZoomOut } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ReaderService, type ReadingPosition } from "@/services/reader/readerService";
import { TextSearch } from "../txt/TextSearch";
import {
  DEFAULT_DOCX_ZOOM,
  DOCX_ZOOM_STEP,
  MAX_DOCX_ZOOM,
  MIN_DOCX_ZOOM,
  clampDocxZoom,
  convertDocxBytesToHtml,
  isSafeDocxHref,
} from "./docxUtils";

interface DocxReaderProps {
  documentId: string;
  initialPosition: ReadingPosition | null;
  onStatusDetailChange?: (detail: string) => void;
}

function clearSearchHighlights(root: HTMLElement) {
  const marks = root.querySelectorAll("mark[data-docx-match='true']");
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
    parent.normalize();
  });
}

function applySearchHighlights(
  root: HTMLElement,
  query: string,
  caseSensitive: boolean
): HTMLElement[] {
  clearSearchHighlights(root);
  if (!query) return [];

  const needle = caseSensitive ? query : query.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  const textNodes: Text[] = [];
  let current: Node | null = walker.nextNode();
  while (current) {
    if (current instanceof Text && current.nodeValue && current.nodeValue.length > 0) {
      textNodes.push(current);
    }
    current = walker.nextNode();
  }

  const marks: HTMLElement[] = [];

  for (const node of textNodes) {
    const value = node.nodeValue || "";
    const haystack = caseSensitive ? value : value.toLowerCase();
    let idx = haystack.indexOf(needle);
    if (idx === -1) continue;

    const frag = document.createDocumentFragment();
    let lastIdx = 0;

    while (idx !== -1) {
      if (idx > lastIdx) {
        frag.appendChild(document.createTextNode(value.slice(lastIdx, idx)));
      }
      const mark = document.createElement("mark");
      mark.dataset.docxMatch = "true";
      mark.className = "rounded px-0.5 bg-amber-300/60 dark:bg-amber-500/40 text-inherit";
      mark.textContent = value.slice(idx, idx + query.length);
      frag.appendChild(mark);
      marks.push(mark);

      lastIdx = idx + query.length;
      idx = haystack.indexOf(needle, lastIdx);
    }

    if (lastIdx < value.length) {
      frag.appendChild(document.createTextNode(value.slice(lastIdx)));
    }

    node.parentNode?.replaceChild(frag, node);
  }

  return marks;
}

export const DocxReader: React.FC<DocxReaderProps> = ({
  documentId,
  initialPosition,
  onStatusDetailChange,
}) => {
  const [sanitizedHtml, setSanitizedHtml] = useState<string>("");
  const [isEmpty, setIsEmpty] = useState<boolean>(false);
  const [blockedImageCount, setBlockedImageCount] = useState<number>(0);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(() =>
    clampDocxZoom(initialPosition?.zoom ?? DEFAULT_DOCX_ZOOM)
  );

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchCount, setMatchCount] = useState(0);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const matchElementsRef = useRef<HTMLElement[]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const latestScrollTopRef = useRef<number>(0);
  const latestZoomRef = useRef<number>(clampDocxZoom(initialPosition?.zoom ?? DEFAULT_DOCX_ZOOM));
  const isReadyForSessionRef = useRef<boolean>(false);
  const activeDocIdRef = useRef<string>(documentId);

  const persistPosition = useCallback((docId: string, scrollTop: number, currentZoom: number) => {
    if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
    ReaderService.saveReadingPosition(docId, {
      version: 1,
      format: "docx",
      scrollTop,
      zoom: clampDocxZoom(currentZoom),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    activeDocIdRef.current = documentId;
    isReadyForSessionRef.current = false;

    const startZoom = clampDocxZoom(initialPosition?.zoom ?? DEFAULT_DOCX_ZOOM);
    setZoom(startZoom);
    latestZoomRef.current = startZoom;

    setLoadState("loading");
    setErrorMsg(null);
    setSanitizedHtml("");
    setIsEmpty(false);
    setBlockedImageCount(0);
    setSearchQuery("");
    setMatchCount(0);
    setActiveMatchIdx(0);
    setIsSearchOpen(false);
    matchElementsRef.current = [];

    ReaderService.readDocumentBytes(documentId)
      .then((bytes) => convertDocxBytesToHtml(bytes))
      .then((result) => {
        if (cancelled) return;
        setSanitizedHtml(result.html);
        setIsEmpty(result.isEmpty);
        setBlockedImageCount(result.blockedImageCount);
        setLoadState("ready");
        isReadyForSessionRef.current = true;
        onStatusDetailChange?.(
          `${result.wordCount} words • ${result.headingCount} headings • ${startZoom}%`
        );

        requestAnimationFrame(() => {
          if (cancelled || !scrollContainerRef.current) return;
          const targetTop = initialPosition?.scrollTop ?? 0;
          if (targetTop > 0) {
            scrollContainerRef.current.scrollTop = targetTop;
            latestScrollTopRef.current = targetTop;
          }
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadState("error");
        setErrorMsg(
          err instanceof Error ? err.message : String(err) || "Failed to convert DOCX document."
        );
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (isReadyForSessionRef.current) {
        persistPosition(documentId, latestScrollTopRef.current, latestZoomRef.current);
      }
      isReadyForSessionRef.current = false;
    };
  }, [documentId, initialPosition, onStatusDetailChange, persistPosition]);

  // Apply safe DOM search highlighting
  useEffect(() => {
    const root = contentRef.current;
    if (!root || loadState !== "ready") return;

    const marks = applySearchHighlights(root, searchQuery, caseSensitive);
    matchElementsRef.current = marks;
    setMatchCount(marks.length);
    setActiveMatchIdx(0);
  }, [sanitizedHtml, searchQuery, caseSensitive, loadState]);

  // Focus active match highlight
  useEffect(() => {
    const marks = matchElementsRef.current;
    marks.forEach((mark, idx) => {
      if (idx === activeMatchIdx) {
        mark.className = "rounded px-0.5 bg-amber-400 text-slate-950 font-medium";
        mark.scrollIntoView({ block: "center", behavior: "auto" });
      } else {
        mark.className = "rounded px-0.5 bg-amber-300/60 dark:bg-amber-500/40 text-inherit";
      }
    });
  }, [activeMatchIdx, matchCount]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  const schedulePersist = useCallback(
    (scrollTop: number, nextZoom: number) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      const docIdForTimer = activeDocIdRef.current;
      saveTimerRef.current = window.setTimeout(() => {
        if (isReadyForSessionRef.current && activeDocIdRef.current === docIdForTimer) {
          persistPosition(docIdForTimer, scrollTop, nextZoom);
        }
      }, 400);
    },
    [persistPosition]
  );

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    latestScrollTopRef.current = top;
    schedulePersist(top, latestZoomRef.current);
  };

  const handleZoomChange = (nextZoom: number) => {
    const clamped = clampDocxZoom(nextZoom);
    setZoom(clamped);
    latestZoomRef.current = clamped;
    schedulePersist(latestScrollTopRef.current, clamped);
  };

  const handleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;

    e.preventDefault();
    const rawHref = anchor.getAttribute("href") ?? "";
    const safeHref = isSafeDocxHref(rawHref);
    if (!safeHref) return;

    if (safeHref.startsWith("#")) {
      const id = safeHref.slice(1);
      const el = contentRef.current?.querySelector(`[id="${CSS.escape(id)}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "start", behavior: "auto" });
      }
      return;
    }

    openUrl(safeHref).catch(() => {});
  };

  if (loadState === "loading") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        <p className="text-xs">Converting DOCX document…</p>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="fluent-card max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-[var(--status-danger)] mx-auto" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Failed to load DOCX file
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Zoom & Search Bar */}
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleZoomChange(zoom - DOCX_ZOOM_STEP)}
            disabled={zoom <= MIN_DOCX_ZOOM}
            className="fluent-button py-1 px-2 text-[11px] disabled:opacity-40"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] w-11 text-center text-[var(--text-secondary)]">
            {zoom}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomChange(zoom + DOCX_ZOOM_STEP)}
            disabled={zoom >= MAX_DOCX_ZOOM}
            className="fluent-button py-1 px-2 text-[11px] disabled:opacity-40"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomChange(DEFAULT_DOCX_ZOOM)}
            className="fluent-button py-1 px-2 text-[11px]"
            title="Reset zoom to 100%"
            aria-label="Reset zoom"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          {blockedImageCount > 0 && (
            <span className="ml-2 text-[11px] text-[var(--text-tertiary)]">
              {blockedImageCount} unsafe/oversized image{blockedImageCount === 1 ? "" : "s"} omitted
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsSearchOpen((prev) => !prev)}
          className={`fluent-button py-1 px-2.5 text-[11px] ${isSearchOpen ? "fluent-button-primary" : ""}`}
          title="Find in DOCX document (Ctrl+F)"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Find</span>
        </button>
      </div>

      {isSearchOpen && (
        <TextSearch
          query={searchQuery}
          onQueryChange={setSearchQuery}
          caseSensitive={caseSensitive}
          onToggleCaseSensitive={() => setCaseSensitive((p) => !p)}
          matchCount={matchCount}
          activeMatchIndex={activeMatchIdx}
          onNext={() =>
            setActiveMatchIdx((idx) => (matchCount > 0 ? (idx + 1) % matchCount : 0))
          }
          onPrev={() =>
            setActiveMatchIdx((idx) =>
              matchCount > 0 ? (idx - 1 + matchCount) % matchCount : 0
            )
          }
          onClose={() => setIsSearchOpen(false)}
        />
      )}

      {/* Reading Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-6 bg-[var(--bg-app)]"
        role="region"
        aria-label="DOCX document content"
        tabIndex={0}
      >
        <div
          className="mx-auto max-w-4xl fluent-card p-8 bg-[var(--bg-card)] text-[var(--text-primary)] leading-relaxed"
          style={{ fontSize: `${zoom}%` }}
        >
          {isEmpty ? (
            <p className="text-xs text-[var(--text-tertiary)] italic">
              This DOCX document is empty.
            </p>
          ) : (
            <div
              ref={contentRef}
              onClick={handleContentClick}
              className="select-text space-y-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-5 [&_h1]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h4]:text-base [&_h4]:font-semibold [&_h5]:text-sm [&_h5]:font-semibold [&_h6]:text-xs [&_h6]:font-semibold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--accent-primary)] [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-[var(--text-secondary)] [&_pre]:p-3 [&_pre]:rounded [&_pre]:bg-[var(--bg-subtle)] [&_pre]:overflow-x-auto [&_code]:font-mono [&_code]:text-[0.9em] [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_th]:border [&_th]:border-[var(--border-subtle)] [&_th]:bg-[var(--bg-subtle)] [&_th]:p-2 [&_th]:text-left [&_td]:border [&_td]:border-[var(--border-subtle)] [&_td]:p-2 [&_a]:text-[var(--accent-primary)] [&_a]:underline [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded [&_img]:my-3"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default DocxReader;
