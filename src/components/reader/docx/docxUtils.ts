import DOMPurify from "dompurify";
import JSZip from "jszip";
import mammoth from "mammoth";

export const ALLOWED_RASTER_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
]);

/** Maximum decoded size allowed for a single embedded DOCX image (5 MB). */
export const MAX_EMBEDDED_IMAGE_BYTES = 5 * 1024 * 1024;

/** Maximum number of embedded images converted per document. */
export const MAX_EMBEDDED_IMAGES = 100;

/** ZIP archive preflight limits to mitigate ZIP bombs before Mammoth decompression. */
export const MAX_DOCX_ZIP_ENTRIES = 1000;
export const MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_DOCX_XML_ENTRY_BYTES = 20 * 1024 * 1024;
export const MAX_DOCX_COMPRESSION_RATIO = 100;

export const MIN_DOCX_ZOOM = 50;
export const MAX_DOCX_ZOOM = 250;
export const DEFAULT_DOCX_ZOOM = 100;
export const DOCX_ZOOM_STEP = 10;

export interface DocxConversionResult {
  html: string;
  warnings: string[];
  isEmpty: boolean;
  headingCount: number;
  wordCount: number;
  blockedImageCount: number;
}

const ALLOWED_TAGS = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "br",
  "hr",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "sub",
  "sup",
  "span",
  "ul",
  "ol",
  "li",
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
  "object",
  "embed",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "style",
  "link",
  "meta",
  "base",
  "svg",
  "math",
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

export function clampDocxZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_DOCX_ZOOM;
  return Math.max(MIN_DOCX_ZOOM, Math.min(MAX_DOCX_ZOOM, Math.round(zoom)));
}

/**
 * Checks whether bytes begin with a standard ZIP signature (required for DOCX).
 */
export function hasZipSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x07 && bytes[3] === 0x08))
  );
}

/**
 * Validates hyperlinks for DOCX content.
 * Allows only http:, https:, mailto:, and in-page # anchors.
 * Blocks javascript:, file:, data:, vbscript:, protocol-relative //, and obfuscated URLs.
 */
export function isSafeDocxHref(rawUrl: string): string | null {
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

/**
 * Estimates the decoded byte length of a base64 string without allocating a buffer.
 */
export function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, "");
  if (clean.length === 0) return 0;
  let padding = 0;
  if (clean.endsWith("==")) padding = 2;
  else if (clean.endsWith("=")) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/**
 * Verifies actual raster image magic bytes match the declared MIME type.
 * Prevents spoofed MIME types (e.g., SVG or HTML declared as image/png).
 */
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

/**
 * Decodes only the first `maxBytes` of a base64 string for magic-byte sniffing
 * without allocating a full decoded buffer.
 */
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

/**
 * Validates an image src attribute.
 * Permits ONLY base64-encoded raster images in ALLOWED_RASTER_IMAGE_MIMES
 * within MAX_EMBEDDED_IMAGE_BYTES and with matching magic-byte signatures.
 * Blocks remote URLs, SVGs, spoofed MIME types, and malformed data URIs.
 */
export function isSafeEmbeddedImageSrc(rawSrc: string): boolean {
  const trimmed = rawSrc.trim();
  if (!trimmed) return false;

  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return false;

  const mime = match[1].toLowerCase();
  if (!ALLOWED_RASTER_IMAGE_MIMES.has(mime)) return false;

  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data || base64Data.length % 4 !== 0) return false;

  const decodedBytes = estimateBase64Bytes(base64Data);
  if (decodedBytes <= 0 || decodedBytes > MAX_EMBEDDED_IMAGE_BYTES) return false;

  const prefix = decodeBase64Prefix(base64Data, 16);
  if (!prefix || !hasMatchingImageSignature(prefix, mime)) return false;

  return true;
}

/**
 * Sanitizes untrusted HTML generated by Mammoth using DOMPurify with a strict allowlist.
 * Also validates every link href and image src via a temporary DOMPurify hook.
 */
export function sanitizeDocxHtml(
  rawHtml: string,
  purifier: typeof DOMPurify = DOMPurify
): string {
  const hook = (node: Element) => {
    const tag = node.tagName.toLowerCase();

    if (tag === "a") {
      const href = node.getAttribute("href");
      if (href !== null) {
        const safeHref = isSafeDocxHref(href);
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
      if (!isSafeEmbeddedImageSrc(src)) {
        node.removeAttribute("src");
        node.setAttribute("alt", node.getAttribute("alt") || "[Blocked unsafe or oversized image]");
      }
    }
  };

  purifier.addHook("afterSanitizeAttributes", hook);
  try {
    return purifier.sanitize(rawHtml, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_TAGS,
      FORBID_ATTR,
      ALLOW_DATA_ATTR: false,
      RETURN_TRUSTED_TYPE: false,
    }) as string;
  } finally {
    purifier.removeHook("afterSanitizeAttributes");
  }
}

export interface DocxPreflightLimits {
  maxEntries: number;
  maxTotalUncompressedBytes: number;
  maxEntryUncompressedBytes: number;
  maxXmlEntryBytes: number;
  maxCompressionRatio: number;
}

export const DEFAULT_DOCX_PREFLIGHT_LIMITS: DocxPreflightLimits = {
  maxEntries: MAX_DOCX_ZIP_ENTRIES,
  maxTotalUncompressedBytes: MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES,
  maxEntryUncompressedBytes: 50 * 1024 * 1024,
  maxXmlEntryBytes: MAX_DOCX_XML_ENTRY_BYTES,
  maxCompressionRatio: MAX_DOCX_COMPRESSION_RATIO,
};

function isSuspiciousArchivePath(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("\\")) return true;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return true;
  const segments = name.split("/");
  return segments.some((seg) => seg === "..");
}

function streamEntryAndCountBytes(
  entry: JSZip.JSZipObject,
  maxEntryBytes: number,
  getRemainingTotal: () => number,
  addTotalBytes: (count: number) => void
): Promise<number> {
  return new Promise((resolve, reject) => {
    let entryBytes = 0;
    let settled = false;

    const stream = (
      entry as unknown as {
        internalStream: (type: "uint8array") => {
          on: (event: string, cb: (arg: any) => void) => void;
          pause: () => void;
          resume: () => void;
        };
      }
    ).internalStream("uint8array");

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        stream.pause();
      } catch {
        // Ignore pause errors on aborted stream
      }
      reject(err);
    };

    stream.on("data", (chunk: Uint8Array) => {
      if (settled) return;
      const len = chunk.byteLength;
      entryBytes += len;

      if (entryBytes > maxEntryBytes) {
        fail(
          new Error(
            `DOCX archive entry '${entry.name}' exceeds the maximum decompressed entry size limit.`
          )
        );
        return;
      }

      if (len > getRemainingTotal()) {
        fail(
          new Error(
            "DOCX archive exceeds the maximum total decompressed size limit."
          )
        );
        return;
      }

      addTotalBytes(len);
    });

    stream.on("error", (err: unknown) => {
      fail(
        err instanceof Error
          ? new Error(`DOCX archive decompression failed for '${entry.name}': ${err.message}`)
          : new Error(`DOCX archive decompression failed for '${entry.name}'.`)
      );
    });

    stream.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(entryBytes);
    });

    stream.resume();
  });
}

/**
 * Inspects DOCX ZIP archive structure and streams every entry to count actual
 * decompressed bytes before Mammoth processes the document.
 * Aborts immediately when per-entry or cumulative limits are exceeded.
 */
export async function preflightDocxArchive(
  bytes: Uint8Array,
  limits: DocxPreflightLimits = DEFAULT_DOCX_PREFLIGHT_LIMITS
): Promise<void> {
  if (!hasZipSignature(bytes)) {
    throw new Error("Invalid DOCX file: missing ZIP container signature.");
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes, { checkCRC32: false });
  } catch {
    throw new Error("Invalid DOCX file: corrupted or unreadable ZIP archive.");
  }

  const entryNames = Object.keys(zip.files);
  if (entryNames.length > limits.maxEntries) {
    throw new Error(
      `DOCX archive exceeds the maximum entry limit (${limits.maxEntries} entries).`
    );
  }

  const seenNormalized = new Set<string>();
  let hasContentTypes = false;
  let hasDocumentXml = false;
  let totalMetadataUncompressed = 0;

  for (const name of entryNames) {
    const entry = zip.files[name];
    if (isSuspiciousArchivePath(entry.name)) {
      throw new Error(`Invalid DOCX archive: suspicious entry path '${entry.name}'.`);
    }

    const normalized = entry.name.toLowerCase();
    if (seenNormalized.has(normalized)) {
      throw new Error(`Invalid DOCX archive: duplicate entry name '${entry.name}'.`);
    }
    seenNormalized.add(normalized);

    if (normalized === "[content_types].xml") hasContentTypes = true;
    if (normalized === "word/document.xml") hasDocumentXml = true;

    if (entry.dir) continue;

    const data = (
      entry as unknown as {
        _data?: { uncompressedSize?: number; compressedSize?: number };
      }
    )._data;
    const uncompressed = Number(data?.uncompressedSize ?? 0);
    const compressed = Number(data?.compressedSize ?? 0);

    if (!Number.isFinite(uncompressed) || uncompressed < 0) {
      throw new Error("Invalid DOCX archive: malformed entry size metadata.");
    }

    const isXmlOrRels = normalized.endsWith(".xml") || normalized.endsWith(".rels");
    if (isXmlOrRels && uncompressed > limits.maxXmlEntryBytes) {
      throw new Error(`DOCX archive entry '${entry.name}' exceeds the XML size limit.`);
    }

    if (
      compressed > 0 &&
      uncompressed >= 64 * 1024 &&
      uncompressed / compressed > limits.maxCompressionRatio
    ) {
      throw new Error(
        `DOCX archive entry '${entry.name}' exceeds the safe compression ratio.`
      );
    }

    totalMetadataUncompressed += uncompressed;
    if (totalMetadataUncompressed > limits.maxTotalUncompressedBytes) {
      throw new Error(
        "DOCX archive exceeds the maximum total uncompressed size limit."
      );
    }
  }

  if (!hasContentTypes || !hasDocumentXml) {
    throw new Error(
      "Invalid DOCX file: missing required package components ([Content_Types].xml or word/document.xml)."
    );
  }

  // Stream every file entry and enforce actual decompressed byte limits
  let totalActualBytes = 0;
  for (const name of entryNames) {
    const entry = zip.files[name];
    if (entry.dir) continue;

    const normalized = entry.name.toLowerCase();
    const isXmlOrRels = normalized.endsWith(".xml") || normalized.endsWith(".rels");
    const entryLimit = isXmlOrRels
      ? Math.min(limits.maxEntryUncompressedBytes, limits.maxXmlEntryBytes)
      : limits.maxEntryUncompressedBytes;

    await streamEntryAndCountBytes(
      entry,
      entryLimit,
      () => limits.maxTotalUncompressedBytes - totalActualBytes,
      (count) => {
        totalActualBytes += count;
      }
    );
  }
}

/**
 * Converts original DOCX bytes to sanitized semantic HTML using Mammoth.
 * Does not mutate the input buffer.
 */
export async function convertDocxBytesToHtml(
  bytes: Uint8Array
): Promise<DocxConversionResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new Error("This DOCX file is empty (0 bytes).");
  }

  await preflightDocxArchive(bytes);

  const warnings: string[] = [];
  let imageCount = 0;
  let blockedImageCount = 0;

  // Copy into a tightly-scoped ArrayBuffer so Mammoth receives exact byte bounds
  const arrayBuffer: ArrayBuffer = new Uint8Array(bytes).buffer;

  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        imageCount += 1;
        if (imageCount > MAX_EMBEDDED_IMAGES) {
          blockedImageCount += 1;
          warnings.push("Additional embedded images were omitted due to the per-document limit.");
          return { src: "", alt: "[Image omitted: limit exceeded]" };
        }

        const contentType = (image.contentType || "").toLowerCase();
        if (!ALLOWED_RASTER_IMAGE_MIMES.has(contentType)) {
          blockedImageCount += 1;
          warnings.push(`Blocked unsupported embedded image type: ${contentType || "unknown"}`);
          return { src: "", alt: "[Unsupported image format omitted]" };
        }

        const base64 = await image.read("base64");
        const decodedBytes = estimateBase64Bytes(base64);
        if (decodedBytes <= 0 || decodedBytes > MAX_EMBEDDED_IMAGE_BYTES) {
          blockedImageCount += 1;
          warnings.push("Blocked malformed or oversized embedded image.");
          return { src: "", alt: "[Image omitted: oversized or invalid]" };
        }

        return { src: `data:${contentType};base64,${base64}` };
      }),
    }
  );

  for (const msg of result.messages) {
    if (msg.message) warnings.push(msg.message);
  }

  const sanitizedHtml = sanitizeDocxHtml(result.value);

  const textOnly = sanitizedHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const hasImg = /<img\b[^>]*\bsrc="data:image\//i.test(sanitizedHtml);
  const headingMatches = sanitizedHtml.match(/<h[1-6]\b/gi);
  const wordCount = textOnly.length > 0 ? textOnly.split(/\s+/).length : 0;

  return {
    html: sanitizedHtml,
    warnings,
    isEmpty: textOnly.length === 0 && !hasImg,
    headingCount: headingMatches ? headingMatches.length : 0,
    wordCount,
    blockedImageCount,
  };
}
