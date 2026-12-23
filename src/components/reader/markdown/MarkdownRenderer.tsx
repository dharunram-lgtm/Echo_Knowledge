import React, { useState } from "react";
import { createHeadingSlugger, sanitizeMarkdownUrl, splitTableRow } from "./markdownUtils";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";

interface SafeMarkdownImageProps {
  src: string;
  alt: string;
}

const SafeMarkdownImage: React.FC<SafeMarkdownImageProps> = ({ src, alt }) => {
  const [loaded, setLoaded] = useState(false);

  let host = "external host";
  try {
    host = new URL(src).hostname || "external host";
  } catch {
    host = "external host";
  }

  if (loaded) {
    return (
      <img
        src={src}
        alt={alt}
        className="max-w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] my-2"
        loading="lazy"
      />
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 my-1 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
      <span>
        External image ({host}){alt ? `: ${alt}` : ""}
      </span>
      <button
        type="button"
        onClick={() => setLoaded(true)}
        className="fluent-button py-0.5 px-2 text-[11px]"
      >
        Load Image
      </button>
    </span>
  );
};

interface MarkdownRendererProps {
  markdown: string;
  onNavigateAnchor?: (id: string) => void;
}

function openSafeExternalUrl(url: string) {
  if (url.startsWith("#")) return;
  import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(url))
    .catch(() => {
      // Fallback: no-op if opener unavailable
    });
}

function renderInline(
  text: string,
  onNavigateAnchor?: (id: string) => void
): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  // Matches: inline code, images, links, bold (** or __), italic (* or _)
  const regex =
    /(`[^`]+`|!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(text.slice(lastIdx, match.index));
    }

    const full = match[0];
    const k = `inl-${keyCounter++}`;

    if (full.startsWith("`")) {
      tokens.push(
        <code
          key={k}
          className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[0.88em] text-[var(--text-primary)]"
        >
          {full.slice(1, -1)}
        </code>
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      // Image: ![alt](url)
      const alt = match[2];
      const safeSrc = sanitizeMarkdownUrl(match[3]);
      if (safeSrc && !safeSrc.startsWith("#")) {
        tokens.push(<SafeMarkdownImage key={k} src={safeSrc} alt={alt} />);
      } else {
        tokens.push(
          <span
            key={k}
            className="inline-block px-2 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-tertiary)]"
          >
            [Image: {alt || "blocked local/unsafe source"}]
          </span>
        );
      }
    } else if (match[4] !== undefined && match[5] !== undefined) {
      // Link: [label](url)
      const label = match[4];
      const safeHref = sanitizeMarkdownUrl(match[5]);
      if (safeHref) {
        tokens.push(
          <a
            key={k}
            href={safeHref}
            onClick={(e) => {
              e.preventDefault();
              if (safeHref.startsWith("#")) {
                onNavigateAnchor?.(safeHref.slice(1));
              } else {
                openSafeExternalUrl(safeHref);
              }
            }}
            className="text-[var(--accent-primary)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
          >
            {label}
          </a>
        );
      } else {
        tokens.push(
          <span key={k} className="text-[var(--text-tertiary)]" title="Unsafe link blocked">
            {label}
          </span>
        );
      }
    } else if (match[6] !== undefined || match[7] !== undefined) {
      tokens.push(
        <strong key={k} className="font-semibold text-[var(--text-primary)]">
          {match[6] ?? match[7]}
        </strong>
      );
    } else if (match[8] !== undefined || match[9] !== undefined) {
      tokens.push(
        <em key={k} className="italic">
          {match[8] ?? match[9]}
        </em>
      );
    }

    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    tokens.push(text.slice(lastIdx));
  }
  return tokens;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(
  ({ markdown, onNavigateAnchor }) => {
    const lines = markdown.split(/\r\n|\n|\r/);
    const elements: React.ReactNode[] = [];
    const nextSlug = createHeadingSlugger();

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block
      const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const lang = fenceMatch[2].trim();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence)) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        elements.push(
          <MarkdownCodeBlock key={`code-${i}`} language={lang} code={codeLines.join("\n")} />
        );
        continue;
      }

      // Horizontal rule
      if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
        elements.push(<hr key={`hr-${i}`} className="my-6 border-[var(--border-subtle)]" />);
        i++;
        continue;
      }

      // Headings H1–H6
      const headingMatch = /^(#{1,6})\s*(.*)$/.exec(trimmed);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].replace(/\s+#+\s*$/, "").trim() || "Untitled Section";
        const id = nextSlug(text);
        const sizeClass =
          level === 1
            ? "text-2xl font-bold mt-6 mb-3 pb-2 border-b border-[var(--border-subtle)]"
            : level === 2
              ? "text-xl font-semibold mt-5 mb-2.5"
              : level === 3
                ? "text-lg font-semibold mt-4 mb-2"
                : level === 4
                  ? "text-base font-semibold mt-3 mb-1.5"
                  : "text-sm font-semibold mt-3 mb-1";
        const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
        elements.push(
          <Tag
            key={`h-${i}-${id}`}
            id={id}
            data-md-heading={id}
            className={`${sizeClass} text-[var(--text-primary)] scroll-mt-4`}
          >
            {renderInline(text, onNavigateAnchor)}
          </Tag>
        );
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        elements.push(
          <blockquote
            key={`bq-${i}`}
            className="my-4 pl-4 border-l-3 border-[var(--accent-primary)] text-[var(--text-secondary)] italic space-y-1"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx}>{renderInline(ql, onNavigateAnchor)}</p>
            ))}
          </blockquote>
        );
        continue;
      }

      // GFM Table
      if (
        trimmed.includes("|") &&
        i + 1 < lines.length &&
        /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(lines[i + 1].trim())
      ) {
        const headers = splitTableRow(lines[i]);
        i += 2; // skip header + separator
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
          rows.push(splitTableRow(lines[i]));
          i++;
        }

        elements.push(
          <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                <tr>
                  {headers.map((h, hi) => (
                    <th key={hi} className="px-3 py-2 font-semibold border-b border-[var(--border-subtle)]">
                      {renderInline(h, onNavigateAnchor)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, ri) => (
                  <tr key={ri} className="border-b border-[var(--border-subtle)] last:border-b-0">
                    {headers.map((_, ci) => (
                      <td key={ci} className="px-3 py-2 text-[var(--text-secondary)]">
                        {renderInline(r[ci] ?? "", onNavigateAnchor)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Unordered / Ordered List
      if (/^([-*+]|\d+\.)\s+/.test(trimmed)) {
        const isOrdered = /^\d+\.\s+/.test(trimmed);
        const listItems: { indent: number; text: string }[] = [];
        while (i < lines.length) {
          const cur = lines[i];
          const m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(cur);
          if (!m) break;
          listItems.push({ indent: m[1].length, text: m[3] });
          i++;
        }
        const ListTag = isOrdered ? "ol" : "ul";
        elements.push(
          <ListTag
            key={`list-${i}`}
            className={`my-3 space-y-1 text-sm text-[var(--text-primary)] ${isOrdered ? "list-decimal pl-6" : "list-disc pl-6"
              }`}
          >
            {listItems.map((item, li) => (
              <li
                key={li}
                style={item.indent >= 2 ? { marginLeft: `${Math.min(4, Math.floor(item.indent / 2)) * 16}px` } : undefined}
              >
                {renderInline(item.text, onNavigateAnchor)}
              </li>
            ))}
          </ListTag>
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^(#{1,6}\s|`{3,}|~{3,}|>|[-*+]\s|\d+\.\s|(\*{3,}|-{3,}|_{3,})$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      elements.push(
        <p key={`p-${i}`} className="my-3 text-sm leading-relaxed text-[var(--text-primary)]">
          {renderInline(paraLines.join(" "), onNavigateAnchor)}
        </p>
      );
    }

    return <article className="select-text">{elements}</article>;
  }
);
