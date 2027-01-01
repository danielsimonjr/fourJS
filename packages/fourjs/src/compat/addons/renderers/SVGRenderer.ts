import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import { Object3D } from "../../object3d.js";
import { Projector, RenderableFace } from "./Projector.js";

/** Lightweight structural SVG element surface working in both browsers and headless Node. */
export interface SvgElementLike {
  readonly tagName: string;
  readonly style: Record<string, string>;
  readonly childNodes: SvgElementLike[];
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  appendChild(child: SvgElementLike): SvgElementLike;
  removeChild(child: SvgElementLike): SvgElementLike;
}

interface HostSvgDocument {
  createElementNS(ns: string, tag: string): SvgElementLike;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function createElement(tag: string): SvgElementLike {
  const hostDoc = (globalThis as { document?: HostSvgDocument }).document;
  if (hostDoc && typeof hostDoc.createElementNS === "function") {
    return hostDoc.createElementNS(SVG_NS, tag);
  }
  const attrs = new Map<string, string>();
  const children: SvgElementLike[] = [];
  const node: SvgElementLike = {
    tagName: tag,
    style: Object.create(null) as Record<string, string>,
    childNodes: children,
    setAttribute(name: string, value: string) {
      attrs.set(name, String(value));
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    appendChild(child: SvgElementLike) {
      children.push(child);
      return child;
    },
    removeChild(child: SvgElementLike) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      return child;
    },
  };
  return node;
}

function colorToCss(c: Color): string {
  const r = Math.max(0, Math.min(255, Math.round(c.r * 255)));
  const g = Math.max(0, Math.min(255, Math.round(c.g * 255)));
  const b = Math.max(0, Math.min(255, Math.round(c.b * 255)));
  return `rgb(${r},${g},${b})`;
}

/** Scene graph wrapper carrying an arbitrary SVG node rendered by {@link SVGRenderer}. */
export class SVGObject extends Object3D {
  readonly isSVGObject = true;
  override type = "SVGObject";
  readonly node: object;

  constructor(node: object) {
    super();
    this.node = node;
  }
}

/** SVG software/DOM renderer projecting compatibility scenes into retained `<path>` primitives. */
export class SVGRenderer {
  readonly domElement: SvgElementLike;
  autoClear = true;
  sortObjects = true;
  sortElements = true;
  overdraw = 0.5;
  readonly info = {
    render: {
      vertices: 0,
      faces: 0,
    },
  };

  readonly #projector = new Projector();
  readonly #clearColor = new Color(0x000000);
  #clearAlpha = 0;
  #width = 0;
  #height = 0;
  #widthHalf = 0;
  #heightHalf = 0;
  #quality: "low" | "high" = "high";
  #precision: number | null = null;

  constructor() {
    this.domElement = createElement("svg");
    this.domElement.setAttribute("xmlns", SVG_NS);
  }

  /** Sets the output quality mode (`"low"` or `"high"`). */
  setQuality(quality: "low" | "high"): void {
    this.#quality = quality;
  }

  /** Sets the clear color and alpha applied to the SVG root background. */
  setClearColor(color: ColorRepresentation, alpha = 1): void {
    this.#clearColor.set(color);
    this.#clearAlpha = alpha;
  }

  /** Returns the current clear color. */
  getClearColor(): Color {
    return this.#clearColor;
  }

  /** Returns the current clear alpha. */
  getClearAlpha(): number {
    return this.#clearAlpha;
  }

  /** Sets decimal coordinate precision for emitted SVG path coordinates. */
  setPrecision(precision: number): void {
    this.#precision = precision;
  }

  /** Removes all child primitives from {@link domElement}. */
  clear(): void {
    while (this.domElement.childNodes.length > 0) {
      this.domElement.removeChild(this.domElement.childNodes[0]);
    }
  }

  /** Resizes the SVG viewport and updates its centered `viewBox`. */
  setSize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    this.#widthHalf = width / 2;
    this.#heightHalf = height / 2;
    this.domElement.setAttribute(
      "viewBox",
      `${-this.#widthHalf} ${-this.#heightHalf} ${width} ${height}`,
    );
    this.domElement.setAttribute("width", String(width));
    this.domElement.setAttribute("height", String(height));
  }

  /** Returns the current renderer pixel dimensions. */
  getSize(): { width: number; height: number } {
    return { width: this.#width, height: this.#height };
  }

  #fmt(value: number): string {
    return this.#precision !== null
      ? value.toFixed(this.#precision)
      : String(value);
  }

  /** Projects {@link scene} through {@link camera} and updates SVG `<path>` elements. */
  render(scene: Object3D, camera: Camera): void {
    if (this.autoClear) this.clear();
    if (this.#clearAlpha > 0) {
      this.domElement.style.backgroundColor = colorToCss(this.#clearColor);
    }
    this.domElement.setAttribute(
      "shape-rendering",
      this.#quality === "low" ? "crispEdges" : "geometricPrecision",
    );

    const data = this.#projector.projectScene(
      scene,
      camera,
      this.sortObjects,
      this.sortElements,
    );
    this.info.render.vertices = 0;
    this.info.render.faces = 0;

    for (const element of data.elements) {
      if (!(element instanceof RenderableFace)) continue;
      const x1 = element.v1.positionScreen.x * this.#widthHalf;
      const y1 = -element.v1.positionScreen.y * this.#heightHalf;
      const x2 = element.v2.positionScreen.x * this.#widthHalf;
      const y2 = -element.v2.positionScreen.y * this.#heightHalf;
      const x3 = element.v3.positionScreen.x * this.#widthHalf;
      const y3 = -element.v3.positionScreen.y * this.#heightHalf;

      const path = createElement("path");
      path.setAttribute(
        "d",
        `M${this.#fmt(x1)},${this.#fmt(y1)}L${this.#fmt(x2)},${this.#fmt(y2)}L${this.#fmt(x3)},${this.#fmt(y3)}z`,
      );
      const mat = element.material as {
        color?: Color;
        opacity?: number;
      } | null;
      const fill = mat?.color ? colorToCss(mat.color) : "#ffffff";
      const opacity = typeof mat?.opacity === "number" ? mat.opacity : 1;
      path.setAttribute("fill", fill);
      path.setAttribute("fill-opacity", String(opacity));
      this.domElement.appendChild(path);
      this.info.render.vertices += 3;
      this.info.render.faces += 1;
    }
  }
}
