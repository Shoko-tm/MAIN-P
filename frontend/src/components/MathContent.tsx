import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

export interface MathContentProps {
  content: string;
  images?: string[];
  className?: string;
}

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'div',
  'code',
  'pre',
  'blockquote',
  'hr',
  'img',
  'a',
]);

const FORBIDDEN_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  img: new Set(['src', 'alt', 'title', 'width', 'height', 'loading', 'class']),
  a: new Set(['href', 'title', 'target', 'rel']),
  table: new Set(['class']),
  td: new Set(['colspan', 'rowspan', 'class']),
  th: new Set(['colspan', 'rowspan', 'class']),
  span: new Set(['class']),
  div: new Set(['class']),
};

function isSafeUrl(url: string, allowRelativeOnly = false): boolean {
  const trimmed = url.trim();
  const normalized = trimmed.replace(/\s+/g, '').toLowerCase();
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  ) {
    return false;
  }
  if (allowRelativeOnly) {
    return (
      trimmed.startsWith('/') ||
      trimmed.startsWith('./') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://')
    );
  }
  return true;
}

function sanitizeHtmlFragment(rawHtml: string): { sanitized: string; embeddedImgSrcs: Set<string> } {
  const embeddedImgSrcs = new Set<string>();
  if (!rawHtml) {
    return { sanitized: '', embeddedImgSrcs };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) {
    return { sanitized: '', embeddedImgSrcs };
  }

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return doc.createTextNode(node.textContent ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (FORBIDDEN_SUBTREE_TAGS.has(tag)) {
      return null;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      const frag = doc.createDocumentFragment();
      for (const child of Array.from(el.childNodes)) {
        const cleanedChild = cleanNode(child);
        if (cleanedChild) {
          frag.appendChild(cleanedChild);
        }
      }
      return frag;
    }

    const safeEl = doc.createElement(tag);
    const allowedForTag = ALLOWED_ATTRS[tag];
    if (allowedForTag) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || !allowedForTag.has(name)) {
          continue;
        }
        if ((name === 'src' || name === 'href') && !isSafeUrl(attr.value, name === 'src')) {
          continue;
        }
        safeEl.setAttribute(name, attr.value);
      }
    }

    if (tag === 'img') {
      const src = safeEl.getAttribute('src');
      if (!src) {
        return null;
      }
      embeddedImgSrcs.add(src);
      if (!safeEl.getAttribute('loading')) {
        safeEl.setAttribute('loading', 'lazy');
      }
    }

    if (tag === 'a' && safeEl.getAttribute('target') === '_blank') {
      safeEl.setAttribute('rel', 'noopener noreferrer');
    }

    for (const child of Array.from(el.childNodes)) {
      const cleanedChild = cleanNode(child);
      if (cleanedChild) {
        safeEl.appendChild(cleanedChild);
      }
    }
    return safeEl;
  };

  const container = doc.createElement('div');
  for (const child of Array.from(root.childNodes)) {
    const cleaned = cleanNode(child);
    if (cleaned) {
      container.appendChild(cleaned);
    }
  }

  return { sanitized: container.innerHTML, embeddedImgSrcs };
}

interface MathSegment {
  type: 'text' | 'math';
  value: string;
  displayMode: boolean;
}

function splitMathSegments(input: string): MathSegment[] {
  const segments: MathSegment[] = [];
  let cursor = 0;
  let textStart = 0;

  while (cursor < input.length) {
    if (input[cursor] === '\\' && cursor + 1 < input.length && input[cursor + 1] === '$') {
      cursor += 2;
      continue;
    }

    if (input[cursor] === '$') {
      const isDisplay = input[cursor + 1] === '$';
      const delimiter = isDisplay ? '$$' : '$';
      const openEnd = cursor + delimiter.length;

      let closeIdx = -1;
      let scan = openEnd;
      while (scan < input.length) {
        if (input[scan] === '\\' && scan + 1 < input.length) {
          scan += 2;
          continue;
        }
        if (isDisplay) {
          if (input[scan] === '$' && input[scan + 1] === '$') {
            closeIdx = scan;
            break;
          }
        } else if (input[scan] === '$') {
          closeIdx = scan;
          break;
        }
        scan += 1;
      }

      if (closeIdx !== -1 && closeIdx > openEnd) {
        if (cursor > textStart) {
          segments.push({
            type: 'text',
            value: input.slice(textStart, cursor).replace(/\\\$/g, '$'),
            displayMode: false,
          });
        }
        segments.push({
          type: 'math',
          value: input.slice(openEnd, closeIdx),
          displayMode: isDisplay,
        });
        cursor = closeIdx + delimiter.length;
        textStart = cursor;
        continue;
      }
    }

    cursor += 1;
  }

  if (textStart < input.length) {
    segments.push({
      type: 'text',
      value: input.slice(textStart).replace(/\\\$/g, '$'),
      displayMode: false,
    });
  }

  return segments;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function parsePipeCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) {
    return false;
  }
  const cells = parsePipeCells(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function convertMarkdownTables(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    if (
      i + 1 < lines.length &&
      lines[i].includes('|') &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      const headers = parsePipeCells(lines[i]);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parsePipeCells(lines[i]));
        i += 1;
      }
      const thead =
        '<thead><tr>' +
        headers
          .map(
            (h) =>
              `<th class="border border-slate-200 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-700">${h}</th>`,
          )
          .join('') +
        '</tr></thead>';
      const tbody =
        '<tbody>' +
        rows
          .map(
            (row) =>
              '<tr>' +
              row
                .map((c) => `<td class="border border-slate-200 px-3 py-1.5">${c}</td>`)
                .join('') +
              '</tr>',
          )
          .join('') +
        '</tbody>';
      out.push(
        `<table class="my-2 w-full border-collapse rounded-lg border border-slate-200 text-sm">${thead}${tbody}</table>`,
      );
      continue;
    }
    out.push(lines[i]);
    i += 1;
  }

  return out.join('\n');
}

function convertSafeMarkdownToHtml(raw: string): string {
  let text = convertMarkdownTables(raw);

  // Markdown images: ![alt](url)
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, url: string) => {
    const safeAlt = escapeHtmlAttr(alt || 'Иллюстрация к задаче');
    const safeSrc = escapeHtmlAttr(url.trim());
    return `<img src="${safeSrc}" alt="${safeAlt}" loading="lazy" class="my-2 max-h-64 max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1.5" />`;
  });

  // Markdown bold: **text**
  text = text.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');

  return text;
}

function renderHtmlWithKaTeX(rawContent: string): { html: string; embeddedImgSrcs: Set<string> } {
  const segments = splitMathSegments(rawContent);
  const placeholders = new Map<string, string>();
  let combinedRaw = '';

  segments.forEach((seg, index) => {
    if (seg.type === 'text') {
      combinedRaw += seg.value;
    } else {
      const token = `__KATEX_PLACEHOLDER_${index}__`;
      const rendered = katex.renderToString(seg.value.trim(), {
        displayMode: seg.displayMode,
        throwOnError: false,
        strict: false,
        output: 'htmlAndMathml',
      });
      placeholders.set(token, rendered);
      combinedRaw += token;
    }
  });

  const withMarkdown = convertSafeMarkdownToHtml(combinedRaw);
  const hasBlockHtml = /<(?:p|div|table|ul|ol|li|tr|td|th|br)\b/i.test(withMarkdown);
  const combinedHtml = hasBlockHtml
    ? withMarkdown.replace(/\n(?![^<]*<\/(?:table|thead|tbody|tr)>)/g, '<br />')
    : withMarkdown.replace(/\n/g, '<br />');

  const { sanitized, embeddedImgSrcs } = sanitizeHtmlFragment(combinedHtml);
  let finalHtml = sanitized;
  for (const [token, katexMarkup] of placeholders.entries()) {
    finalHtml = finalHtml.replace(token, () => katexMarkup);
  }

  return { html: finalHtml, embeddedImgSrcs };
}

export function MathContent({ content, images, className = '' }: MathContentProps) {
  const { html, extraImages } = useMemo(() => {
    const { html: renderedHtml, embeddedImgSrcs } = renderHtmlWithKaTeX(content ?? '');
    const deduplicated = (images ?? []).filter(
      (imgUrl) => Boolean(imgUrl) && isSafeUrl(imgUrl, true) && !embeddedImgSrcs.has(imgUrl),
    );
    return { html: renderedHtml, extraImages: deduplicated };
  }, [content, images]);

  return (
    <div className={`math-content leading-relaxed text-slate-800 ${className}`.trim()}>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {extraImages.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-3">
          {extraImages.map((src, idx) => (
            <img
              key={`${src}-${idx}`}
              src={src}
              alt={`Иллюстрация к задаче ${idx + 1}`}
              loading="lazy"
              className="max-h-72 max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1.5"
            />
          ))}
        </div>
      )}
    </div>
  );
}
