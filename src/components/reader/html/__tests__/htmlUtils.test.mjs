import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import {
  clampHtmlZoom,
  decodeHtmlBytes,
  detectMetaCharset,
  extractTitleAndBody,
  isSafeHtmlHref,
  MAX_HTML_DOCUMENT_BYTES,
  processHtmlBytes,
  sanitizeHtmlContent,
  validateDomComplexity,
  validateEmbeddedImageSrc,
} from "../htmlUtils.ts";

function createTestPurifier() {
  const dom = new JSDOM("");
  return { dom, purifier: createDOMPurify(dom.window) };
}

function parseFragment(dom, html) {
  const el = dom.window.document.createElement("div");
  el.innerHTML = html;
  return el;
}

const VALID_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("decodeHtmlBytes handles UTF-8 BOM, UTF-16 LE BOM, and meta charset", () => {
  const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("<p>Hi</p>")]);
  const r1 = decodeHtmlBytes(utf8Bom);
  assert.equal(r1.text, "<p>Hi</p>");

  const utf16Le = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x70, 0x00, 0x3e, 0x00]);
  const r2 = decodeHtmlBytes(utf16Le);
  assert.equal(r2.text, "<p>");

  const metaBytes = new TextEncoder().encode('<meta charset="windows-1252"><p>Hello</p>');
  assert.equal(detectMetaCharset(metaBytes), "windows-1252");
});

test("processHtmlBytes handles valid HTML5, missing body, empty, and oversized files", () => {
  const { purifier } = createTestPurifier();

  const fullDoc = new TextEncoder().encode(
    "<!doctype html><html><head><title>Doc Title</title></head><body><h1>Heading</h1><p>One &amp; two</p><ul><li>A<ul><li>B</li></ul></li></ul><table><tr><th>H</th></tr><tr><td>D</td></tr></table></body></html>"
  );
  const res = processHtmlBytes(fullDoc, purifier);
  assert.equal(res.title, "Doc Title");
  assert.equal(res.headingCount, 1);
  assert.equal(res.isEmpty, false);
  assert.ok(res.html.includes("<h1>Heading</h1>"));
  assert.ok(res.html.includes("One &amp; two"));
  assert.ok(res.html.includes("<table>"));

  // Fragment without html/body
  const frag = processHtmlBytes(new TextEncoder().encode("<p>Fragment</p>"), purifier);
  assert.ok(frag.html.includes("<p>Fragment</p>"));

  // Empty 0-byte file rejected
  assert.throws(() => processHtmlBytes(new Uint8Array([]), purifier), /empty/i);

  // Oversized > 20 MB rejected before sanitization
  const huge = new Uint8Array(MAX_HTML_DOCUMENT_BYTES + 1);
  assert.throws(() => processHtmlBytes(huge, purifier), /size limit/i);
});

test("sanitizeHtmlContent strips scripts, CSS, frames, forms, SVG, MathML, dangerous links and images", () => {
  const { dom, purifier } = createTestPurifier();

  const hostile = `
    <style>body { background: url(https://evil.example/track.png); }</style>
    <link rel="stylesheet" href="https://evil.example/a.css">
    <meta http-equiv="refresh" content="0;url=https://evil.example">
    <base href="https://evil.example/">
    <script>alert('xss')</script>
    <iframe src="https://evil.example"></iframe>
    <frame src="https://evil.example"></frame>
    <object data="evil.swf"></object>
    <embed src="evil.swf">
    <form action="https://evil.example"><input type="text"><button>Go</button><textarea></textarea><select><option>1</option></select></form>
    <svg><script>alert(1)</script></svg>
    <math><mi>x</mi></math>
    <p id="p1" style="color:red" onclick="alert(1)" data-x="1">Safe</p>
    <a id="a1" href="javascript:alert(1)">js</a>
    <a id="a2" href="file:///C:/secret.txt">file</a>
    <a id="a3" href="../local.html">rel</a>
    <a id="a4" href="//evil.example/x">proto</a>
    <a id="a5" href="https://example.com">ok</a>
    <a id="a6" href="#top">anchor</a>
    <img id="i1" src="https://evil.example/pixel.png" onerror="alert(1)" alt="remote">
    <img id="i2" src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="svg">
    <img id="i3" src="data:image/png;base64,PHN2Zz48L3N2Zz4=" alt="spoof">
    <img id="i4" src="${VALID_PNG_DATA_URI}" alt="ok">
  `;

  const { html, blockedImageCount } = sanitizeHtmlContent(hostile, purifier);
  const root = parseFragment(dom, html);

  assert.equal(blockedImageCount, 3);
  for (const tag of ["style", "link", "meta", "base", "script", "iframe", "frame", "object", "embed", "form", "input", "button", "textarea", "select", "svg", "math"]) {
    assert.equal(root.querySelector(tag), null, `Expected <${tag}> removed`);
  }

  const p = root.querySelector("#p1");
  assert.equal(p?.getAttribute("style"), null);
  assert.equal(p?.getAttribute("onclick"), null);
  assert.equal(p?.getAttribute("data-x"), null);

  for (const id of ["a1", "a2", "a3", "a4"]) {
    assert.equal(root.querySelector(`#${id}`)?.getAttribute("href"), null, `Expected #${id} href stripped`);
  }
  assert.equal(root.querySelector("#a5")?.getAttribute("href"), "https://example.com/");
  assert.equal(root.querySelector("#a5")?.getAttribute("rel"), "noopener noreferrer");
  assert.equal(root.querySelector("#a6")?.getAttribute("href"), "#top");

  for (const id of ["i1", "i2", "i3"]) {
    assert.equal(root.querySelector(`#${id}`)?.getAttribute("src"), null);
  }
  assert.equal(root.querySelector("#i4")?.getAttribute("src"), VALID_PNG_DATA_URI);
});

test("validateDomComplexity rejects excessive element count and nesting depth", () => {
  const { dom } = createTestPurifier();
  const doc = dom.window.document;

  // Deep nesting
  let outer = doc.createElement("div");
  let curr = outer;
  for (let i = 0; i < 10; i++) {
    const next = doc.createElement("div");
    curr.appendChild(next);
    curr = next;
  }
  assert.throws(() => validateDomComplexity(outer, 100, 5), /nesting depth/i);

  // Too many elements
  const flat = doc.createElement("div");
  for (let i = 0; i < 20; i++) {
    flat.appendChild(doc.createElement("span"));
  }
  assert.throws(() => validateDomComplexity(flat, 10, 50), /element count/i);
});

test("isSafeHtmlHref, validateEmbeddedImageSrc, extractTitleAndBody, and clampHtmlZoom", () => {
  assert.equal(isSafeHtmlHref("https://example.com"), "https://example.com/");
  assert.equal(isSafeHtmlHref("javascript:void(0)"), null);
  assert.equal(isSafeHtmlHref("JaVaScRiPt:alert(1)"), null);
  assert.equal(isSafeHtmlHref("vbscript:msgbox(1)"), null);
  assert.equal(isSafeHtmlHref("&#106;avascript:alert(1)"), null);
  assert.equal(isSafeHtmlHref("&#x6a;avascript:alert(1)"), null);
  assert.equal(validateEmbeddedImageSrc(VALID_PNG_DATA_URI).valid, true);
  assert.equal(validateEmbeddedImageSrc("https://evil.example/a.png").valid, false);
  assert.deepEqual(extractTitleAndBody("<title>T</title><body><p>B</p></body>"), {
    title: "T",
    bodyHtml: "<p>B</p>",
  });
  assert.equal(clampHtmlZoom(10), 50);
  assert.equal(clampHtmlZoom(400), 250);
  assert.equal(clampHtmlZoom(125), 125);
});

test("sanitizeHtmlContent enforces aggregate image count (>100) and byte (>25 MB) limits", () => {
  const { dom, purifier } = createTestPurifier();

  // 105 valid tiny PNG images — only first 100 should retain src
  const manyImgs = Array.from({ length: 105 }, () => `<img src="${VALID_PNG_DATA_URI}" alt="ok">`).join("");
  const resCount = sanitizeHtmlContent(manyImgs, purifier);
  const countRoot = parseFragment(dom, resCount.html);
  const keptCount = countRoot.querySelectorAll("img[src]").length;
  assert.equal(keptCount, 100);
  assert.equal(resCount.blockedImageCount, 5);

  // 6 valid 4.5 MB-ish PNG data URIs (~27 MB aggregate > 25 MB limit) — last one must be blocked
  const fourPointFiveMbPngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" +
    "A".repeat(6_000_000); // ~4.5 MB decoded (still under 5 MB per-image cap)
  const bigPngUri = `data:image/png;base64,${fourPointFiveMbPngBase64}`;
  const bigImgs = Array.from({ length: 6 }, () => `<img src="${bigPngUri}" alt="big">`).join("");
  const resBytes = sanitizeHtmlContent(bigImgs, purifier);
  const bytesRoot = parseFragment(dom, resBytes.html);
  assert.equal(bytesRoot.querySelectorAll("img[src]").length, 5);
  assert.equal(resBytes.blockedImageCount, 1);
});

test("extractTitleAndBody handles multiple body tags, </body> inside script/title, and stays sanitized", () => {
  const { dom, purifier } = createTestPurifier();
  const Parser = dom.window.DOMParser;

  const tricky =
    `<html><head><title>Safe </body> Title</title>` +
    `<script>const x = "</body><p>evil</p>";</script></head>` +
    `<body><p>First</p></body><body><p>Second</p><script>alert(1)</script></body></html>`;

  const extracted = extractTitleAndBody(tricky, Parser);
  assert.equal(extracted.title, "Safe </body> Title");
  assert.ok(extracted.bodyHtml.includes("First"));
  assert.ok(extracted.bodyHtml.includes("Second"));

  const sanitized = sanitizeHtmlContent(extracted.bodyHtml, purifier);
  const root = parseFragment(dom, sanitized.html);
  assert.equal(root.querySelector("script"), null);
  assert.ok(root.textContent?.includes("First"));
  assert.ok(root.textContent?.includes("Second"));
});

test("decodeHtmlBytes safely handles malformed UTF-8 and unsupported meta charsets", () => {
  // Invalid UTF-8 continuation bytes
  const badUtf8 = new Uint8Array([0x3c, 0x70, 0x3e, 0xff, 0xfe, 0x3c, 0x2f, 0x70, 0x3e]);
  const r1 = decodeHtmlBytes(badUtf8);
  assert.ok(r1.text.includes("<p>"));
  assert.ok(r1.text.includes("</p>"));

  // Unsupported meta charset falls back safely to UTF-8
  const badCharset = new TextEncoder().encode('<meta charset="x-nonexistent-999"><p>Fallback</p>');
  const r2 = decodeHtmlBytes(badCharset);
  assert.equal(r2.encoding, "utf-8");
  assert.ok(r2.text.includes("Fallback"));
});
