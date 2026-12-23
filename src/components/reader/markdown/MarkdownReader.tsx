import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Code, Eye, Loader2, Search } from "lucide-react";
import { ReaderService, type ReadingPosition } from "@/services/reader/readerService";
import { decodeTextBytes } from "../txt/textUtils";
import { TextSearch } from "../txt/TextSearch";
import { extractMarkdownHeadings, type MarkdownHeading } from "./markdownUtils";
import { MarkdownRenderer } from "./MarkdownRenderer";

function clearMarkdownHighlights(root: HTMLElement) {
  const marks = root.querySelectorAll("mark[data-md-match='true']");
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
    parent.normalize();
  });
}

function applyMarkdownHighlights(
  root: HTMLElement,
  query: string,
  caseSensitive: boolean
): HTMLElement[] {
  clearMarkdownHighlights(root);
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
      mark.dataset.mdMatch = "true";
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

interface MarkdownReaderProps {
  documentId: string;
  initialPosition: ReadingPosition | null;
  onHeadingsExtracted?: (headings: MarkdownHeading[]) => void;
  onActiveHeadingChange?: (id: string | null) => void;
  scrollToHeadingId?: string | null;
  onStatusDetailChange?: (detail: string) => void;
}

export const MarkdownReader: React.FC<MarkdownReaderProps> = ({
  documentId,
  initialPosition,
  onHeadingsExtracted,
  onActiveHeadingChange,
  scrollToHeadingId,
  onStatusDetailChange,
}) => {
  const [markdown, setMarkdown] = useState<string>("");
  const [mode, setMode] = useState<"rendered" | "raw">("rendered");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
  const isReadyForSessionRef = useRef<boolean>(false);
  const activeDocIdRef = useRef<string>(documentId);

  const persistPosition = useCallback((docId: string, scrollTop: number) => {
    if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
    ReaderService.saveReadingPosition(docId, {
      version: 1,
      format: "markdown",
      scrollTop,
      updatedAt: new Date().toISOString(),
    }).catch(() => { });
  }, []);

  useEffect(() => {
    let cancelled = false;
    activeDocIdRef.current = documentId;
    isReadyForSessionRef.current = false;
    setLoadState("loading");
    setErrorMsg(null);
    setMarkdown("");
    setSearchQuery("");
    setMatchCount(0);
    setActiveMatchIdx(0);
    setIsSearchOpen(false);
    matchElementsRef.current = [];

    ReaderService.readDocumentBytes(documentId)
      .then((bytes) => {
        if (cancelled) return;
        const decoded = decodeTextBytes(bytes);
        setMarkdown(decoded.text);
        setLoadState("ready");
        isReadyForSessionRef.current = true;
        const headings = extractMarkdownHeadings(decoded.text);
        onHeadingsExtracted?.(headings);
        onStatusDetailChange?.(`${headings.length} headings • ${decoded.encoding}`);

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
        setErrorMsg(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (isReadyForSessionRef.current) {
        persistPosition(documentId, latestScrollTopRef.current);
      }
      isReadyForSessionRef.current = false;
    };
  }, [documentId, initialPosition, onHeadingsExtracted, onStatusDetailChange, persistPosition]);

  // Scroll to heading when requested from outline
  const scrollToHeading = useCallback(
    (id: string) => {
      if (mode !== "rendered") {
        setMode("rendered");
      }
      requestAnimationFrame(() => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const el = container.querySelector(`[data-md-heading="${CSS.escape(id)}"]`);
        if (el instanceof HTMLElement) {
          const prefersReduced =
            typeof window !== "undefined" &&
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
          onActiveHeadingChange?.(id);
        }
      });
    },
    [mode, onActiveHeadingChange]
  );

  useEffect(() => {
    if (scrollToHeadingId) {
      scrollToHeading(scrollToHeadingId);
    }
  }, [scrollToHeadingId, scrollToHeading]);

  // Apply safe DOM text-node highlights matching the visible rendered or raw Markdown content
  useEffect(() => {
    const root = contentRef.current;
    if (!root || loadState !== "ready") return;

    if (!isSearchOpen || !searchQuery) {
      clearMarkdownHighlights(root);
      matchElementsRef.current = [];
      setMatchCount(0);
      setActiveMatchIdx(0);
      return;
    }

    const marks = applyMarkdownHighlights(root, searchQuery, caseSensitive);
    matchElementsRef.current = marks;
    setMatchCount(marks.length);
    setActiveMatchIdx(0);
  }, [markdown, mode, isSearchOpen, searchQuery, caseSensitive, loadState]);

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

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    latestScrollTopRef.current = top;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    const docIdForTimer = activeDocIdRef.current;
    saveTimerRef.current = window.setTimeout(() => {
      if (isReadyForSessionRef.current && activeDocIdRef.current === docIdForTimer) {
        persistPosition(docIdForTimer, top);
      }
    }, 400);
  };

  const handleToggleMode = (nextMode: "rendered" | "raw") => {
    if (nextMode === mode) return;
    const savedTop = scrollContainerRef.current?.scrollTop ?? latestScrollTopRef.current;
    setMode(nextMode);
    requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = savedTop;
      }
    });
  };

  if (loadState === "loading") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        <p className="text-xs">Loading Markdown document…</p>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="fluent-card max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-[var(--status-danger)] mx-auto" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Failed to load Markdown file
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Mode & Search Bar */}
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-1 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-[var(--radius-sm)] p-0.5">
          <button
            type="button"
            onClick={() => handleToggleMode("rendered")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] cursor-pointer ${mode === "rendered"
                ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-semibold"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
              }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Rendered</span>
          </button>
          <button
            type="button"
            onClick={() => handleToggleMode("raw")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] cursor-pointer ${mode === "raw"
                ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-semibold"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
              }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>Raw Source</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setIsSearchOpen((prev) => !prev)}
          className={`fluent-button py-1 px-2.5 text-[11px] ${isSearchOpen ? "fluent-button-primary" : ""}`}
          title="Find in Markdown source (Ctrl+F)"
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
          onClose={() => {
            setIsSearchOpen(false);
          }}
        />
      )}

      {/* Reading Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-6 bg-[var(--bg-app)]"
        role="region"
        aria-label="Markdown document content"
        tabIndex={0}
      >
        <div ref={contentRef} className="mx-auto max-w-4xl fluent-card p-8 bg-[var(--bg-card)]">
          {markdown.trim().length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] italic">
              This Markdown document is empty.
            </p>
          ) : mode === "rendered" ? (
            <MarkdownRenderer markdown={markdown} onNavigateAnchor={scrollToHeading} />
          ) : (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--text-primary)] select-text">
              {markdown}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
