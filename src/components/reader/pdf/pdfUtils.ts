export type PdfFitMode = "custom" | "width" | "page";

export const MIN_PDF_ZOOM = 25;
export const MAX_PDF_ZOOM = 300;
export const PDF_ZOOM_STEP = 25;

export interface PdfSearchMatch {
  pageNumber: number;
  matchIndexOnPage: number;
  snippet: string;
}

export function clampPdfZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 100;
  return Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, Math.round(zoom)));
}

export function clampPdfPage(page: number, totalPages: number): number {
  if (totalPages <= 0) return 1;
  if (!Number.isFinite(page)) return 1;
  return Math.min(totalPages, Math.max(1, Math.floor(page)));
}

export function computeFitScale(
  mode: PdfFitMode,
  customZoomPercent: number,
  pageWidthPts: number,
  pageHeightPts: number,
  containerWidthPx: number,
  containerHeightPx: number
): number {
  if (mode === "width" && pageWidthPts > 0 && containerWidthPx > 0) {
    const availW = Math.max(200, containerWidthPx - 48);
    return Math.min(3.0, Math.max(0.25, availW / pageWidthPts));
  }
  if (mode === "page" && pageWidthPts > 0 && pageHeightPts > 0 && containerWidthPx > 0 && containerHeightPx > 0) {
    const availW = Math.max(200, containerWidthPx - 48);
    const availH = Math.max(200, containerHeightPx - 48);
    return Math.min(3.0, Math.max(0.25, Math.min(availW / pageWidthPts, availH / pageHeightPts)));
  }
  return clampPdfZoom(customZoomPercent) / 100;
}

export function searchPageTexts(
  pageTexts: { pageNumber: number; text: string }[],
  query: string,
  caseSensitive = false
): PdfSearchMatch[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return [];

  const matches: PdfSearchMatch[] = [];
  for (const { pageNumber, text } of pageTexts) {
    const haystack = caseSensitive ? text : text.toLowerCase();
    let idx = 0;
    let matchIndexOnPage = 0;
    while (idx <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, idx);
      if (found === -1) break;
      const start = Math.max(0, found - 20);
      const end = Math.min(text.length, found + needle.length + 20);
      matches.push({
        pageNumber,
        matchIndexOnPage,
        snippet: text.slice(start, end),
      });
      matchIndexOnPage++;
      idx = found + needle.length;
    }
  }
  return matches;
}
