export interface DecodedTextResult {
  text: string;
  encoding: string;
  hasReplacementChars: boolean;
}

export interface TextSearchMatch {
  lineIndex: number;
  startCol: number;
  endCol: number;
}

export const VIRTUALIZATION_THRESHOLD_LINES = 500;

/**
 * Decodes raw document bytes into text, supporting UTF-8 BOM, UTF-16 LE/BE BOM,
 * strict UTF-8, and graceful fallback to Windows-1252 / lossy UTF-8.
 */
export function decodeTextBytes(bytes: Uint8Array): DecodedTextResult {
  if (bytes.length === 0) {
    return { text: "", encoding: "UTF-8", hasReplacementChars: false };
  }

  // UTF-8 BOM: EF BB BF
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(3));
    return {
      text,
      encoding: "UTF-8 (BOM)",
      hasReplacementChars: text.includes("\uFFFD"),
    };
  }

  // UTF-16 LE BOM: FF FE
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = new TextDecoder("utf-16le", { fatal: false }).decode(bytes.subarray(2));
    return {
      text,
      encoding: "UTF-16 LE",
      hasReplacementChars: text.includes("\uFFFD"),
    };
  }

  // UTF-16 BE BOM: FE FF
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = new TextDecoder("utf-16be", { fatal: false }).decode(bytes.subarray(2));
    return {
      text,
      encoding: "UTF-16 BE",
      hasReplacementChars: text.includes("\uFFFD"),
    };
  }

  // Try strict UTF-8 first
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text, encoding: "UTF-8", hasReplacementChars: false };
  } catch {
    // Fallback to Windows-1252 (native in Chromium/WebView2)
    try {
      const text = new TextDecoder("windows-1252", { fatal: false }).decode(bytes);
      return {
        text,
        encoding: "Windows-1252 (fallback)",
        hasReplacementChars: text.includes("\uFFFD"),
      };
    } catch {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      return {
        text,
        encoding: "UTF-8 (lossy)",
        hasReplacementChars: text.includes("\uFFFD"),
      };
    }
  }
}

/**
 * Splits text into lines while preserving empty trailing lines accurately.
 */
export function splitTextLines(text: string): string[] {
  if (text.length === 0) return [];
  return text.split(/\r\n|\n|\r/);
}

/**
 * Searches all lines in the document for a query string.
 */
export function searchTextLines(
  lines: string[],
  query: string,
  caseSensitive = false
): TextSearchMatch[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const needleLen = needle.length;
  if (needleLen === 0) return [];

  const matches: TextSearchMatch[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const haystack = caseSensitive ? line : line.toLowerCase();
    let searchFrom = 0;
    while (searchFrom <= haystack.length - needleLen) {
      const idx = haystack.indexOf(needle, searchFrom);
      if (idx === -1) break;
      matches.push({
        lineIndex,
        startCol: idx,
        endCol: idx + needleLen,
      });
      searchFrom = idx + needleLen;
    }
  }
  return matches;
}

/**
 * Validates a 1-based target line number against total line count.
 */
export function validateJumpLine(rawInput: string, totalLines: number): number | null {
  if (totalLines <= 0) return null;
  const trimmed = rawInput.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > totalLines) return null;
  return parsed;
}
