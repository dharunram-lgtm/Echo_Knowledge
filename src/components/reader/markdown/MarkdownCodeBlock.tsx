import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

interface MarkdownCodeBlockProps {
  language: string;
  code: string;
}

const KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while",
  "import", "export", "from", "type", "interface", "class", "extends",
  "async", "await", "try", "catch", "throw", "new", "true", "false", "null",
  "undefined", "fn", "pub", "struct", "enum", "impl", "match", "use", "mod",
  "mut", "self", "Self", "def", "None", "True", "False", "SELECT", "FROM",
  "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "DELETE", "CREATE", "TABLE",
]);

function highlightCodeLine(line: string): React.ReactNode[] {
  const tokenRegex = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("//") || token.startsWith("#")) {
      parts.push(
        <span key={match.index} className="text-[var(--text-tertiary)] italic">
          {token}
        </span>
      );
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      parts.push(
        <span key={match.index} className="text-[var(--status-success)]">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      parts.push(
        <span key={match.index} className="text-[var(--status-warning)]">
          {token}
        </span>
      );
    } else if (KEYWORDS.has(token)) {
      parts.push(
        <span key={match.index} className="text-[var(--accent-primary)] font-semibold">
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts.length > 0 ? parts : ["\u00A0"];
}

export const MarkdownCodeBlock: React.FC<MarkdownCodeBlockProps> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const lines = code.split(/\r\n|\n|\r/);

  return (
    <div className="my-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] text-[var(--text-tertiary)]">
        <span className="font-mono uppercase">{language || "text"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="fluent-button py-0.5 px-2 text-[11px]"
          aria-label="Copy code block"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[var(--status-success)]" />
              <span className="text-[var(--status-success)]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-[var(--text-primary)] select-text">
        <code>
          {lines.map((line, i) => (
            <div key={i}>{highlightCodeLine(line)}</div>
          ))}
        </code>
      </pre>
    </div>
  );
};
