export interface MarkdownHeading {
  level: number;
  text: string;
  id: string;
}

/**
 * Sanitizes URLs for links and images.
 * Allows only http:, https:, mailto:, and in-page # anchors.
 */
export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject control characters, embedded whitespace tricks, and protocol-relative URLs
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }

  // Reject HTML entity obfuscation in scheme/URL
  if (/&#x?[0-9a-f]+;/i.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith("#")) {
    return trimmed.length > 1 ? trimmed : null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
    return null;
  } catch {
    // Reject relative paths and malformed URIs to prevent local filesystem exposure
    return null;
  }
}

/**
 * Splits a Markdown table row while respecting escaped pipes (`\|`).
 */
export function splitTableRow(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (trimmed[i] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Generates a unique, stable slug ID for a heading, deduplicating repeats.
 */
export function createHeadingSlugger(): (text: string) => string {
  const counts = new Map<string, number>();
  return (rawText: string) => {
    const base =
      rawText
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-") || "section";
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  };
}

/**
 * Extracts H1–H6 headings from Markdown source, ignoring fenced code blocks.
 */
export function extractMarkdownHeadings(markdown: string): MarkdownHeading[] {
  const lines = markdown.split(/\r\n|\n|\r/);
  const headings: MarkdownHeading[] = [];
  const nextSlug = createHeadingSlugger();
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^(#{1,6})\s*(.*)$/.exec(trimmed);
    if (match) {
      const level = match[1].length;
      const text = match[2].replace(/\s+#+\s*$/, "").trim() || "Untitled Section";
      headings.push({
        level,
        text,
        id: nextSlug(text),
      });
    }
  }

  return headings;
}
