/**
 * Markdown renderer using DOM nodes for editor hover cards,
 * suggest documentation panes, and signature help descriptions.
 *
 * Every text node is inserted strictly via `textContent`. Untrusted HTML tags
 * remain literal escaped text, and link URLs are restricted to `http:`,
 * `https:`, and `mailto:` schemes.
 */

import type { IMarkdownString } from "../model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../view/dom-renderer.js";

const SAFE_LINK_SCHEME = /^(?:https?:|mailto:)/i;

/** Removes all element and text children of `parent`. */
export function clearElementChildren(parent: EditorDOMElementLike): void {
  while (parent.children.length > 0) {
    const last = parent.children[parent.children.length - 1];
    last.remove();
  }
  parent.textContent = null;
}

/** Appends inline formatted Markdown spans (`code`, **bold**, *italic*, [label](url)) safely. */
function appendInlineMarkdown(
  doc: EditorDOMDocumentLike,
  parent: EditorDOMElementLike,
  text: string,
): void {
  const tokenPattern =
    /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^[\]]+)\]\(([^)\r\n]{1,2000})\)/g;
  let lastIndex = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const plain = doc.createElement("span");
      plain.textContent = text.slice(lastIndex, idx);
      parent.appendChild(plain);
    }

    if (match[1] !== undefined) {
      const codeEl = doc.createElement("code");
      codeEl.className = "four-editor-md-code";
      codeEl.textContent = match[1];
      parent.appendChild(codeEl);
    } else if (match[2] !== undefined) {
      const strongEl = doc.createElement("strong");
      strongEl.textContent = match[2];
      parent.appendChild(strongEl);
    } else if (match[3] !== undefined) {
      const emEl = doc.createElement("em");
      emEl.textContent = match[3];
      parent.appendChild(emEl);
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const label = match[4];
      const href = match[5];
      if (SAFE_LINK_SCHEME.test(href) && !/[\s\p{Cc}]/u.test(href)) {
        const linkEl = doc.createElement("a");
        linkEl.className = "four-editor-md-link";
        linkEl.setAttribute("href", href);
        linkEl.setAttribute("target", "_blank");
        linkEl.setAttribute("rel", "noopener noreferrer");
        linkEl.textContent = label;
        parent.appendChild(linkEl);
      } else {
        const span = doc.createElement("span");
        span.textContent = label;
        parent.appendChild(span);
      }
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    const tail = doc.createElement("span");
    tail.textContent = text.slice(lastIndex);
    parent.appendChild(tail);
  }
}

type ColumnAlign = "left" | "center" | "right" | undefined;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (trimmed[i] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableDelimiter(line: string): ColumnAlign[] | null {
  if (!line.includes("|")) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns: ColumnAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    aligns.push(
      left && right ? "center" : right ? "right" : left ? "left" : undefined,
    );
  }
  return aligns;
}

const LIST_MARKER = /^([ \t]*)(?:[-+*]|(\d{1,9})\.)[ \t]+(.*)$/;
const MAX_LIST_DEPTH = 8;
const MAX_TABLE_CELLS = 4096;

interface ListItem {
  indent: number;
  start: number | undefined;
  text: string;
}

function parseListItem(line: string | undefined): ListItem | undefined {
  if (line === undefined) return undefined;
  const match = LIST_MARKER.exec(line);
  if (!match) return undefined;
  let indent = 0;
  for (const character of match[1]) {
    indent += character === "\t" ? 4 - (indent % 4) : 1;
  }
  return {
    indent,
    start: match[2] === undefined ? undefined : Number(match[2]),
    text: match[3].trimEnd(),
  };
}

function isNonTableBlockStart(trimmed: string): boolean {
  return (
    trimmed.length === 0 ||
    trimmed.startsWith("```") ||
    /^#{1,3}\s+/.test(trimmed) ||
    /^-{3,}$/.test(trimmed) ||
    /^\*{3,}$/.test(trimmed) ||
    LIST_MARKER.test(trimmed)
  );
}

function tableHeading(line: string, nextLine: string | undefined) {
  if (!line.includes("|") || nextLine === undefined) return undefined;
  const aligns = parseTableDelimiter(nextLine);
  if (!aligns || aligns.length > MAX_TABLE_CELLS) return undefined;
  const cells = splitTableRow(line);
  return cells.length === aligns.length ? { cells, aligns } : undefined;
}

function appendLiteralParagraph(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  lines: readonly string[],
): void {
  const paragraph = doc.createElement("p");
  paragraph.className = "four-editor-md-p";
  paragraph.textContent = lines.join("\n");
  container.appendChild(paragraph);
}

function appendList(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  lines: readonly string[],
  index: number,
  first: ListItem,
  depth: number,
): number {
  const ordered = first.start !== undefined;
  const list = doc.createElement(ordered ? "ol" : "ul");
  list.className = "four-editor-md-list";
  if (first.start !== undefined && first.start !== 1) {
    list.setAttribute("start", String(first.start));
  }
  container.appendChild(list);
  let item: ListItem | undefined = first;
  while (
    item &&
    item.indent === first.indent &&
    (item.start !== undefined) === ordered
  ) {
    const child = doc.createElement("li");
    appendInlineMarkdown(doc, child, item.text);
    list.appendChild(child);
    item = parseListItem(lines[++index]);
    while (item && item.indent > first.indent) {
      if (depth < MAX_LIST_DEPTH) {
        index = appendList(doc, child, lines, index, item, depth + 1);
        item = parseListItem(lines[index]);
      } else {
        const overflow = index;
        do {
          item = parseListItem(lines[++index]);
        } while (item && item.indent > first.indent);
        appendLiteralParagraph(doc, child, lines.slice(overflow, index));
      }
    }
  }
  return index;
}

function renderSingleMarkdownBlock(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  raw: string,
): void {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const pre = doc.createElement("pre");
      pre.className = "four-editor-md-pre";
      if (lang.length > 0) {
        pre.setAttribute("data-lang", lang);
      }
      const code = doc.createElement("code");
      code.textContent = codeLines.join("\n");
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    if (/^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed)) {
      const hr = doc.createElement("div");
      hr.className = "four-editor-md-hr";
      hr.setAttribute("role", "separator");
      container.appendChild(hr);
      i++;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const heading = doc.createElement("div");
      heading.className = `four-editor-md-h${headingMatch[1].length}`;
      appendInlineMarkdown(doc, heading, headingMatch[2]);
      container.appendChild(heading);
      i++;
      continue;
    }

    const header = tableHeading(line, lines[i + 1]);
    if (header) {
      const { cells: headerCells, aligns } = header;
      const width = headerCells.length;
      i += 2;
      const table = doc.createElement("table");
      table.className = "four-editor-md-table";
      const thead = doc.createElement("thead");
      const headRow = doc.createElement("tr");
      for (let c = 0; c < width; c++) {
        const th = doc.createElement("th");
        if (aligns[c]) th.style.textAlign = aligns[c];
        appendInlineMarkdown(doc, th, headerCells[c]);
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = doc.createElement("tbody");
      const firstRow = i;
      const rowLimit = firstRow + Math.floor(MAX_TABLE_CELLS / width) - 1;
      while (
        i < rowLimit &&
        i < lines.length &&
        lines[i].includes("|") &&
        !isNonTableBlockStart(lines[i].trim())
      ) {
        const rowCells = splitTableRow(lines[i]);
        const tr = doc.createElement("tr");
        for (let c = 0; c < width; c++) {
          const td = doc.createElement("td");
          if (aligns[c]) td.style.textAlign = aligns[c];
          appendInlineMarkdown(doc, td, rowCells[c] ?? "");
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
        i++;
      }
      table.appendChild(tbody);
      container.appendChild(table);
      const overflow = i;
      while (
        i < lines.length &&
        lines[i].includes("|") &&
        !isNonTableBlockStart(lines[i].trim())
      ) {
        i++;
      }
      if (i > overflow) {
        appendLiteralParagraph(doc, container, lines.slice(overflow, i));
      }
      continue;
    }

    const listItem = parseListItem(line);
    if (listItem) {
      i = appendList(doc, container, lines, i, listItem, 1);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      !isNonTableBlockStart(lines[i].trim()) &&
      !tableHeading(lines[i], lines[i + 1])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length === 0) {
      paraLines.push(lines[i]);
      i++;
    }
    const p = doc.createElement("p");
    p.className = "four-editor-md-p";
    appendInlineMarkdown(doc, p, paraLines.join("\n"));
    container.appendChild(p);
  }
}

/**
 * Safely renders one or more {@link IMarkdownString} or plain text blocks into
 * `container` using `createElement` and `textContent` only.
 */
export function renderMarkdownToElement(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  blocks: readonly (IMarkdownString | string)[],
): void {
  clearElementChildren(container);
  for (let i = 0; i < blocks.length; i++) {
    const entry = blocks[i];
    const value = typeof entry === "string" ? entry : entry.value;
    if (value.trim().length === 0) continue;
    const section = doc.createElement("div");
    section.className = "four-editor-md-block";
    renderSingleMarkdownBlock(doc, section, value);
    container.appendChild(section);
  }
}
