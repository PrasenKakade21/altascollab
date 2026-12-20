import { useState, type ReactNode } from 'react';
import { Check, CheckSquare, Copy, ExternalLink, Square } from 'lucide-react';

interface MarkdownViewerProps {
  content: string;
  className?: string;
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https?:\/\/.+/i.test(trimmed);
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  return (
    <div className="my-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-100/80 dark:bg-neutral-900">
        <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-neutral-400">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded hover:bg-slate-200/70 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono text-slate-800 dark:text-neutral-200 overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders inline Markdown tokens safely as React elements (no dangerouslySetInnerHTML).
 * Supports inline code, links (http/https only), bold, and italic.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Order matters: code span -> link -> bold -> italic
  const tokenRegex =
    /(`[^`\n]+`)|(\[[^\]]+\]\(([^)\s]+)\))|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\n]+\*)|(_[^_\n]+_)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (match[1]) {
      // Inline code
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 text-[0.85em] font-mono rounded bg-slate-100 text-slate-800 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-200 dark:border-neutral-700"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      // Link [label](url)
      const labelEnd = token.indexOf('](');
      const label = token.slice(1, labelEnd);
      const url = match[3] || '';
      if (isSafeHttpUrl(url)) {
        nodes.push(
          <a
            key={key}
            href={url.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 underline decoration-blue-600/30 dark:decoration-blue-400/30 hover:decoration-current break-words"
          >
            <span>{label}</span>
            <ExternalLink className="w-3 h-3 inline shrink-0 opacity-70" aria-hidden="true" />
          </a>
        );
      } else {
        nodes.push(
          <span key={key} className="text-slate-700 dark:text-neutral-300">
            {label}
          </span>
        );
      }
    } else if (match[4] || match[5]) {
      // Bold
      nodes.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-neutral-100">
          {renderInline(token.slice(2, -2), key)}
        </strong>
      );
    } else if (match[6] || match[7]) {
      // Italic
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), key)}
        </em>
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function MarkdownViewer({ content, className = '' }: MarkdownViewerProps) {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing fence
      blocks.push(
        <CodeBlock
          key={`block-${blockKey++}`}
          language={language}
          code={codeLines.join('\n')}
        />
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`block-${blockKey++}`}
          className="my-4 border-slate-200 dark:border-neutral-800"
        />
      );
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const key = `block-${blockKey++}`;
      if (level === 1) {
        blocks.push(
          <h1
            key={key}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-neutral-100 mt-5 mb-2 first:mt-0 pb-1.5 border-b border-slate-200 dark:border-neutral-800"
          >
            {renderInline(text, key)}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={key}
            className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-neutral-100 mt-4 mb-1.5 first:mt-0"
          >
            {renderInline(text, key)}
          </h2>
        );
      } else {
        blocks.push(
          <h3
            key={key}
            className="font-display text-sm font-semibold text-slate-800 dark:text-neutral-200 mt-3.5 mb-1 first:mt-0"
          >
            {renderInline(text, key)}
          </h3>
        );
      }
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const key = `block-${blockKey++}`;
      blocks.push(
        <blockquote
          key={key}
          className="my-3 pl-3.5 py-1.5 border-l-2 border-blue-500/60 dark:border-blue-400/60 bg-slate-50/70 dark:bg-neutral-800/40 rounded-r text-sm text-slate-700 dark:text-neutral-300 space-y-1"
        >
          {quoteLines.map((qLine, qi) => (
            <p key={`${key}-q-${qi}`}>{renderInline(qLine, `${key}-q-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list or task checklist
    if (/^[-*]\s+/.test(trimmed)) {
      const items: { text: string; checked: boolean | null }[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const rawItem = lines[i].trim().replace(/^[-*]\s+/, '');
        const checkMatch = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
        if (checkMatch) {
          items.push({
            checked: checkMatch[1].toLowerCase() === 'x',
            text: checkMatch[2],
          });
        } else {
          items.push({ checked: null, text: rawItem });
        }
        i++;
      }
      const key = `block-${blockKey++}`;
      const isChecklist = items.some((it) => it.checked !== null);
      blocks.push(
        <ul
          key={key}
          className={`my-2.5 space-y-1.5 text-sm text-slate-700 dark:text-neutral-300 ${
            isChecklist ? 'list-none pl-0' : 'list-disc pl-5'
          }`}
        >
          {items.map((item, idx) => {
            const itemKey = `${key}-li-${idx}`;
            if (item.checked !== null) {
              return (
                <li key={itemKey} className="flex items-start gap-2">
                  {item.checked ? (
                    <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400 dark:text-neutral-500 shrink-0 mt-0.5" />
                  )}
                  <span
                    className={
                      item.checked
                        ? 'line-through text-slate-400 dark:text-neutral-500'
                        : 'text-slate-700 dark:text-neutral-300'
                    }
                  >
                    {renderInline(item.text, itemKey)}
                  </span>
                </li>
              );
            }
            return (
              <li key={itemKey} className="leading-relaxed">
                {renderInline(item.text, itemKey)}
              </li>
            );
          })}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      const key = `block-${blockKey++}`;
      blocks.push(
        <ol
          key={key}
          className="my-2.5 list-decimal pl-5 space-y-1.5 text-sm text-slate-700 dark:text-neutral-300"
        >
          {items.map((item, idx) => {
            const itemKey = `${key}-ol-${idx}`;
            return (
              <li key={itemKey} className="leading-relaxed">
                {renderInline(item, itemKey)}
              </li>
            );
          })}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        cur.startsWith('>') ||
        /^(#{1,3})\s+/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const key = `block-${blockKey++}`;
    blocks.push(
      <p
        key={key}
        className="my-2 text-sm leading-relaxed text-slate-700 dark:text-neutral-300 first:mt-0 last:mb-0"
      >
        {paraLines.map((pLine, pi) => (
          <span key={`${key}-p-${pi}`}>
            {pi > 0 && <br />}
            {renderInline(pLine, `${key}-p-${pi}`)}
          </span>
        ))}
      </p>
    );
  }

  return <div className={`min-w-0 break-words ${className}`}>{blocks}</div>;
}
