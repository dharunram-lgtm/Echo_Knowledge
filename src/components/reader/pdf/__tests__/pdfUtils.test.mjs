import test from "node:test";
import assert from "node:assert/strict";
import {
  clampPdfPage,
  clampPdfZoom,
  computeFitScale,
  searchPageTexts,
} from "../pdfUtils.ts";

test("clampPdfZoom and clampPdfPage enforce valid bounds", () => {
  assert.equal(clampPdfZoom(10), 25);
  assert.equal(clampPdfZoom(500), 300);
  assert.equal(clampPdfZoom(Number.NaN), 100);
  assert.equal(clampPdfZoom(125), 125);

  assert.equal(clampPdfPage(0, 10), 1);
  assert.equal(clampPdfPage(15, 10), 10);
  assert.equal(clampPdfPage(3, 10), 3);
  assert.equal(clampPdfPage(5, 0), 1);
});

test("computeFitScale computes width, page, and custom scales", () => {
  assert.equal(computeFitScale("custom", 150, 612, 792, 900, 700), 1.5);
  const wScale = computeFitScale("width", 100, 600, 800, 648, 700);
  assert.equal(wScale, 1);
  const pScale = computeFitScale("page", 100, 600, 800, 648, 448);
  assert.equal(pScale, 0.5);
});

test("searchPageTexts searches across multiple pages case-insensitively", () => {
  const pages = [
    { pageNumber: 1, text: "ECHO Knowledge PDF reader." },
    { pageNumber: 2, text: "No match here." },
    { pageNumber: 3, text: "Another pdf match and PDF again." },
  ];
  const matches = searchPageTexts(pages, "pdf", false);
  assert.equal(matches.length, 3);
  assert.equal(matches[0].pageNumber, 1);
  assert.equal(matches[1].pageNumber, 3);
  assert.equal(matches[2].pageNumber, 3);

  assert.equal(searchPageTexts(pages, "nonexistent", false).length, 0);
});
