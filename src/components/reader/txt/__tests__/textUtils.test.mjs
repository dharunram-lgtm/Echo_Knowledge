import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeTextBytes,
  splitTextLines,
  searchTextLines,
  validateJumpLine,
} from "../textUtils.ts";

test("decodeTextBytes decodes UTF-8, UTF-8 BOM, UTF-16 LE/BE BOM, and empty bytes", () => {
  assert.deepEqual(decodeTextBytes(new Uint8Array([])), {
    text: "",
    encoding: "UTF-8",
    hasReplacementChars: false,
  });

  const utf8 = new TextEncoder().encode("Hello café 🚀");
  assert.equal(decodeTextBytes(utf8).text, "Hello café 🚀");
  assert.equal(decodeTextBytes(utf8).encoding, "UTF-8");

  const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("BOM text")]);
  assert.equal(decodeTextBytes(utf8Bom).text, "BOM text");
  assert.equal(decodeTextBytes(utf8Bom).encoding, "UTF-8 (BOM)");

  // UTF-16 LE BOM ("Hi")
  const utf16Le = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
  assert.equal(decodeTextBytes(utf16Le).text, "Hi");
  assert.equal(decodeTextBytes(utf16Le).encoding, "UTF-16 LE");

  // UTF-16 BE BOM ("Hi")
  const utf16Be = new Uint8Array([0xfe, 0xff, 0x00, 0x48, 0x00, 0x69]);
  assert.equal(decodeTextBytes(utf16Be).text, "Hi");
  assert.equal(decodeTextBytes(utf16Be).encoding, "UTF-16 BE");
});

test("decodeTextBytes handles invalid UTF-8 gracefully", () => {
  const invalidUtf8 = new Uint8Array([0x80, 0x81, 0x41]);
  const res = decodeTextBytes(invalidUtf8);
  assert.ok(res.text.includes("A"));
  assert.ok(res.encoding.includes("Windows-1252") || res.encoding.includes("lossy"));
});

test("splitTextLines and searchTextLines handle empty, case-insensitive, and multi-match", () => {
  assert.deepEqual(splitTextLines(""), []);
  const lines = splitTextLines("Alpha beta\nBeta GAMMA\r\nbeta");
  assert.equal(lines.length, 3);

  const insensitive = searchTextLines(lines, "beta", false);
  assert.equal(insensitive.length, 3);
  assert.deepEqual(insensitive[0], { lineIndex: 0, startCol: 6, endCol: 10 });

  const sensitive = searchTextLines(lines, "beta", true);
  assert.equal(sensitive.length, 2);
});

test("validateJumpLine validates bounds and empty documents", () => {
  assert.equal(validateJumpLine("1", 0), null);
  assert.equal(validateJumpLine("0", 10), null);
  assert.equal(validateJumpLine("11", 10), null);
  assert.equal(validateJumpLine("abc", 10), null);
  assert.equal(validateJumpLine(" 5 ", 10), 5);
});
