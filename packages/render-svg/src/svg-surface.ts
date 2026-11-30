/** The slice of an SVG element the backend writes (a DOM `Element` satisfies it). */
export interface SvgElement {
  setAttribute(name: string, value: string): void;
  appendChild(child: never): unknown;
  removeChild(child: never): unknown;
}

/** A `createElementNS`-like element factory (a DOM `Document` satisfies it). */
export interface SvgElementFactory {
  createElementNS(namespace: string, name: string): SvgElement;
}

/**
 * The structural `<svg>` root: an element that also reaches a factory through
 * `ownerDocument`, exactly as a DOM `SVGSVGElement` does.
 */
export interface SvgSurface extends SvgElement {
  readonly ownerDocument: SvgElementFactory;
}
