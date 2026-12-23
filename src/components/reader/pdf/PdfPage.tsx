import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";

interface PdfPageProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  searchQuery?: string;
  caseSensitive?: boolean;
  onPageError?: (pageNumber: number, message: string) => void;
}

export const PdfPage: React.FC<PdfPageProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  searchQuery,
  caseSensitive = false,
  onPageError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let textLayerInstance: pdfjsLib.TextLayer | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        setDimensions({ width: viewport.width, height: viewport.height });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
          transform,
        });

        await renderTask.promise;
        if (cancelled) return;

        // Render selectable text layer
        const textContainer = textLayerRef.current;
        if (textContainer) {
          textContainer.innerHTML = "";
          textContainer.style.width = `${viewport.width}px`;
          textContainer.style.height = `${viewport.height}px`;

          const textContent = await page.getTextContent();
          if (cancelled) return;

          textLayerInstance = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textContainer,
            viewport,
          });
          await textLayerInstance.render();

          if (!cancelled && searchQuery) {
            highlightTextLayerSpans(textContainer, searchQuery, caseSensitive);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.name === "RenderingCancelledException") return;
        onPageError?.(pageNumber, err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancel errors
      }
      try {
        textLayerInstance?.cancel();
      } catch {
        // Ignore cancel errors
      }
      if (textLayerRef.current) {
        textLayerRef.current.innerHTML = "";
      }
    };
  }, [pdfDoc, pageNumber, scale, searchQuery, caseSensitive, onPageError]);

  return (
    <div
      className="relative mx-auto shadow-md bg-white border border-[var(--border-subtle)] overflow-hidden"
      style={
        dimensions
          ? { width: `${dimensions.width}px`, height: `${dimensions.height}px` }
          : { width: "612px", height: "792px" }
      }
      data-pdf-page={pageNumber}
    >
      <canvas ref={canvasRef} className="block" />
      <div
        ref={textLayerRef}
        className="pdf-text-layer absolute inset-0 overflow-hidden leading-none select-text"
        style={{ color: "transparent" }}
      />
    </div>
  );
};

function highlightTextLayerSpans(
  container: HTMLElement,
  query: string,
  caseSensitive: boolean
) {
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return;
  const spans = container.querySelectorAll("span");
  spans.forEach((span) => {
    const text = span.textContent ?? "";
    const hay = caseSensitive ? text : text.toLowerCase();
    if (hay.includes(needle)) {
      span.style.backgroundColor = "rgba(255, 210, 0, 0.45)";
      span.style.borderRadius = "2px";
    }
  });
}
