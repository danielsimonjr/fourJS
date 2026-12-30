interface CanvasLike {
  style: { display: string };
}

interface CanvasDocument<T extends CanvasLike> {
  createElementNS(namespace: "http://www.w3.org/1999/xhtml", name: "canvas"): T;
}

// Preserve the standard browser overload without requiring DOM types in Node.
type BrowserDocument = typeof globalThis extends { document: infer D }
  ? D
  : never;
type BrowserCanvas = typeof globalThis extends {
  HTMLCanvasElement: { prototype: infer T };
}
  ? T
  : CanvasLike;

/** Create a block canvas using the current browser document. */
export function createCanvasElement(): BrowserCanvas;
/** Creates a block canvas in the supplied browser document. */
export function createCanvasElement(document: BrowserDocument): BrowserCanvas;
/** Creates a block canvas through a structural document supplied by the host. */
export function createCanvasElement<T extends CanvasLike>(
  document: CanvasDocument<T>,
): T;
export function createCanvasElement(
  document?: CanvasDocument<CanvasLike>,
): CanvasLike {
  const host =
    document ??
    (globalThis as { document?: CanvasDocument<CanvasLike> }).document;
  if (!host) throw new Error("Canvas creation requires a document.");
  const canvas = host.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.style.display = "block";
  return canvas;
}
