/** Minimal DOM-compatible element handle used by inspector widgets in browser or headless environments. */
export interface InspectorElementLike {
  tagName: string;
  className: string;
  textContent: string | null;
  style: Record<string, string>;
  hidden: boolean;
  children: InspectorElementLike[];
  appendChild(child: InspectorElementLike): InspectorElementLike;
  removeChild(child: InspectorElementLike): InspectorElementLike;
  addEventListener?(type: string, listener: (...args: unknown[]) => void): void;
  removeEventListener?(
    type: string,
    listener: (...args: unknown[]) => void,
  ): void;
}

interface DocumentLike {
  createElement(tag: string): InspectorElementLike;
}

function makeElement(tag: string, className = ""): InspectorElementLike {
  const doc = (globalThis as { document?: DocumentLike }).document;
  if (doc) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    return el;
  }
  const children: InspectorElementLike[] = [];
  return {
    tagName: tag.toUpperCase(),
    className,
    textContent: "",
    style: {},
    hidden: false,
    children,
    appendChild(child: InspectorElementLike) {
      children.push(child);
      return child;
    },
    removeChild(child: InspectorElementLike) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      return child;
    },
  };
}

/** Creates a styled value `<span>` element holding formatted inspector text. */
export function createValueSpan(text = ""): InspectorElementLike {
  const span = makeElement("span", "inspector-value");
  span.textContent = text;
  return span;
}

/** Formats a byte count into a human-readable unit string (`B`, `KB`, `MB`, `GB`). */
export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const k = 1024;
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(k)),
  );
  if (idx === 0) return `${Math.round(bytes)} B`;
  return `${(bytes / Math.pow(k, idx)).toFixed(Math.max(0, decimals))} ${units[idx]}`;
}

/** Reads the text content of an inspector element. */
export function getText(
  element: Pick<InspectorElementLike, "textContent">,
): string {
  return element.textContent ?? "";
}

/** Updates the text content of an inspector element. */
export function setText(
  element: Pick<InspectorElementLike, "textContent">,
  text: string,
): void {
  element.textContent = text;
}

/** Builds a labelled key/value inspector info row element. */
export function info(label: string, value = ""): InspectorElementLike {
  const row = makeElement("div", "inspector-info");
  row.textContent = value ? `${label}: ${value}` : label;
  return row;
}

/** Splits a camelCase or PascalCase identifier into space-separated words. */
export function splitCamelCase(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
}

/** Splits a slash-delimited hierarchy or asset path into non-empty segments. */
export function splitPath(path: string): string[] {
  return path.split("/").filter((part) => part.length > 0);
}
