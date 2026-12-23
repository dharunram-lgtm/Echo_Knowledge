import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import JSZip from "jszip";
import {
  clampDocxZoom,
  estimateBase64Bytes,
  hasMatchingImageSignature,
  hasZipSignature,
  isSafeDocxHref,
  isSafeEmbeddedImageSrc,
  MAX_DOCX_ZIP_ENTRIES,
  MAX_EMBEDDED_IMAGE_BYTES,
  preflightDocxArchive,
  sanitizeDocxHtml,
} from "../docxUtils.ts";

function createTestPurifier() {
  const dom = new JSDOM("");
  return { dom, purifier: createDOMPurify(dom.window) };
}

function parseFragment(dom, html) {
  const container = dom.window.document.createElement("div");
  container.innerHTML = html;
  return container;
}

const VALID_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const VALID_JPEG_DATA_URI = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const VALID_GIF_DATA_URI = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const VALID_WEBP_DATA_URI = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";

test("hasZipSignature accepts valid ZIP headers and rejects invalid bytes", () => {
  assert.equal(hasZipSignature(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(hasZipSignature(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), true);
  assert.equal(hasZipSignature(new Uint8Array([0x50, 0x4b, 0x07, 0x08])), true);
  assert.equal(hasZipSignature(new Uint8Array([0x25, 0x50, 0x44, 0x46])), false);
  assert.equal(hasZipSignature(new Uint8Array([0x50, 0x4b])), false);
  assert.equal(hasZipSignature(new Uint8Array([])), false);
});

test("hasMatchingImageSignature verifies raster magic bytes", () => {
  assert.equal(
    hasMatchingImageSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"),
    true
  );
  assert.equal(hasMatchingImageSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true);
  assert.equal(
    hasMatchingImageSignature(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), "image/gif"),
    true
  );
  assert.equal(
    hasMatchingImageSignature(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
      "image/webp"
    ),
    true
  );

  // Spoofed SVG/HTML declared as PNG must fail
  const svgBytes = new TextEncoder().encode("<svg onload=alert(1)>");
  assert.equal(hasMatchingImageSignature(svgBytes, "image/png"), false);
  assert.equal(hasMatchingImageSignature(svgBytes, "image/jpeg"), false);
});

test("isSafeDocxHref allows safe URLs and blocks dangerous schemes", () => {
  assert.equal(isSafeDocxHref("https://example.com/path"), "https://example.com/path");
  assert.equal(isSafeDocxHref("http://example.com"), "http://example.com/");
  assert.equal(isSafeDocxHref("mailto:test@example.com"), "mailto:test@example.com");
  assert.equal(isSafeDocxHref("#section-1"), "#section-1");

  assert.equal(isSafeDocxHref("javascript:alert(1)"), null);
  assert.equal(isSafeDocxHref("JAVASCRIPT:alert(1)"), null);
  assert.equal(isSafeDocxHref("file:///C:/Windows/win.ini"), null);
  assert.equal(isSafeDocxHref("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(isSafeDocxHref("vbscript:msgbox(1)"), null);
  assert.equal(isSafeDocxHref("//evil.example/payload"), null);
  assert.equal(isSafeDocxHref("&#106;avascript:alert(1)"), null);
  assert.equal(isSafeDocxHref("   "), null);
  assert.equal(isSafeDocxHref("#"), null);
  assert.equal(isSafeDocxHref("/relative/local/path"), null);
});

test("isSafeEmbeddedImageSrc allows only valid bounded raster data URIs with real signatures", () => {
  assert.equal(isSafeEmbeddedImageSrc(VALID_PNG_DATA_URI), true);
  assert.equal(isSafeEmbeddedImageSrc(VALID_JPEG_DATA_URI), true);
  assert.equal(isSafeEmbeddedImageSrc(VALID_GIF_DATA_URI), true);
  assert.equal(isSafeEmbeddedImageSrc(VALID_WEBP_DATA_URI), true);

  // Spoofed MIME: valid base64 of "<svg></svg>" declared as image/png
  const spoofedPng = "data:image/png;base64,PHN2Zz48L3N2Zz4=";
  assert.equal(isSafeEmbeddedImageSrc(spoofedPng), false);

  // Blocked remote, active, SVG, malformed, and oversized images
  assert.equal(isSafeEmbeddedImageSrc("https://evil.example/track.png"), false);
  assert.equal(isSafeEmbeddedImageSrc("http://evil.example/track.png"), false);
  assert.equal(isSafeEmbeddedImageSrc("//evil.example/track.png"), false);
  assert.equal(isSafeEmbeddedImageSrc("file:///C:/secret.png"), false);
  assert.equal(isSafeEmbeddedImageSrc("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), false);
  assert.equal(isSafeEmbeddedImageSrc("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.equal(isSafeEmbeddedImageSrc("data:image/png;base64,not!valid!"), false);
  assert.equal(isSafeEmbeddedImageSrc("data:image/png;base64,"), false);

  const oversizedBase64 = "iVBORw0KGgo" + "A".repeat(Math.ceil(((MAX_EMBEDDED_IMAGE_BYTES + 3) * 4) / 3));
  assert.equal(isSafeEmbeddedImageSrc(`data:image/png;base64,${oversizedBase64}`), false);
});

test("sanitizeDocxHtml strips dangerous elements, attributes, and schemes in real DOMPurify", () => {
  const { dom, purifier } = createTestPurifier();

  const hostile = `
    <h1>Safe Heading</h1>
    <p style="color:red" data-evil="1" onclick="alert(1)">Hello <strong>world</strong></p>
    <script>alert('xss')</script>
    <iframe src="https://evil.example" srcdoc="<script>alert(1)</script>"></iframe>
    <object data="evil.swf"></object>
    <embed src="evil.swf">
    <form action="https://evil.example" formaction="https://evil.example">
      <input type="text" value="pw">
      <button onclick="steal()">Submit</button>
      <textarea>x</textarea>
      <select><option>a</option></select>
    </form>
    <svg><desc><script>alert('svg')</script></desc><circle onload="alert(1)"></circle></svg>
    <math><mi xlink:href="javascript:alert(1)">x</mi></math>
    <a id="l1" href="javascript:alert(1)">js</a>
    <a id="l2" href="file:///C:/Windows/win.ini">file</a>
    <a id="l3" href="data:text/html,<script>alert(1)</script>">data</a>
    <a id="l4" href="//evil.example/x">proto-rel</a>
    <a id="l5" href="&#106;avascript:alert(1)">entity</a>
    <a id="l6" href="https://example.com/ok">ok</a>
    <a id="l7" href="#section-1">anchor</a>
    <img id="i1" src="https://evil.example/tracker.png" onerror="alert(1)" alt="remote">
    <img id="i2" src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="svg">
    <img id="i3" src="data:image/png;base64,PHN2Zz48L3N2Zz4=" alt="spoof">
    <img id="i4" src="${VALID_PNG_DATA_URI}" alt="valid">
    <p><b>unclosed<div>malformed</p>
  `;

  const clean = sanitizeDocxHtml(hostile, purifier);
  const root = parseFragment(dom, clean);

  // Permitted elements preserved
  assert.equal(root.querySelector("h1")?.textContent, "Safe Heading");
  assert.equal(root.querySelector("strong")?.textContent, "world");

  // Forbidden elements removed
  for (const tag of ["script", "iframe", "object", "embed", "form", "input", "button", "textarea", "select", "svg", "math", "style"]) {
    assert.equal(root.querySelector(tag), null, `Expected <${tag}> to be removed`);
  }

  // Event handlers, style, data-*, srcdoc, formaction removed
  const p = root.querySelector("p");
  assert.equal(p?.getAttribute("style"), null);
  assert.equal(p?.getAttribute("data-evil"), null);
  assert.equal(p?.getAttribute("onclick"), null);

  // Dangerous links stripped of href
  for (const id of ["l1", "l2", "l3", "l4", "l5"]) {
    assert.equal(root.querySelector(`#${id}`)?.getAttribute("href"), null, `Expected #${id} href stripped`);
  }

  // Safe external link keeps href and enforces noopener noreferrer
  const okLink = root.querySelector("#l6");
  assert.equal(okLink?.getAttribute("href"), "https://example.com/ok");
  assert.equal(okLink?.getAttribute("target"), "_blank");
  assert.equal(okLink?.getAttribute("rel"), "noopener noreferrer");

  // Safe anchor link keeps href without target
  const anchor = root.querySelector("#l7");
  assert.equal(anchor?.getAttribute("href"), "#section-1");
  assert.equal(anchor?.getAttribute("target"), null);

  // Unsafe/spoofed images stripped of src
  for (const id of ["i1", "i2", "i3"]) {
    assert.equal(root.querySelector(`#${id}`)?.getAttribute("src"), null, `Expected #${id} src stripped`);
    assert.equal(root.querySelector(`#${id}`)?.getAttribute("onerror"), null);
  }

  // Valid raster PNG image preserved
  assert.equal(root.querySelector("#i4")?.getAttribute("src"), VALID_PNG_DATA_URI);
});

test("estimateBase64Bytes computes decoded length accurately", () => {
  assert.equal(estimateBase64Bytes(""), 0);
  assert.equal(estimateBase64Bytes("YQ=="), 1);
  assert.equal(estimateBase64Bytes("YWI="), 2);
  assert.equal(estimateBase64Bytes("YWJj"), 3);
});

test("clampDocxZoom enforces valid zoom bounds", () => {
  assert.equal(clampDocxZoom(100), 100);
  assert.equal(clampDocxZoom(10), 50);
  assert.equal(clampDocxZoom(500), 250);
  assert.equal(clampDocxZoom(Number.NaN), 100);
  assert.equal(clampDocxZoom(124.6), 125);
});

test("preflightDocxArchive accepts valid DOCX package and enforces structure and streaming byte limits", async () => {
  const makeBaseDocx = () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    zip.file("word/document.xml", "<w:document/>");
    return zip;
  };

  // Valid minimal DOCX package
  const okBytes = await makeBaseDocx().generateAsync({ type: "uint8array" });
  await assert.doesNotReject(() => preflightDocxArchive(okBytes));

  // Corrupted ZIP
  await assert.rejects(
    () => preflightDocxArchive(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff])),
    /corrupted or unreadable/i
  );

  // Missing required DOCX package components
  const missingZip = new JSZip();
  missingZip.file("hello.txt", "hi");
  const missingBytes = await missingZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => preflightDocxArchive(missingBytes), /missing required package components/i);

  // Suspicious archive paths (traversal & backslash)
  const traversalZip = makeBaseDocx();
  traversalZip.file("../evil.xml", "<x/>");
  const traversalBytes = await traversalZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => preflightDocxArchive(traversalBytes), /suspicious entry path/i);

  const backslashZip = makeBaseDocx();
  backslashZip.file("word\\evil.xml", "<x/>");
  const backslashBytes = await backslashZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => preflightDocxArchive(backslashBytes), /suspicious entry path/i);

  // Duplicate case-insensitive entry names
  const dupZip = makeBaseDocx();
  dupZip.file("WORD/DOCUMENT.XML", "<w:document/>");
  const dupBytes = await dupZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => preflightDocxArchive(dupBytes), /duplicate entry name/i);

  // Entry-count flood
  const manyZip = makeBaseDocx();
  for (let i = 0; i <= MAX_DOCX_ZIP_ENTRIES; i++) {
    manyZip.file(`word/f${i}.txt`, "x");
  }
  const manyBytes = await manyZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => preflightDocxArchive(manyBytes), /maximum entry limit/i);

  // Excessive compression ratio (highly repetitive data compresses >100:1)
  const bombZip = makeBaseDocx();
  bombZip.file("word/document.xml", "A".repeat(250 * 1024));
  const bombBytes = await bombZip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  await assert.rejects(() => preflightDocxArchive(bombBytes), /compression ratio/i);

  // Actual streaming byte limits with small fixtures
  const smallZip = makeBaseDocx();
  smallZip.file("word/media/img1.bin", "0123456789".repeat(20)); // 200 bytes
  smallZip.file("word/media/img2.bin", "0123456789".repeat(20)); // 200 bytes
  const smallBytes = await smallZip.generateAsync({ type: "uint8array" });

  // Exceeds individual entry limit
  await assert.rejects(
    () =>
      preflightDocxArchive(smallBytes, {
        maxEntries: 100,
        maxTotalUncompressedBytes: 10_000,
        maxEntryUncompressedBytes: 100,
        maxXmlEntryBytes: 10_000,
        maxCompressionRatio: 100,
      }),
    /maximum decompressed entry size limit/i
  );

  // Exceeds cumulative total limit
  await assert.rejects(
    () =>
      preflightDocxArchive(smallBytes, {
        maxEntries: 100,
        maxTotalUncompressedBytes: 300,
        maxEntryUncompressedBytes: 10_000,
        maxXmlEntryBytes: 10_000,
        maxCompressionRatio: 100,
      }),
    /total (uncompressed|decompressed) size limit/i
  );

  // Exceeds XML entry limit
  const xmlZip = makeBaseDocx();
  xmlZip.file("word/styles.xml", "<s/>".repeat(100)); // 400 bytes
  const xmlBytes = await xmlZip.generateAsync({ type: "uint8array" });
  await assert.rejects(
    () =>
      preflightDocxArchive(xmlBytes, {
        maxEntries: 100,
        maxTotalUncompressedBytes: 10_000,
        maxEntryUncompressedBytes: 10_000,
        maxXmlEntryBytes: 100,
        maxCompressionRatio: 100,
      }),
    /XML size limit/i
  );
});
