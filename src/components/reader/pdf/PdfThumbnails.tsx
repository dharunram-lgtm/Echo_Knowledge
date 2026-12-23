import React, { useEffect, useRef, useState } from "react";
import type * as pdfjsLib from "pdfjs-dist";

interface PdfThumbnailsProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  numPages: number;
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
}

const ThumbnailItem: React.FC<{
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  isActive: boolean;
  onSelect: () => void;
}> = ({ pdfDoc, pageNumber, isActive, onSelect }) => {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
          }
        }
      },
      { rootMargin: "150px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const viewport = page.getViewport({ scale: 0.2 });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvasContext: ctx, canvas, viewport });
        return renderTask.promise;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {}
    };
  }, [isVisible, pdfDoc, pageNumber]);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onSelect}
      className={`w-full flex flex-col items-center gap-1.5 p-2 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
        isActive
          ? "border-[var(--accent-primary)] bg-[var(--accent-subtle)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-active)]"
      }`}
      aria-label={`Go to page ${pageNumber}`}
      aria-current={isActive ? "page" : undefined}
    >
      <div className="bg-white shadow-xs overflow-hidden min-h-[80px] flex items-center justify-center">
        <canvas ref={canvasRef} className="block max-w-full" />
      </div>
      <span className="text-[11px] font-mono text-[var(--text-secondary)]">
        Page {pageNumber}
      </span>
    </button>
  );
};

export const PdfThumbnails: React.FC<PdfThumbnailsProps> = ({
  pdfDoc,
  numPages,
  currentPage,
  onSelectPage,
}) => {
  return (
    <aside
      className="w-44 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] overflow-y-auto p-3 space-y-2.5"
      aria-label="PDF page thumbnails"
    >
      {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
        <ThumbnailItem
          key={pageNum}
          pdfDoc={pdfDoc}
          pageNumber={pageNum}
          isActive={pageNum === currentPage}
          onSelect={() => onSelectPage(pageNum)}
        />
      ))}
    </aside>
  );
};
