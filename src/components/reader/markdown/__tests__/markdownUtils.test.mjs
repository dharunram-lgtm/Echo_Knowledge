import test from "node:test";
import assert from "node:assert/strict";
import {
  extractMarkdownHeadings,
  sanitizeMarkdownUrl,
  splitTableRow,
} from "../markdownUtils.ts";

test("extractMarkdownHeadings extracts H1-H6, ignores code fences, and deduplicates IDs", () => {
  const md = [
    "# Intro",
    "## Setup",
    "```markdown",
    "# Not a heading",
    "```",
    "## Setup",
    "### ",
    "###### Deep",
  ].join("\n");

  const headings = extractMarkdownHeadings(md);
  assert.equal(headings.length, 5);
  assert.deepEqual(headings[0], { level: 1, text: "Intro", id: "intro" });
  assert.deepEqual(headings[1], { level: 2, text: "Setup", id: "setup" });
  assert.deepEqual(headings[2], { level: 2, text: "Setup", id: "setup-2" });
  assert.deepEqual(headings[3], { level: 3, text: "Untitled Section", id: "untitled-section" });
  assert.deepEqual(headings[4], { level: 6, text: "Deep", id: "deep" });
});

test("sanitizeMarkdownUrl blocks dangerous schemes and local paths while allowing safe URLs", () => {
  assert.equal(sanitizeMarkdownUrl("https://example.com/docs"), "https://example.com/docs");
  assert.equal(sanitizeMarkdownUrl("http://localhost:3000"), "http://localhost:3000/");
  assert.equal(sanitizeMarkdownUrl("mailto:user@example.com"), "mailto:user@example.com");
  assert.equal(sanitizeMarkdownUrl("#section-1"), "#section-1");

  // Unsafe / local schemes blocked
  assert.equal(sanitizeMarkdownUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("JAVASCRIPT:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeMarkdownUrl("file:///C:/Windows/System32/cmd.exe"), null);
  assert.equal(sanitizeMarkdownUrl("tauri://localhost/index.html"), null);
  assert.equal(sanitizeMarkdownUrl("./local-secret.png"), null);
  assert.equal(sanitizeMarkdownUrl("//evil.example.com/img.png"), null);
  assert.equal(sanitizeMarkdownUrl("java\tscript:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("&#x6A;avascript:alert(1)"), null);
});

test("splitTableRow respects escaped pipes", () => {
  assert.deepEqual(splitTableRow("| A \\| B | C |"), ["A | B", "C"]);
});
