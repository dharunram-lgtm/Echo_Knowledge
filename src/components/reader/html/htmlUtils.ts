import DOMPurify from "dompurify";

/** Maximum raw HTML document byte size before decoding/parsing (20 MB). */
export const MAX_HTML_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Post-parse structural limits to supplement the raw byte cap. */
export const MAX_HTML_DOM_ELEMENTS = 50_000;
export const MAX_HTML_DOM_DEPTH = 150;

/** Embedded raster image limits. */
export const ALLOWED_HTML_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
]);
export const MAX_HTML_EMBEDDED_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_HTML_EMBEDDED_IMAGES = 100;
export const MAX_HTML_TOTAL_IMAGE_BYTES = 25 * 1024 * 1024;

export const MIN_HTML_ZOOM = 50;
export const MAX_HTML_ZOOM = 250;
export const DEFAULT_HTML_ZOOM = 100;
export const HTML_ZOOM_STEP = 10;

export interface HtmlProcessResult {
  html: string;
  title: string | null;
  encoding: string;
  isEmpty: boolean;
  headingCount: number;
  wordCount: number;
  blockedImageCount: number;
}

const ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "article",
  "section",
  "header",
  "footer",
  "nav",
  "main",
  "aside",
  "figure",
  "figcaption",
  "div",
  "span",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "sub",
  "sup",
  "mark",
  "small",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "blockquote",
  "pre",
  "code",
  "a",
  "img",
];

const ALLOWED_ATTR = [
  "href",
  "src",
  "alt",
  "title",
  "colspan",
  "rowspan",
  "id",
  "target",
  "rel",
];

const FORBID_TAGS = [
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "svg",
  "math",
  "style",
  "link",
  "meta",
  "base",
  "noscript",
];

const FORBID_ATTR = [
  "style",
  "onerror",
  "onload",
  "onclick",
  "onmouseover",
  "onfocus",
  "onblur",
  "srcdoc",
  "formaction",
];

export function clampHtmlZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_HTML_ZOOM;
  return Math.max(MIN_HTML_ZOOM, Math.min(MAX_HTML_ZOOM, Math.round(zoom)));
}

/**
 * Checks raw ASCII prefix bytes for an HTML `<meta charset="...">` or
 * `<meta http-equiv="Content-Type" content="...; charset=...">` declaration.
 */
export function detectMetaCharset(bytes: Uint8Array): string | null {
  const sampleLen = Math.min(bytes.byteLength, 4096);
  let ascii = "";
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : " ";
  }

  const direct = /<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9._-]+)["']?/i.exec(ascii);
  if (direct?.[1]) return direct[1].toLowerCase();

  const equiv = /content\s*=\s*["'][^"']*charset\s*=\s*([a-zA-Z0-9._-]+)[^"']*["']/i.exec(ascii);
  if (equiv?.[1]) return equiv[1].toLowerCase();

  return null;
}

function decodeUtfBytes(bytes: Uint8Array): { text: string; encoding: string } {
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8-bom" };
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "utf-16le" };
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "utf-16be" };
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes), encoding: "utf-8" };
}

/**
 * Decodes HTML bytes with UTF-8/UTF-16 BOM handling and safe fallback support
 * for legacy meta-declared charsets via TextDecoder.
 */
export function decodeHtmlBytes(bytes: Uint8Array): { text: string; encoding: string } {
  if (
    (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    (bytes.byteLength >= 2 &&
      ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)))
  ) {
    return decodeUtfBytes(bytes);
  }

  const metaCharset = detectMetaCharset(bytes);
  if (metaCharset && metaCharset !== "utf-8" && metaCharset !== "utf8") {
    try {
      const decoder = new TextDecoder(metaCharset, { fatal: false });
      return { text: decoder.decode(bytes), encoding: metaCharset };
    } catch {
      // Unsupported charset — fall back to UTF-8
    }
  }

  return decodeUtfBytes(bytes);
}

/**
 * Validates hyperlinks for local HTML content.
 * Allows only http:, https:, mailto:, and in-page # anchors.
 */
export function isSafeHtmlHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/[\u0000-\u001F\u007F\s]/.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }

  if (/&#x?[0-9a-f]+;/i.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith("#")) {
    return trimmed.length > 1 ? trimmed : null;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, "");
  if (clean.length === 0) return 0;
  let padding = 0;
  if (clean.endsWith("==")) padding = 2;
  else if (clean.endsWith("=")) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

export function hasMatchingImageSignature(bytes: Uint8Array, mime: string): boolean {
  const m = mime.toLowerCase();
  if (m === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (m === "image/jpeg" || m === "image/jpg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (m === "image/gif") {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }
  if (m === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

function decodeBase64Prefix(base64: string, maxBytes = 16): Uint8Array | null {
  try {
    const clean = base64.replace(/\s+/g, "");
    const charsNeeded = Math.ceil(maxBytes / 3) * 4;
    const slice = clean.slice(0, Math.min(clean.length, charsNeeded));
    const bin = atob(slice);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function validateEmbeddedImageSrc(rawSrc: string): { valid: boolean; decodedBytes: number } {
  const trimmed = rawSrc.trim();
  if (!trimmed) return { valid: false, decodedBytes: 0 };

  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return { valid: false, decodedBytes: 0 };

  const mime = match[1].toLowerCase();
  if (!ALLOWED_HTML_IMAGE_MIMES.has(mime)) return { valid: false, decodedBytes: 0 };

  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data || base64Data.length % 4 !== 0) return { valid: false, decodedBytes: 0 };

  const decodedBytes = estimateBase64Bytes(base64Data);
  if (decodedBytes <= 0 || decodedBytes > MAX_HTML_EMBEDDED_IMAGE_BYTES) {
    return { valid: false, decodedBytes: 0 };
  }

  const prefix = decodeBase64Prefix(base64Data, 16);
  if (!prefix || !hasMatchingImageSignature(prefix, mime)) {
    return { valid: false, decodedBytes: 0 };
  }

  return { valid: true, decodedBytes };
}

/**
 * Checks DOM element count and nesting depth after parsing.
 * Supplements (does not replace) the raw 20 MB input byte cap.
 */
export function validateDomComplexity(
  root: Element,
  maxElements = MAX_HTML_DOM_ELEMENTS,
  maxDepth = MAX_HTML_DOM_DEPTH
): void {
  let elementCount = 0;
  const stack: Array<{ el: Element; depth: number }> = [{ el: root, depth: 0 }];

  while (stack.length > 0) {
    const item = stack.pop()!;
    elementCount += 1;
    if (elementCount > maxElements) {
      throw new Error(
        `HTML document exceeds the maximum allowed element count (${maxElements}).`
      );
    }
    if (item.depth > maxDepth) {
      throw new Error(
        `HTML document exceeds the maximum allowed nesting depth (${maxDepth}).`
      );
    }
    const children = item.el.children;
    for (let i = 0; i < children.length; i++) {
      stack.push({ el: children[i], depth: item.depth + 1 });
    }
  }
}

/**
 * Extracts readable body HTML and optional `<title>` text without executing scripts.
 * Prefers DOMParser when available to avoid regex edge cases (e.g., `</body>` inside `<script>`).
 */
export function extractTitleAndBody(
  rawHtml: string,
  ParserCtor?: typeof DOMParser
): { title: string | null; bodyHtml: string } {
  const Ctor = ParserCtor ?? (typeof DOMParser !== "undefined" ? DOMParser : undefined);
  if (Ctor) {
    const doc = new Ctor().parseFromString(rawHtml, "text/html");
    const title = doc.title?.replace(/\s+/g, " ").trim() || null;
    const bodyHtml = doc.body ? doc.body.innerHTML : rawHtml;
    return { title, bodyHtml };
  }

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
  const title = titleMatch?.[1]?.replace(/\s+/g, " ").trim() || null;

  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
  const bodyHtml = bodyMatch ? bodyMatch[1] : rawHtml;

  return { title, bodyHtml };
}

/**
 * Sanitizes untrusted HTML using DOMPurify with a strict allowlist,
 * validating every link href and embedded raster image src.
 */
export function sanitizeHtmlContent(
  rawHtml: string,
  purifier: typeof DOMPurify = DOMPurify
): { html: string; blockedImageCount: number } {
  let imageCount = 0;
  let totalImageBytes = 0;
  let blockedImageCount = 0;

  const hook = (node: Element) => {
    const tag = node.tagName.toLowerCase();

    if (tag === "a") {
      const href = node.getAttribute("href");
      if (href !== null) {
        const safeHref = isSafeHtmlHref(href);
        if (!safeHref) {
          node.removeAttribute("href");
          node.removeAttribute("target");
          node.removeAttribute("rel");
        } else {
          node.setAttribute("href", safeHref);
          if (safeHref.startsWith("#")) {
            node.removeAttribute("target");
            node.removeAttribute("rel");
          } else {
            node.setAttribute("target", "_blank");
            node.setAttribute("rel", "noopener noreferrer");
          }
        }
      }
    }

    if (tag === "img") {
      const src = node.getAttribute("src") ?? "";
      const check = validateEmbeddedImageSrc(src);
      if (
        !check.valid ||
        imageCount >= MAX_HTML_EMBEDDED_IMAGES ||
        totalImageBytes + check.decodedBytes > MAX_HTML_TOTAL_IMAGE_BYTES
      ) {
        blockedImageCount += 1;
        node.removeAttribute("src");
        node.setAttribute("alt", node.getAttribute("alt") || "[Blocked unsafe or oversized image]");
      } else {
        imageCount += 1;
        totalImageBytes += check.decodedBytes;
      }
    }
  };

  purifier.addHook("afterSanitizeAttributes", hook);
  try {
    const html = purifier.sanitize(rawHtml, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_TAGS,
      FORBID_ATTR,
      ALLOW_DATA_ATTR: false,
      RETURN_TRUSTED_TYPE: false,
    }) as string;
    return { html, blockedImageCount };
  } finally {
    purifier.removeHook("afterSanitizeAttributes");
  }
}

/**
 * Full HTML processing pipeline from raw read-only bytes to safe renderable HTML.
 */
export function processHtmlBytes(
  bytes: Uint8Array,
  purifier: typeof DOMPurify = DOMPurify
): HtmlProcessResult {
  if (!bytes || bytes.byteLength === 0) {
    throw new Error("This HTML file is empty (0 bytes).");
  }

  if (bytes.byteLength > MAX_HTML_DOCUMENT_BYTES) {
    throw new Error(
      `HTML document exceeds the ${MAX_HTML_DOCUMENT_BYTES / (1024 * 1024)} MB size limit.`
    );
  }

  const decoded = decodeHtmlBytes(bytes);
  const { title, bodyHtml } = extractTitleAndBody(decoded.text);
  const { html, blockedImageCount } = sanitizeHtmlContent(bodyHtml, purifier);

  // Post-parse DOM complexity guard in the active DOM environment
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const wrapper = doc.body.firstElementChild;
    if (wrapper) {
      validateDomComplexity(wrapper);
    }
  }

  const textOnly = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const hasImg = /<img\b[^>]*\bsrc="data:image\//i.test(html);
  const headingMatches = html.match(/<h[1-6]\b/gi);
  const wordCount = textOnly.length > 0 ? textOnly.split(/\s+/).length : 0;

  return {
    html,
    title,
    encoding: decoded.encoding,
    isEmpty: textOnly.length === 0 && !hasImg,
    headingCount: headingMatches ? headingMatches.length : 0,
    wordCount,
    blockedImageCount,
  };
}
