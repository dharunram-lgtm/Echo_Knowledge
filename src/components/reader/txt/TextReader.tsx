import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Hash, Loader2, Search, WrapText } from "lucide-react";
import { ReaderService, type ReadingPosition } from "@/services/reader/readerService";
import {
  decodeTextBytes,
  searchTextLines,
  splitTextLines,
  validateJumpLine,
  VIRTUALIZATION_THRESHOLD_LINES,
  type TextSearchMatch,
} from "./textUtils";
import { TextSearch } from "./TextSearch";

type ReadingWidth = "narrow" | "medium" | "wide";

interface TxtReaderPrefs {
  fontSize: number;
  lineHeight: number;
  readingWidth: ReadingWidth;
  wordWrap: boolean;
  showLineNumbers: boolean;
}

const PREFS_STORAGE_KEY = "echo_txt_reader_prefs";

const DEFAULT_PREFS: TxtReaderPrefs = {
  fontSize: 14,
  lineHeight: 1.65,
  readingWidth: "medium",
  wordWrap: true,
  showLineNumbers: true,
};

function loadPrefs(): TxtReaderPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      fontSize: typeof parsed.fontSize === "number" ? Math.min(24, Math.max(11, parsed.fontSize)) : DEFAULT_PREFS.fontSize,
      lineHeight: typeof parsed.lineHeight === "number" ? Math.min(2.2, Math.max(1.2, parsed.lineHeight)) : DEFAULT_PREFS.lineHeight,
      readingWidth: parsed.readingWidth === "narrow" || parsed.readingWidth === "medium" || parsed.readingWidth === "wide" ? parsed.readingWidth : DEFAULT_PREFS.readingWidth,
      wordWrap: typeof parsed.wordWrap === "boolean" ? parsed.wordWrap : DEFAULT_PREFS.wordWrap,
      showLineNumbers: typeof parsed.showLineNumbers === "boolean" ? parsed.showLineNumbers : DEFAULT_PREFS.showLineNumbers,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

interface TextReaderProps {
  documentId: string;
  initialPosition: ReadingPosition | null;
  onStatusDetailChange?: (detail: string) => void;
}

export const TextReader: React.FC<TextReaderProps> = ({
  documentId,
  initialPosition,
  onStatusDetailChange,
}) => {
  const [lines, setLines] = useState<string[]>([]);
  const [encoding, setEncoding] = useState<string>("UTF-8");
  const [hasReplacementChars, setHasReplacementChars] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<TxtReaderPrefs>(loadPrefs);

  // Search state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Jump-to-line state
  const [jumpInput, setJumpInput] = useState("");
  const [jumpError, setJumpError] = useState<string | null>(null);
  const [currentTopLine, setCurrentTopLine] = useState(1);

  // Windowed virtualization state
  const [scrollTopState, setScrollTopState] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestScrollTopRef = useRef<number>(0);
  const isReadyForSessionRef = useRef<boolean>(false);
  const activeDocIdRef = useRef<string>(documentId);

  // Persist prefs locally
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  const persistPosition = useCallback((docId: string, scrollTop: number) => {
    if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
    ReaderService.saveReadingPosition(docId, {
      version: 1,
      format: "txt",
      scrollTop,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }, []);

  // Load raw document bytes
  useEffect(() => {
    let cancelled = false;
    activeDocIdRef.current = documentId;
    isReadyForSessionRef.current = false;
    setLoadState("loading");
    setErrorMsg(null);
    setLines([]);
    setSearchQuery("");
    setActiveMatchIdx(0);
    setIsSearchOpen(false);
    setJumpInput("");
    setJumpError(null);

    ReaderService.readDocumentBytes(documentId)
      .then((bytes) => {
        if (cancelled) return;
        const decoded = decodeTextBytes(bytes);
        const parsedLines = splitTextLines(decoded.text);
        setLines(parsedLines);
        setEncoding(decoded.encoding);
        setHasReplacementChars(decoded.hasReplacementChars);
        setLoadState("ready");
        isReadyForSessionRef.current = true;
        onStatusDetailChange?.(`${parsedLines.length.toLocaleString()} lines • ${decoded.encoding}`);

        requestAnimationFrame(() => {
          if (cancelled || !scrollContainerRef.current) return;
          const targetTop = initialPosition?.scrollTop ?? 0;
          if (targetTop > 0) {
            scrollContainerRef.current.scrollTop = targetTop;
            latestScrollTopRef.current = targetTop;
            setScrollTopState(targetTop);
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
  }, [documentId, initialPosition, onStatusDetailChange, persistPosition]);

  // ResizeObserver for viewport height
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight || 600);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height || 600);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loadState]);

  // Search matches across full document
  const matches = useMemo(
    () => searchTextLines(lines, searchQuery, caseSensitive),
    [lines, searchQuery, caseSensitive]
  );

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery, caseSensitive]);

  const rowHeightPx = Math.round(prefs.fontSize * prefs.lineHeight);
  const isVirtualized = lines.length > VIRTUALIZATION_THRESHOLD_LINES;

  const scrollToLine = useCallback(
    (oneBasedLine: number) => {
      const container = scrollContainerRef.current;
      if (!container || lines.length === 0) return;
      const clamped = Math.max(1, Math.min(lines.length, oneBasedLine));
      const targetTop = Math.max(0, (clamped - 1) * rowHeightPx - container.clientHeight * 0.25);
      container.scrollTop = targetTop;
      latestScrollTopRef.current = targetTop;
      setScrollTopState(targetTop);
      setCurrentTopLine(clamped);
    },
    [lines.length, rowHeightPx]
  );

  // Scroll to active search match when navigating
  useEffect(() => {
    if (matches.length === 0) return;
    const match = matches[activeMatchIdx];
    if (match) {
      scrollToLine(match.lineIndex + 1);
    }
  }, [activeMatchIdx, matches, scrollToLine]);

  // Keyboard shortcuts for TXT reader (Ctrl+F, Ctrl+Home/End)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        setIsSearchOpen(true);
        return;
      }
      if (e.ctrlKey && e.key === "Home") {
        e.preventDefault();
        scrollToLine(1);
        return;
      }
      if (e.ctrlKey && e.key === "End") {
        e.preventDefault();
        scrollToLine(lines.length);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [lines.length, scrollToLine]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    latestScrollTopRef.current = top;
    if (isVirtualized) {
      setScrollTopState(top);
    }
    const approxLine = Math.max(1, Math.min(lines.length || 1, Math.floor(top / rowHeightPx) + 1));
    setCurrentTopLine(approxLine);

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

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = validateJumpLine(jumpInput, lines.length);
    if (target === null) {
      setJumpError(lines.length === 0 ? "Document is empty" : `Enter 1–${lines.length}`);
      return;
    }
    setJumpError(null);
    scrollToLine(target);
  };

  // Compute visible window for virtualization
  const OVERSCAN = 30;
  const startIdx = isVirtualized
    ? Math.max(0, Math.floor(scrollTopState / rowHeightPx) - OVERSCAN)
    : 0;
  const visibleCount = isVirtualized
    ? Math.ceil(viewportHeight / rowHeightPx) + OVERSCAN * 2
    : lines.length;
  const endIdx = isVirtualized ? Math.min(lines.length, startIdx + visibleCount) : lines.length;
  const topSpacerPx = isVirtualized ? startIdx * rowHeightPx : 0;
  const bottomSpacerPx = isVirtualized ? Math.max(0, (lines.length - endIdx) * rowHeightPx) : 0;

  // Group matches by visible lineIndex so we only highlight visible lines
  const visibleMatchesByLine = useMemo(() => {
    const map = new Map<number, { match: TextSearchMatch; globalIndex: number }[]>();
    if (matches.length === 0) return map;
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      if (m.lineIndex >= startIdx && m.lineIndex < endIdx) {
        const list = map.get(m.lineIndex) ?? [];
        list.push({ match: m, globalIndex: i });
        map.set(m.lineIndex, list);
      }
    }
    return map;
  }, [matches, startIdx, endIdx]);

  const widthClass =
    prefs.readingWidth === "narrow"
      ? "max-w-2xl"
      : prefs.readingWidth === "wide"
        ? "max-w-6xl"
        : "max-w-4xl";

  if (loadState === "loading") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        <p className="text-xs">Loading text document…</p>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="fluent-card max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-[var(--status-danger)] mx-auto" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Failed to load TXT file</h2>
          <p className="text-xs text-[var(--text-secondary)]">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* TXT Controls Bar */}
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {/* Font size */}
          <div className="flex items-center gap-1 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-[var(--radius-sm)] px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(11, p.fontSize - 1) }))}
              className="px-1.5 py-0.5 hover:bg-[var(--bg-active)] rounded cursor-pointer"
              aria-label="Decrease font size"
            >
              A-
            </button>
            <span className="font-mono text-[11px] min-w-[34px] text-center">{prefs.fontSize}px</span>
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(24, p.fontSize + 1) }))}
              className="px-1.5 py-0.5 hover:bg-[var(--bg-active)] rounded cursor-pointer"
              aria-label="Increase font size"
            >
              A+
            </button>
          </div>

          {/* Line height */}
          <select
            value={prefs.lineHeight}
            onChange={(e) => setPrefs((p) => ({ ...p, lineHeight: Number(e.target.value) }))}
            className="fluent-input py-0.5 px-2 text-[11px]"
            aria-label="Line spacing"
            title="Line spacing"
          >
            <option value={1.4}>Compact (1.4)</option>
            <option value={1.65}>Comfortable (1.65)</option>
            <option value={1.9}>Relaxed (1.9)</option>
          </select>

          {/* Reading width */}
          <div className="flex items-center gap-0.5 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-[var(--radius-sm)] p-0.5">
            {(["narrow", "medium", "wide"] as ReadingWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, readingWidth: w }))}
                className={`px-2 py-0.5 rounded text-[11px] capitalize cursor-pointer ${
                  prefs.readingWidth === w
                    ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
                }`}
              >
                {w}
              </button>
            ))}
          </div>

          {/* Wrap & Line Numbers */}
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))}
            aria-pressed={prefs.wordWrap}
            className={`fluent-button py-0.5 px-2 text-[11px] ${prefs.wordWrap ? "fluent-button-primary" : ""}`}
            title="Toggle word wrap"
          >
            <WrapText className="w-3.5 h-3.5" />
            <span>Wrap</span>
          </button>

          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, showLineNumbers: !p.showLineNumbers }))}
            aria-pressed={prefs.showLineNumbers}
            className={`fluent-button py-0.5 px-2 text-[11px] ${prefs.showLineNumbers ? "fluent-button-primary" : ""}`}
            title="Toggle line numbers"
          >
            <Hash className="w-3.5 h-3.5" />
            <span>Lines</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* Jump to line */}
          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
            <input
              type="text"
              inputMode="numeric"
              value={jumpInput}
              onChange={(e) => {
                setJumpInput(e.target.value);
                setJumpError(null);
              }}
              placeholder={`Line 1–${Math.max(1, lines.length)}`}
              className="fluent-input w-24 py-0.5 px-2 text-[11px] font-mono"
              aria-label="Jump to line number"
            />
            <button type="submit" className="fluent-button py-0.5 px-2 text-[11px]">
              Go
            </button>
            {jumpError && (
              <span className="text-[10px] text-[var(--status-danger)]">{jumpError}</span>
            )}
          </form>

          <span className="text-[11px] text-[var(--text-tertiary)] font-mono hidden md:inline">
            Ln {currentTopLine}/{Math.max(1, lines.length)}
          </span>

          <button
            type="button"
            onClick={() => setIsSearchOpen((prev) => !prev)}
            className={`fluent-button py-0.5 px-2 text-[11px] ${isSearchOpen ? "fluent-button-primary" : ""}`}
            title="Find in document (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Find</span>
          </button>
        </div>
      </div>

      {hasReplacementChars && (
        <div className="px-4 py-1.5 bg-[var(--status-warning)]/10 border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
          Decoded as {encoding}. Some characters could not be mapped cleanly and are shown as replacement symbols.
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
          onNext={() =>
            setActiveMatchIdx((idx) => (matches.length > 0 ? (idx + 1) % matches.length : 0))
          }
          onPrev={() =>
            setActiveMatchIdx((idx) =>
              matches.length > 0 ? (idx - 1 + matches.length) % matches.length : 0
            )
          }
          onClose={() => setIsSearchOpen(false)}
        />
      )}

      {/* Main Reading Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-auto p-6 bg-[var(--bg-app)]"
        role="region"
        aria-label="Plain text document content"
        tabIndex={0}
      >
        <div className={`mx-auto ${widthClass} fluent-card p-6 bg-[var(--bg-card)]`}>
          {lines.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] italic">
              This text document is empty.
            </p>
          ) : (
            <div
              className="font-mono select-text"
              style={{
                fontSize: `${prefs.fontSize}px`,
                lineHeight: prefs.lineHeight,
              }}
            >
              {topSpacerPx > 0 && <div style={{ height: `${topSpacerPx}px` }} aria-hidden="true" />}
              {lines.slice(startIdx, endIdx).map((lineText, offset) => {
                const lineIdx = startIdx + offset;
                const lineMatches = visibleMatchesByLine.get(lineIdx);
                return (
                  <div
                    key={lineIdx}
                    className={`flex items-start ${
                      prefs.wordWrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"
                    }`}
                  >
                    {prefs.showLineNumbers && (
                      <span
                        className="select-none text-right pr-4 text-[var(--text-tertiary)] shrink-0 font-mono opacity-60"
                        style={{ minWidth: "3.2rem" }}
                        aria-hidden="true"
                      >
                        {lineIdx + 1}
                      </span>
                    )}
                    <span className="flex-1 min-w-0 text-[var(--text-primary)]">
                      {!lineMatches || lineMatches.length === 0
                        ? lineText || "\u00A0"
                        : renderHighlightedLine(lineText, lineMatches, activeMatchIdx)}
                    </span>
                  </div>
                );
              })}
              {bottomSpacerPx > 0 && <div style={{ height: `${bottomSpacerPx}px` }} aria-hidden="true" />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function renderHighlightedLine(
  lineText: string,
  lineMatches: { match: TextSearchMatch; globalIndex: number }[],
  activeMatchIdx: number
): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (const { match, globalIndex } of lineMatches) {
    if (match.startCol > cursor) {
      parts.push(lineText.slice(cursor, match.startCol));
    }
    const isActive = globalIndex === activeMatchIdx;
    parts.push(
      <mark
        key={`${match.lineIndex}-${match.startCol}`}
        className={
          isActive
            ? "bg-[var(--accent-primary)] text-white rounded-xs px-0.5"
            : "bg-[var(--status-warning)]/35 text-[var(--text-primary)] rounded-xs"
        }
      >
        {lineText.slice(match.startCol, match.endCol)}
      </mark>
    );
    cursor = match.endCol;
  }

  if (cursor < lineText.length) {
    parts.push(lineText.slice(cursor));
  }
  return parts;
}
