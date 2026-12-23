import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sanitizeMarkdownUrl } from "../markdown/markdownUtils.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readerDir = path.resolve(__dirname, "..");

test("ReaderWorkspace accepts 'web' and routes it to MarkdownReader (not HtmlReader)", () => {
  const src = fs.readFileSync(path.join(readerDir, "ReaderWorkspace.tsx"), "utf8");
  assert.match(src, /SUPPORTED_READER_TYPES\s*=\s*new Set\(\[[^\]]*"web"[^\]]*\]\)/);
  assert.match(src, /\["md",\s*"web"\]\.includes\(documentRecord\.file_type\.toLowerCase\(\)\)\s*&&\s*\(\s*<MarkdownReader/);
  assert.doesNotMatch(src, /\["html",\s*"htm",\s*"web"\]\.includes/);
});

test("ReaderSidebar enables MarkdownOutline for 'web' and never auto-loads favicon_url", () => {
  const src = fs.readFileSync(path.join(readerDir, "ReaderSidebar.tsx"), "utf8");
  assert.match(src, /\["md",\s*"web"\]\.includes\(document\.file_type\.toLowerCase\(\)\)\s*&&\s*markdownHeadings/);
  assert.doesNotMatch(src, /<img[^>]*favicon_url/);
});

test("MarkdownRenderer has no dangerouslySetInnerHTML and gates remote images behind user click", () => {
  const src = fs.readFileSync(path.join(readerDir, "markdown", "MarkdownRenderer.tsx"), "utf8");
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
  assert.match(src, /const \[loaded,\s*setLoaded\] = useState\(false\)/);
  assert.match(src, /Load Image/);
  assert.match(src, /e\.preventDefault\(\)/);
});

test("sanitizeMarkdownUrl rejects javascript, vbscript, data, file, tauri, and protocol-relative URLs", () => {
  assert.equal(sanitizeMarkdownUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("vbscript:msgbox(1)"), null);
  assert.equal(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeMarkdownUrl("file:///C:/secret.txt"), null);
  assert.equal(sanitizeMarkdownUrl("tauri://localhost/index.html"), null);
  assert.equal(sanitizeMarkdownUrl("//evil.example.com/pixel.png"), null);
  assert.equal(sanitizeMarkdownUrl("https://example.com/article"), "https://example.com/article");
});

test("MyKnowledge enables Open in Reader for 'web' (case-insensitive), 'md', and 'docx' in both lists", () => {
  const src = fs.readFileSync(path.resolve(readerDir, "../../pages/MyKnowledge.tsx"), "utf8");
  const matches = [...src.matchAll(/\["pdf",\s*"md",\s*"web",\s*"txt",\s*"docx",\s*"html",\s*"htm"\]\.includes\((result|doc)\.file_type\.toLowerCase\(\)\)/g)];
  assert.equal(matches.length, 2, "Expected both search results and document list to include 'web'");
  assert.match(src, /onClick=\{\(\) => openReader\(result\.id\)\}/);
  assert.match(src, /onClick=\{\(\) => openReader\(doc\.id\)\}/);
});

test("MarkdownReader safely highlights matches in the DOM, distinguishes active match, scrolls into view, and clears on close", () => {
  const src = fs.readFileSync(path.join(readerDir, "markdown", "MarkdownReader.tsx"), "utf8");
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
  assert.match(src, /document\.createTreeWalker\(root,\s*NodeFilter\.SHOW_TEXT,\s*null\)/);
  assert.match(src, /document\.createElement\("mark"\)/);
  assert.match(src, /mark\.dataset\.mdMatch = "true"/);
  assert.match(src, /clearMarkdownHighlights\(root\)/);
  assert.match(src, /bg-amber-300\/60 dark:bg-amber-500\/40/);
  assert.match(src, /bg-amber-400 text-slate-950 font-medium/);
  assert.match(src, /mark\.scrollIntoView\(\{\s*block:\s*"center",\s*behavior:\s*"auto"\s*\}\)/);
});
