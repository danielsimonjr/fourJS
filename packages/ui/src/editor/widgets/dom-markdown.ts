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
    /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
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
      if (SAFE_LINK_SCHEME.test(href)) {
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

const BULLET_LIST_RE = /^[-*]\s+(.*)$/;
const ORDERED_LIST_RE = /^\d+\.\s+(.*)$/;

function isBlockStarter(lines: readonly string[], index: number): boolean {
  const trimmed = lines[index].trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith("```") ||
    /^#{1,3}\s+/.test(trimmed) ||
    /^-{3,}$/.test(trimmed) ||
    /^\*{3,}$/.test(trimmed) ||
    BULLET_LIST_RE.test(trimmed) ||
    ORDERED_LIST_RE.test(trimmed)
  ) {
    return true;
  }
  return (
    trimmed.includes("|") &&
    index + 1 < lines.length &&
    parseTableDelimiter(lines[index + 1]) !== null
  );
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

    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      parseTableDelimiter(lines[i + 1]) !== null
    ) {
      const headerCells = splitTableRow(line);
      const aligns = parseTableDelimiter(lines[i + 1])!;
      i += 2;
      const table = doc.createElement("table");
      table.className = "four-editor-md-table";
      const thead = doc.createElement("thead");
      const headRow = doc.createElement("tr");
      for (let c = 0; c < headerCells.length; c++) {
        const th = doc.createElement("th");
        if (aligns[c]) th.style.textAlign = aligns[c];
        appendInlineMarkdown(doc, th, headerCells[c]);
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = doc.createElement("tbody");
      while (i < lines.length && lines[i].trim().includes("|")) {
        const rowCells = splitTableRow(lines[i]);
        const tr = doc.createElement("tr");
        const cols = Math.max(headerCells.length, rowCells.length);
        for (let c = 0; c < cols; c++) {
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
      continue;
    }

    const isBullet = BULLET_LIST_RE.test(trimmed);
    const isOrdered = !isBullet && ORDERED_LIST_RE.test(trimmed);
    if (isBullet || isOrdered) {
      const list = doc.createElement(isBullet ? "ul" : "ol");
      list.className = "four-editor-md-list";
      const pattern = isBullet ? BULLET_LIST_RE : ORDERED_LIST_RE;
      while (i < lines.length) {
        const m = pattern.exec(lines[i].trim());
        if (!m) break;
        const li = doc.createElement("li");
        appendInlineMarkdown(doc, li, m[1]);
        list.appendChild(li);
        i++;
      }
      container.appendChild(list);
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length && !isBlockStarter(lines, i)) {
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
