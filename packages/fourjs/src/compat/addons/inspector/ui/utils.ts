type BrowserInstance<Name extends string, Headless> =
  typeof globalThis extends Record<Name, { prototype: infer Instance }>
    ? Instance
    : Headless;

/** Resolved to HTMLElement when the consumer includes the browser DOM library. */
export type InspectorElementLike = BrowserInstance<
  "HTMLElement",
  HeadlessInspectorElement
>;

/** Resolved to HTMLInputElement when the consumer includes the browser DOM library. */
export type InspectorInput = BrowserInstance<
  "HTMLInputElement",
  HeadlessInspectorElement & {
    type: string;
    min: string;
    max: string;
    step: string;
    value: string;
    valueAsNumber: number;
    checked: boolean;
  }
>;

type InspectorCanvasContext = BrowserInstance<
  "CanvasRenderingContext2D",
  {
    strokeStyle: string;
    clearRect(x: number, y: number, width: number, height: number): void;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    stroke(): void;
    drawImage(
      source: object,
      x: number,
      y: number,
      width: number,
      height: number,
    ): void;
  }
>;

/** Image sources that the inspector canvas can draw. */
export type InspectorCanvasSource = Parameters<
  InspectorCanvasContext["drawImage"]
>[0];

/** Resolved to HTMLCanvasElement when the consumer includes the browser DOM library. */
export type InspectorCanvas = BrowserInstance<
  "HTMLCanvasElement",
  HeadlessInspectorElement & {
    width: number;
    height: number;
    getContext?(kind: "2d"): InspectorCanvasContext | null;
  }
>;

type InspectorElements = {
  button: BrowserInstance<
    "HTMLButtonElement",
    HeadlessInspectorElement & { type: string }
  >;
  input: InspectorInput;
  select: BrowserInstance<
    "HTMLSelectElement",
    HeadlessInspectorElement & { value: string }
  >;
  option: BrowserInstance<
    "HTMLOptionElement",
    HeadlessInspectorElement & { value: string }
  >;
  canvas: InspectorCanvas;
  div: InspectorElementLike;
  section: InspectorElementLike;
  span: InspectorElementLike;
};

/** Minimal element data used when inspector state is exercised without a document. */
export class HeadlessInspectorElement extends EventTarget {
  readonly tagName: string;
  className: string;
  readonly style: Record<string, string> = {};
  hidden = false;
  readonly children: HeadlessInspectorElement[] = [];
  private readonly attributes = new Map<string, string>();
  private text = "";

  constructor(tag: string, className: string) {
    super();
    this.tagName = tag.toUpperCase();
    this.className = className;
  }

  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(text: string) {
    this.text = text ?? "";
    this.children.length = 0;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: HeadlessInspectorElement): HeadlessInspectorElement {
    this.children.push(child);
    return child;
  }

  removeChild(child: HeadlessInspectorElement): HeadlessInspectorElement {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    return child;
  }
}

/** Creates a browser widget or its headless state representation. */
export function createInspectorElement<Tag extends keyof InspectorElements>(
  tag: Tag,
  className = "",
): InspectorElements[Tag] {
  const doc = (
    globalThis as {
      document?: { createElement(tag: string): { className: string } };
    }
  ).document;
  if (typeof doc?.createElement === "function") {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    return element as InspectorElements[Tag];
  }
  return new HeadlessInspectorElement(tag, className) as InspectorElements[Tag];
}

/** Creates a styled value `<span>` element holding formatted inspector text. */
export function createValueSpan(text = ""): InspectorElementLike {
  const span = createInspectorElement("span", "inspector-value");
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
    Math.max(0, Math.floor(Math.log(bytes) / Math.log(k))),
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
  const row = createInspectorElement("div", "inspector-info");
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
