/**
 * The SVG backend (§62 rung `svg`) — a retained-mode vector renderer.
 *
 * ```ts
 * const renderer = new SvgRenderer();
 * await renderer.initialize({ canvas: svgElement });
 * renderer.render(scene, views);
 * ```
 *
 * Each frame the scene's unlit triangles are projected on the CPU and written
 * as `<polygon points="…" fill="…">` children of the surface, after one
 * background `<rect>` per view that has a `clearColor`, inside a clipped group
 * per view. Line segments use stroked paths. The elements are
 * **retained**: slot *n* of the view reuses slot *n*'s element from the last
 * frame, and an attribute is written only when its text changed, so a static
 * scene costs no DOM mutation at all and two runs of one scene serialize
 * byte-identically (§33). The element count grows only when the draw count
 * does, and extras are removed.
 *
 * This package compiles without `lib.dom`; the surface is the structural
 * {@link SvgSurface}, so Node tests drive it with a recording fake.
 *
 * ## Scope (deliberate)
 *
 * Flat-shaded faces, line segments, point clouds and tinted sprites draw in painter's
 * order with no depth test, no back-face culling and no texture. Each view's
 * output sits in a retained `<g>` clipped by a `<clipPath>` of the view
 * rectangle (§48), ids `fourjs-svg-clip-<viewIndex>` (so two renderers sharing
 * one document would collide). The `points` string is allocated per triangle
 * per frame (§7b; acceptable for the SVG tier). Every other item kind is counted in {@link SvgRenderer.skippedItems}
 * and skipped, with one development warning per kind. Triangles are clipped
 * against the viewing depth interval in homogeneous coordinates.
 *
 * ## Coordinates (§7a, §48)
 *
 * The world is Y-up; SVG is Y-down. Projection maps NDC `(x, y)` to
 * `px = left + (x + 1) / 2 * width`, `py = top + (1 - y) / 2 * height`, where
 * `top = surfaceHeight - (view.y + view.height)` because view rectangles are
 * bottom-left-origin. `viewBox` is `0 0 W H` in drawing-buffer pixels.
 */

import {
  projectElements,
  type SceneElement,
  type ProjectedElement,
  type SvgSceneElementFactory,
  type SvgSceneElementOptions,
} from "./scene-elements.js";
import type { SvgElement, SvgSurface } from "./svg-surface.js";
import { FaceLighting } from "./face-lighting.js";
import { clipDepthPlane, clipLineDepth, clipVertices } from "./clip-polygon.js";
import { DEV, EventEmitter, FourError, devWarnOnce } from "@fourjs/core";
import { Matrix4, linearToSrgb } from "@fourjs/math";
import {
  getSceneBackgroundColor,
  collectUnshadowedSceneLights,
  viewLayerMask,
  buildInterpolatedRenderList,
  buildRenderList,
  buildUnculledViewRenderList,
  resolveSurfaceSize,
  type RenderInterpolation,
  type RenderItem,
  type RenderStatistics,
  type RenderTarget,
  type Renderer,
  type RendererCapabilities,
  type RendererEventMap,
  type RendererOptions,
} from "@fourjs/render";

// `@fourjs/scene` is outside this package's dependency matrix; the types are
// derived from the interface that already names them.
type Node = Parameters<Renderer["render"]>[0];
type Viewport = Parameters<Renderer["render"]>[1][number];

/** The SVG namespace, passed to `createElementNS`. */
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const LIFECYCLE_ERROR_CODE = "INVALID_APPLICATION_STATE";

/** Whether `value` has the {@link SvgSurface} shape. */
export function isSvgSurface(value: unknown): value is SvgSurface {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const owner = candidate["ownerDocument"] as Record<string, unknown> | null;
  return (
    typeof candidate["setAttribute"] === "function" &&
    typeof candidate["appendChild"] === "function" &&
    typeof candidate["removeChild"] === "function" &&
    typeof owner === "object" &&
    owner !== null &&
    typeof owner["createElementNS"] === "function"
  );
}

/** Stroke geometry in SVG user units, applied to native line segments. */
export interface SvgLineStyle {
  readonly width?: number;
  readonly cap?: "butt" | "round" | "square";
  readonly dash?: readonly [number, number];
}

/** SVG stroke width, caps and joins for a mesh's face boundaries. */
export interface SvgWireframeStyle extends Pick<SvgLineStyle, "width" | "cap"> {
  readonly join?: "round" | "miter" | "bevel";
}

function strokeGeometry(style: Pick<SvgLineStyle, "width" | "cap">): string {
  const width = style.width ?? 1,
    cap = style.cap ?? "round";
  if (
    !Number.isFinite(width) ||
    width < 0 ||
    !["butt", "round", "square"].includes(cap)
  )
    throw new RangeError(
      "Expected a finite nonnegative line width and a supported cap.",
    );
  return `stroke-width:${width};stroke-linecap:${cap}`;
}

function strokePaint(color: string, opacity: number, geometry: string): string {
  return `fill:none;stroke:${color};stroke-opacity:${num(unit(opacity))};${geometry}`;
}

type UnlitItem = Extract<RenderItem, { kind: "unlit" }>;
class ProjectedDraw {
  constructor(public item: RenderItem) {}
  coordinates = "";
  depth = 0;
  paint = "";
  opacity = 1;
  opacityStr = "1";
  renderLayer = 0;
  renderOrder = 0;
}

const quadIndices = [0, 1, 2, 0, 2, 3];
/** Merge the two faces of a native planar sprite into one translucent fill. */
function isSpriteRectangle(
  p: Float32Array,
  indices?: Uint16Array | Uint32Array,
): boolean {
  if (
    p.length !== 12 ||
    indices?.length !== 6 ||
    !indices.every((v, i) => v === quadIndices[i])
  )
    return false;
  const axisAligned =
    p[0] === p[9] && p[3] === p[6] && p[1] === p[4] && p[7] === p[10];
  return axisAligned && p[2] === p[5] && p[2] === p[8] && p[2] === p[11];
}

function compareDepth(
  a: { renderLayer: number; renderOrder: number },
  az: number,
  b: { renderLayer: number; renderOrder: number },
  bz: number,
): number {
  return (
    a.renderLayer - b.renderLayer || a.renderOrder - b.renderOrder || bz - az
  );
}

function painterOrder(a: ProjectedDraw, b: ProjectedDraw): number {
  return (
    a.renderLayer - b.renderLayer ||
    a.renderOrder - b.renderOrder ||
    b.depth - a.depth
  );
}

/**
 * Stable descending sort of `order[0..count)` by `depths[idx]` (far to near).
 * Uses 16-element insertion sort + bottom-up merge sort over typed arrays with
 * zero JS comparator calls and zero allocations.
 */
function stableSortDescByDepth(
  order: Int32Array,
  tmp: Int32Array,
  depths: Float64Array,
  count: number,
): Int32Array {
  const RUN = 16;
  for (let start = 0; start < count; start += RUN) {
    const end = start + RUN < count ? start + RUN : count;
    for (let i = start + 1; i < end; i += 1) {
      const idx = order[i];
      const d = depths[idx];
      let j = i - 1;
      while (j >= start && d > depths[order[j]]) {
        order[j + 1] = order[j];
        j -= 1;
      }
      order[j + 1] = idx;
    }
  }
  let src = order;
  let dst = tmp;
  for (let width = RUN; width < count; width <<= 1) {
    const step = width << 1;
    for (let lo = 0; lo < count; lo += step) {
      const mid = lo + width;
      if (mid >= count) {
        for (let i = lo; i < count; i += 1) dst[i] = src[i];
        break;
      }
      const hi = lo + step < count ? lo + step : count;
      // Fast path: already sorted across the seam.
      if (!(depths[src[mid]] > depths[src[mid - 1]])) {
        for (let i = lo; i < hi; i += 1) dst[i] = src[i];
        continue;
      }
      let l = lo;
      let r = mid;
      let k = lo;
      while (l < mid && r < hi) {
        if (depths[src[r]] > depths[src[l]]) {
          dst[k++] = src[r++];
        } else {
          dst[k++] = src[l++];
        }
      }
      while (l < mid) dst[k++] = src[l++];
      while (r < hi) dst[k++] = src[r++];
    }
    const swap = src;
    src = dst;
    dst = swap;
  }
  return src;
}

interface Slot {
  readonly tag: "rect" | "polygon" | "path" | "anchor";
  readonly parent: SvgElement;
  readonly element: SvgElement;
  /** Last-written attribute text, so an unchanged attribute is not rewritten. */
  readonly v: string[];
  fill: string;
  fillOpacity: string;
}

/**
 * One view's retained structure: `<clipPath id><rect/></clipPath>` followed by
 * `<g clip-path="url(#id)">` holding the view's background rect and polygons.
 */
interface ViewSlot {
  readonly clipPath: SvgElement;
  readonly group: SvgElement;
  readonly clipRect: Slot;
  readonly items: Slot[];
  readonly elements: WeakMap<SceneElement, SvgElement>;
}

const viewProjection = new Matrix4();

const FRAC_TABLE: string[] = Array.from({ length: 1000 }, (_, i) => {
  if (i === 0) return "";
  if (i % 100 === 0) return "." + String(i / 100);
  if (i % 10 === 0) {
    const d = i / 10;
    return d < 10 ? ".0" + String(d) : "." + String(d);
  }
  return i < 10
    ? ".00" + String(i)
    : i < 100
      ? ".0" + String(i)
      : "." + String(i);
});

/** Deterministic, locale-free number text: 3 decimals, trailing zeros trimmed. */
function num(value: number): string {
  const abs = Math.abs(value);
  if (abs < 1e9) {
    const scaled = Math.round(abs * 1000);
    if (scaled === 0) return "0";
    const intPart = Math.floor(scaled / 1000);
    const frac = scaled - intPart * 1000;
    const prefix = value < 0 ? "-" : "";
    return prefix + String(intPart) + FRAC_TABLE[frac];
  }
  const text = value.toFixed(3);
  return text.includes(".")
    ? text.replace(/\.?0+$/, "").replace(/^-0$/, "0")
    : text;
}

const INT256: string[] = Array.from({ length: 256 }, (_, i) => String(i));

// Exact IEEE-754 thresholds where Math.round(linearToSrgb(x) * 255) transitions
// from c to c + 1, paired with a 4096-bin hint table for O(1) lookup with zero
// Math.pow calls and bit-identical 8-bit sRGB results. Built lazily on first
// SVG color conversion so importing `@fourjs/render-svg` pays zero startup cost.
let srgbThresh: Float64Array | null = null;
let srgbHint: Uint8Array | null = null;

function ensureSrgbTables(): { thresh: Float64Array; hint: Uint8Array } {
  const thresh = new Float64Array(255);
  for (let c = 0; c < 255; c++) {
    let lo = 0;
    let hi = 1;
    for (let iter = 0; iter < 54; iter++) {
      const mid = (lo + hi) * 0.5;
      if (Math.round(linearToSrgb(mid) * 255) > c) hi = mid;
      else lo = mid;
    }
    thresh[c] = hi;
  }
  const hint = new Uint8Array(4097);
  for (let i = 0; i <= 4096; i++) {
    hint[i] = Math.round(linearToSrgb(i / 4096) * 255);
  }
  srgbThresh = thresh;
  srgbHint = hint;
  return { thresh, hint };
}

/** Linear material/clear colour to an 8-bit sRGB channel (§60a), as render-canvas does. */
function channel(value: number): number {
  if (!(value > 0)) return 0;
  if (value >= 1) return 255;
  if (value <= 0.0031308) return Math.round(value * (12.92 * 255));
  let hint = srgbHint;
  let thresh = srgbThresh;
  if (hint === null || thresh === null) {
    ({ thresh, hint } = ensureSrgbTables());
  }
  let c = hint[(value * 4096) | 0];
  if (c < 255 && value >= thresh[c]) {
    c += 1;
    while (c < 255 && value >= thresh[c]) c += 1;
  } else if (c > 0 && value < thresh[c - 1]) {
    c -= 1;
    while (c > 0 && value < thresh[c - 1]) c -= 1;
  }
  return c;
}

/** Clamps to [0, 1]; NaN becomes 0 so no attribute ever carries a non-number. */
function unit(value: number): number {
  return value > 0 ? Math.min(1, value) : 0;
}

function rgb3(r: number, g: number, b: number): string {
  return (
    "rgb(" +
    INT256[channel(r)] +
    "," +
    INT256[channel(g)] +
    "," +
    INT256[channel(b)] +
    ")"
  );
}

function rgb(color: ArrayLike<number>): string {
  return rgb3(color[0], color[1], color[2]);
}

/** Retained-mode SVG implementation of {@link Renderer} (§61, §62). */
export class SvgRenderer implements Renderer {
  readonly capabilities: RendererCapabilities = Object.freeze({
    backend: "svg",
    maxTextureSize: 0,
    multisampling: false,
    floatRenderTargets: false,
    computeShaders: false,
    shaderPrecision: "none",
  } satisfies RendererCapabilities);

  readonly events = new EventEmitter<RendererEventMap>();

  /** §84 counters track visible primitives and triangulated polygon faces. */
  statistics: RenderStatistics | null = null;

  /** Paint projected polygons and lines from far to near within each layer and render order. */
  sortElements = true;

  /** When element sorting is disabled, paint objects by the depth of their projected origins. */
  sortObjects = true;

  /** Render items skipped for want of support, cumulative. */
  skippedItems = 0;

  #surface: SvgSurface | null;
  #views: ViewSlot[] = [];
  #pending: { w: number; h: number; cssW: string; cssH: string } | null = null;
  #list: RenderItem[] = [];
  #viewList: RenderItem[] = [];
  #width = 0;
  #height = 0;
  #viewBox = "";
  #lineStyles = new WeakMap<object, string>();
  #wireframes = new WeakMap<object, string>();
  #hasWireframes = false;
  #sceneElements?: WeakMap<Node, SceneElement>;
  #vertices = clipVertices(4);
  #lighting?: FaceLighting;
  #draws: ProjectedDraw[] = [];
  #drawDepth = new Float64Array(0);
  #drawOrder = new Int32Array(0);
  #drawOrderTmp = new Int32Array(0);
  #lower = clipVertices(5);
  #upper = clipVertices(6);
  #modelViewProjection = new Matrix4();
  #projX = new Float64Array(0);
  #projY = new Float64Array(0);
  #projZ = new Float64Array(0);
  #projW = new Float64Array(0);
  #projNdcZ = new Float64Array(0);
  #projFlag = new Uint8Array(0);
  #projStr: string[] = [];
  #disposed = false;

  constructor(surface?: SvgSurface) {
    this.#surface = surface ?? null;
  }

  /** Configures strokes for a material on this renderer. Omit style to restore a solid round one-unit stroke. */
  setLineStyle(
    material: UnlitItem["material"],
    style: SvgLineStyle = {},
  ): void {
    let stroke = strokeGeometry(style);
    if (style.dash) {
      const [dash, gap] = style.dash;
      if (
        ![dash, gap].every((n) => Number.isFinite(n) && n >= 0) ||
        dash + gap === 0
      )
        throw new RangeError(
          "Expected two nonnegative dash lengths with a positive sum.",
        );
      stroke += `;stroke-dasharray:${dash},${gap}`;
    }
    this.#lineStyles.set(material, stroke);
  }

  /** Draws face boundaries for this material. Pass null to restore solid fills. */
  setWireframeStyle(
    material: Extract<
      RenderItem,
      { kind: "unlit" | "lit" | "standard" }
    >["material"],
    style: SvgWireframeStyle | null = {},
  ): void {
    if (style === null) {
      this.#wireframes.delete(material);
      return;
    }
    const join = style.join ?? "round";
    if (!["round", "miter", "bevel"].includes(join))
      throw new RangeError("Unsupported wireframe stroke join.");
    this.#wireframes.set(
      material,
      `${strokeGeometry(style)};stroke-linejoin:${join}`,
    );
    this.#hasWireframes = true;
  }

  /** Attach a retained SVG node at this scene node's projected world origin. Pass null to detach it. */
  setSceneElement(
    node: Node,
    create: SvgSceneElementFactory | null,
    options: SvgSceneElementOptions = {},
  ): void {
    if (!create) {
      this.#sceneElements?.delete(node);
      return;
    }
    (this.#sceneElements ??= new WeakMap()).set(node, { ...options, create });
  }

  /** Number of elements this renderer currently owns on the surface. */
  get elementCount(): number {
    let n = 0;
    for (const view of this.#views) n += 3 + view.items.length;
    return n;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  initialize(options?: RendererOptions): Promise<void> {
    this.#assertUsable("initialize");
    const candidate = options?.canvas ?? this.#surface;
    if (!isSvgSurface(candidate)) {
      return Promise.reject(
        new FourError(
          "RENDERER_INITIALIZATION_FAILED",
          'SvgRenderer needs an <svg> surface (pass it as options.canvas or to the constructor); the "svg" backend cannot draw without one (§62).',
          { context: { backend: "svg" } },
        ),
      );
    }
    this.#surface = candidate;
    const pending = this.#pending;
    if (pending !== null) {
      // A resize() before initialize() is applied now (the app orders them so).
      this.#viewBox = "";
      this.#setSize(pending.w, pending.h);
      candidate.setAttribute("width", pending.cssW);
      candidate.setAttribute("height", pending.cssH);
    }
    return Promise.resolve();
  }

  resize(width: number, height: number, resolution = 1): void {
    this.#assertUsable("resize");
    const size = resolveSurfaceSize(
      width,
      height,
      resolution,
      "SvgRenderer.resize",
    );
    this.#setSize(size.bufferWidth, size.bufferHeight);
    const surface = this.#surface;
    const cssW = num(size.width);
    const cssH = num(size.height);
    this.#pending = { w: this.#width, h: this.#height, cssW, cssH };
    if (surface !== null) {
      surface.setAttribute("width", cssW);
      surface.setAttribute("height", cssH);
    }
  }

  render(
    root: Node,
    views: readonly Viewport[],
    interpolation?: RenderInterpolation,
    target?: RenderTarget | null,
  ): void {
    this.#assertUsable("render");
    const surface = this.#surface;
    if (surface === null) {
      throw new FourError(
        LIFECYCLE_ERROR_CODE,
        "SvgRenderer.render() was called before initialize() gave it a surface (§83).",
        { context: { method: "render" } },
      );
    }
    if (target != null) {
      // Contract (render/renderer.ts): a target the backend cannot use skips the frame.
      this.skippedItems += 1;
      if (DEV) {
        devWarnOnce(
          "render-svg:render-target",
          "SvgRenderer cannot draw to a RenderTarget; the frame was skipped (§62).",
        );
      }
      return;
    }
    if (views.length === 0) {
      this.#truncateViews(0);
      return;
    }
    if (this.#width === 0 || this.#height === 0) this.#sizeFromViews(views);
    const width = this.#width;
    const height = this.#height;
    const stats = this.statistics;

    const items =
      interpolation === undefined
        ? buildRenderList(root, this.#list)
        : buildInterpolatedRenderList(
            root,
            interpolation.poseBuffer,
            interpolation.alpha,
            this.#list,
          );

    let viewIndex = 0;
    for (const view of views) {
      const vs = this.#viewSlot(viewIndex);
      viewIndex += 1;
      let used = 0;
      const scaleX = view.normalized === true ? width : 1;
      const scaleY = view.normalized === true ? height : 1;
      const vx = view.x * scaleX;
      const vw = view.width * scaleX;
      const vh = view.height * scaleY;
      const top = height - (view.y * scaleY + vh);
      const clear = getSceneBackgroundColor(root) ?? view.clearColor;
      this.#write(vs.clipRect, 0, "x", num(vx));
      this.#write(vs.clipRect, 1, "y", num(top));
      this.#write(vs.clipRect, 2, "width", num(vw));
      this.#write(vs.clipRect, 3, "height", num(vh));
      if (clear !== undefined) {
        const slot = this.#slot(vs, used, "rect");
        used += 1;
        this.#write(slot, 0, "x", num(vx));
        this.#write(slot, 1, "y", num(top));
        this.#write(slot, 2, "width", num(vw));
        this.#write(slot, 3, "height", num(vh));
        this.#fill(slot, rgb(clear), clear[3]);
      }
      const camera = view.camera;
      camera.updateViewMatrix();
      viewProjection.copy(camera.projectionMatrix).multiply(camera.viewMatrix);
      const lowerW =
        (camera.projectionDepthRange ?? "negative-one-to-one") ===
        "negative-one-to-one"
          ? 1
          : 0;
      const viewItems = buildUnculledViewRenderList(
        items,
        view,
        this.#viewList,
        { width: vw, height: vh, nativePoints: true },
      );
      let drawCount = 0;
      let lightsCollected = false;
      let sameLayerOrder = true;
      let firstLayer = 0;
      let firstOrder = 0;
      const draws = this.#draws;
      const depthSign =
        camera.projectionDepthRange === "reversed-zero-to-one" ? -1 : 1;
      for (const item of viewItems) {
        if (
          item.kind !== "unlit" &&
          !(
            (item.kind === "sprite" ||
              item.kind === "lit" ||
              item.kind === "standard") &&
            item.geometry.mode === "triangles"
          ) &&
          !(
            item.kind === "standard" &&
            item.geometry.mode === "points" &&
            item.material.unlit
          )
        ) {
          this.skippedItems += 1;
          if (DEV) {
            devWarnOnce(
              `render-svg:skip:${item.kind}:${item.geometry.mode}`,
              `SvgRenderer skipped an unsupported material or topology; skipped a "${item.kind}" item with mode "${item.geometry.mode}" (§62).`,
            );
          }
          continue;
        }
        const itemLayer = item.renderLayer;
        const itemOrder = item.renderOrder;
        if (drawCount === 0) {
          firstLayer = itemLayer;
          firstOrder = itemOrder;
        } else if (itemLayer !== firstLayer || itemOrder !== firstOrder) {
          sameLayerOrder = false;
        }
        this.#modelViewProjection
          .copy(viewProjection)
          .multiply(item.worldMatrix);
        const matrix = this.#modelViewProjection.elements;
        const objectDepth = matrix[15] === 0 ? 0 : matrix[14] / matrix[15];
        const pos = item.geometry.positions;
        const idx = item.geometry.indices;
        const start = item.drawStart ?? 0,
          end = start + (item.drawCount ?? idx?.length ?? pos.length / 3);
        const color =
          item.kind === "standard"
            ? item.material.baseColor
            : item.kind === "sprite"
              ? item.material.tint
              : item.material.color;
        const opacity = (item.material.opacity ?? 1) * color[3];
        const opacityStr = num(unit(opacity));
        const fill = rgb(color);
        const lighting =
          item.kind === "lit" ||
          (item.kind === "standard" && !item.material.unlit)
            ? (this.#lighting ??= new FaceLighting())
            : undefined;
        if (lighting) {
          if (!lightsCollected) {
            collectUnshadowedSceneLights(
              root,
              lighting.lights,
              viewLayerMask(view),
            );
            lightsCollected = true;
          }
          lighting.normalMatrix.getNormalMatrix(item.worldMatrix);
        }
        if (
          (item.kind === "unlit" || item.kind === "standard") &&
          item.geometry.mode === "points"
        ) {
          const material = item.material;
          const size =
            "size" in material && typeof material.size === "number"
              ? material.size
              : 1;
          const pixelSized =
            "sizeAttenuation" in material && material.sizeAttenuation === false;
          const world = item.worldMatrix.elements;
          const sx = Math.hypot(world[0], world[1], world[2]) * size;
          const sy = Math.hypot(world[4], world[5], world[6]) * size;
          const projection = camera.projectionMatrix.elements;
          for (let t = start; t < end; t++) {
            const vertex = idx?.[t] ?? t;
            const k = vertex * 3;
            const p = this.#vertices[0]
              .set(pos[k], pos[k + 1], pos[k + 2], 1)
              .applyMatrix4(this.#modelViewProjection);
            if (!(p.w > 0) || p.z < -lowerW * p.w || p.z > p.w) continue;
            const cx = vx + ((p.x / p.w + 1) * vw) / 2,
              cy = top + ((1 - p.y / p.w) * vh) / 2;
            const dx = pixelSized
              ? size / 2
              : (sx * Math.abs(projection[0] / p.w) * vw) / 4;
            const dy = pixelSized
              ? size / 2
              : (sy * Math.abs(projection[5] / p.w) * vh) / 4;
            const points = `${num(cx - dx)},${num(cy - dy)} ${num(cx + dx)},${num(cy - dy)} ${num(cx + dx)},${num(cy + dy)} ${num(cx - dx)},${num(cy + dy)}`;
            const colors = material.vertexColors && item.geometry.colors;
            const tint = colors
              ? rgb3(
                  color[0] * colors[4 * vertex],
                  color[1] * colors[4 * vertex + 1],
                  color[2] * colors[4 * vertex + 2],
                )
              : fill;
            const ptOpacity = colors
              ? opacity * colors[4 * vertex + 3]
              : opacity;
            this.#record(
              drawCount++,
              item,
              points,
              depthSign * (this.sortElements ? p.z / p.w : objectDepth),
              tint,
              ptOpacity,
              colors ? num(unit(ptOpacity)) : opacityStr,
            );
            if (stats) stats.drawCalls++;
          }
          continue;
        }
        const isLine = item.geometry.mode === "lines";
        const spriteQuad =
          item.kind === "sprite" &&
          start === 0 &&
          end === 6 &&
          isSpriteRectangle(pos, idx);
        const size = isLine ? 2 : spriteQuad ? 4 : 3;
        const stride = spriteQuad ? 6 : size;
        const lineStyle = isLine
          ? strokePaint(
              fill,
              opacity,
              this.#lineStyles.get(item.material) ??
                "stroke-width:1;stroke-linecap:round",
            )
          : "";
        const m0 = matrix[0],
          m1 = matrix[1],
          m2 = matrix[2],
          m3 = matrix[3];
        const m4 = matrix[4],
          m5 = matrix[5],
          m6 = matrix[6],
          m7 = matrix[7];
        const m8 = matrix[8],
          m9 = matrix[9],
          m10 = matrix[10],
          m11 = matrix[11];
        const m12 = matrix[12],
          m13 = matrix[13],
          m14 = matrix[14],
          m15 = matrix[15];
        const halfW = vw * 0.5;
        const halfH = vh * 0.5;
        const ox = vx + halfW;
        const oy = top + halfH;
        const sortElems = this.sortElements;
        const colors =
          (item.kind === "unlit" || item.kind === "standard") &&
          item.material.vertexColors &&
          item.geometry.colors;
        const emissive =
          item.kind === "standard" ? item.material.emissive : undefined;

        const vCount = pos.length / 3;
        if (
          !isLine &&
          !spriteQuad &&
          idx !== undefined &&
          vCount < end - start
        ) {
          drawCount = this.#collectIndexedTriangles(
            item,
            itemLayer,
            itemOrder,
            matrix,
            objectDepth,
            pos,
            idx,
            start,
            end,
            vCount,
            ox,
            oy,
            halfW,
            halfH,
            lowerW,
            depthSign,
            sortElems,
            color,
            fill,
            opacity,
            opacityStr,
            colors || undefined,
            emissive,
            lighting,
            drawCount,
            stats,
          );
          continue;
        }

        for (let t = start; t + stride <= end; t += stride) {
          if (!isLine && !spriteQuad) {
            const i0 = idx !== undefined ? idx[t] : t;
            const i1 = idx !== undefined ? idx[t + 1] : t + 1;
            const i2 = idx !== undefined ? idx[t + 2] : t + 2;
            const b0 = i0 * 3,
              b1 = i1 * 3,
              b2 = i2 * 3;
            const p0x = pos[b0],
              p0y = pos[b0 + 1],
              p0z = pos[b0 + 2];
            const p1x = pos[b1],
              p1y = pos[b1 + 1],
              p1z = pos[b1 + 2];
            const p2x = pos[b2],
              p2y = pos[b2 + 1],
              p2z = pos[b2 + 2];
            const x0 = m0 * p0x + m4 * p0y + m8 * p0z + m12;
            const y0 = m1 * p0x + m5 * p0y + m9 * p0z + m13;
            const z0 = m2 * p0x + m6 * p0y + m10 * p0z + m14;
            const w0 = m3 * p0x + m7 * p0y + m11 * p0z + m15;
            const x1 = m0 * p1x + m4 * p1y + m8 * p1z + m12;
            const y1 = m1 * p1x + m5 * p1y + m9 * p1z + m13;
            const z1 = m2 * p1x + m6 * p1y + m10 * p1z + m14;
            const w1 = m3 * p1x + m7 * p1y + m11 * p1z + m15;
            const x2 = m0 * p2x + m4 * p2y + m8 * p2z + m12;
            const y2 = m1 * p2x + m5 * p2y + m9 * p2z + m13;
            const z2 = m2 * p2x + m6 * p2y + m10 * p2z + m14;
            const w2 = m3 * p2x + m7 * p2y + m11 * p2z + m15;
            const needsClip =
              z0 < -lowerW * w0 ||
              z0 > w0 ||
              z1 < -lowerW * w1 ||
              z1 > w1 ||
              z2 < -lowerW * w2 ||
              z2 > w2;
            let points = "";
            let depth = 0;
            let triCount = 1;
            if (!needsClip) {
              if (!(w0 > 0) || !(w1 > 0) || !(w2 > 0)) continue;
              const inv0 = 1 / w0,
                inv1 = 1 / w1,
                inv2 = 1 / w2;
              points = `${num(ox + x0 * inv0 * halfW)},${num(oy - y0 * inv0 * halfH)} ${num(ox + x1 * inv1 * halfW)},${num(oy - y1 * inv1 * halfH)} ${num(ox + x2 * inv2 * halfW)},${num(oy - y2 * inv2 * halfH)}`;
              depth =
                depthSign *
                (sortElems
                  ? (z0 * inv0 + z1 * inv1 + z2 * inv2) / 3
                  : objectDepth);
            } else {
              this.#vertices[0].set(x0, y0, z0, w0);
              this.#vertices[1].set(x1, y1, z1, w1);
              this.#vertices[2].set(x2, y2, z2, w2);
              const lowerCount = clipDepthPlane(
                this.#vertices,
                3,
                this.#lower,
                1,
                lowerW,
              );
              const count = clipDepthPlane(
                this.#lower,
                lowerCount,
                this.#upper,
                -1,
                1,
              );
              if (count < 3) continue;
              const polygon = this.#upper;
              let depthSum = 0;
              for (let k = 0; k < count; k++) {
                const v = polygon[k];
                const w = v.w;
                if (!(w > 0)) {
                  points = "";
                  break;
                }
                const inv = 1 / w;
                depthSum += v.z * inv;
                points += `${k === 0 ? "" : " "}${num(ox + v.x * inv * halfW)},${num(oy - v.y * inv * halfH)}`;
              }
              if (!points) continue;
              depth = depthSign * (sortElems ? depthSum / count : objectDepth);
              triCount = count - 2;
            }
            const base = colors
              ? [
                  color[0] * colors[4 * i0],
                  color[1] * colors[4 * i0 + 1],
                  color[2] * colors[4 * i0 + 2],
                ]
              : color;
            const faceFill = lighting
              ? rgb(
                  lighting.shade(
                    pos,
                    i0,
                    i1,
                    i2,
                    item.worldMatrix,
                    base,
                    emissive,
                  ),
                )
              : colors
                ? rgb(base)
                : fill;
            this.#record(
              drawCount++,
              item,
              points,
              depth,
              faceFill,
              opacity,
              opacityStr,
            );
            if (stats !== null) {
              stats.drawCalls += 1;
              stats.triangles += triCount;
            }
            continue;
          }
          let needsClip = false;
          for (let k = 0; k < size; k++) {
            const base = (spriteQuad ? k : (idx?.[t + k] ?? t + k)) * 3;
            const vertex = this.#vertices[k]
              .set(pos[base], pos[base + 1], pos[base + 2], 1)
              .applyMatrix4(this.#modelViewProjection);
            if (vertex.z < -lowerW * vertex.w || vertex.z > vertex.w)
              needsClip = true;
          }
          if (isLine) {
            const [a, b] = this.#vertices;
            if (!clipLineDepth(a, b, lowerW)) continue;
            const x1 = a.x / a.w,
              y1 = a.y / a.w,
              x2 = b.x / b.w,
              y2 = b.y / b.w;
            if (
              Math.max(x1, x2) < -1 ||
              Math.min(x1, x2) > 1 ||
              Math.max(y1, y2) < -1 ||
              Math.min(y1, y2) > 1
            )
              continue;

            const d = `M${num(ox + x1 * halfW)},${num(oy - y1 * halfH)}L${num(ox + x2 * halfW)},${num(oy - y2 * halfH)}`;
            const depth = sortElems
              ? Math.max((depthSign * a.z) / a.w, (depthSign * b.z) / b.w)
              : depthSign * objectDepth;
            this.#record(
              drawCount++,
              item,
              d,
              depth,
              lineStyle,
              opacity,
              opacityStr,
            );
            if (stats) stats.drawCalls++;
            continue;
          }
          let polygon = this.#vertices;
          let count = size;
          if (needsClip) {
            const lowerCount = clipDepthPlane(
              polygon,
              count,
              this.#lower,
              1,
              lowerW,
            );
            count = clipDepthPlane(this.#lower, lowerCount, this.#upper, -1, 1);
            if (count < 3) continue;
            polygon = this.#upper;
          }
          let points = "";
          let depthSum = 0;
          for (let k = 0; k < count; k++) {
            const { x, y, z, w } = polygon[k];
            if (!(w > 0)) {
              points = "";
              break;
            }
            depthSum += z / w;
            points += `${k === 0 ? "" : " "}${num(ox + (x / w) * halfW)},${num(oy - (y / w) * halfH)}`;
          }
          if (!points) continue;
          const depth =
            depthSign * (sortElems ? depthSum / count : objectDepth);
          this.#record(
            drawCount++,
            item,
            points,
            depth,
            fill,
            opacity,
            opacityStr,
          );
          if (stats !== null) {
            stats.drawCalls += 1;
            stats.triangles += count - 2;
          }
        }
      }
      this.#draws.length = drawCount;
      let sortedOrder: Int32Array | null = null;
      if ((this.sortElements || this.sortObjects) && drawCount > 1) {
        if (sameLayerOrder) {
          sortedOrder = stableSortDescByDepth(
            this.#drawOrder,
            this.#drawOrderTmp,
            this.#drawDepth,
            drawCount,
          );
        } else {
          this.#draws.sort(painterOrder);
        }
      }
      const elements =
        this.#sceneElements &&
        projectElements(
          root,
          this.#sceneElements,
          view,
          viewProjection,
          vx,
          top,
          vw,
          vh,
          num,
        );
      if (this.sortElements)
        elements?.sort((a, b) => compareDepth(a, a.depth, b, b.depth));
      let elementIndex = 0;
      const hasWireframes = this.#hasWireframes;
      const hasElements = elements !== undefined && elements.length > 0;
      const sortElementsFlag = this.sortElements;
      const slots = vs.items;
      for (let di = 0; di < drawCount; di += 1) {
        const draw = draws[sortedOrder !== null ? sortedOrder[di] : di];
        if (hasElements && sortElementsFlag) {
          while (
            elementIndex < elements.length &&
            compareDepth(
              elements[elementIndex],
              elements[elementIndex].depth,
              draw.item,
              draw.depth,
            ) < 0
          ) {
            this.#sceneSlot(vs, used++, elements[elementIndex++]);
          }
        }
        const line = draw.item.geometry.mode === "lines";
        const wireframe =
          hasWireframes &&
          draw.item.geometry.mode === "triangles" &&
          draw.item.material &&
          this.#wireframes.get(draw.item.material);
        if (!line && !wireframe) {
          let slot = slots[used] as Slot | undefined;
          if (slot === undefined || slot.tag !== "polygon") {
            slot = this.#slot(vs, used, "polygon");
          }
          used += 1;
          const v = slot.v;
          const coords = draw.coordinates;
          if (v[0] !== coords) {
            v[0] = coords;
            slot.element.setAttribute("points", coords);
          }
          const paint = draw.paint;
          if (slot.fill !== paint) {
            slot.fill = paint;
            slot.element.setAttribute("fill", paint);
          }
          const o = draw.opacityStr;
          if (slot.fillOpacity !== o) {
            slot.fillOpacity = o;
            slot.element.setAttribute("fill-opacity", o);
          }
        } else {
          const slot = this.#slot(vs, used++, "path");
          const d = wireframe
            ? `M${draw.coordinates.replaceAll(" ", "L")}z`
            : draw.coordinates;
          const style = wireframe
            ? strokePaint(draw.paint, draw.opacity, wireframe)
            : draw.paint;
          this.#write(slot, 0, "d", d);
          this.#write(slot, 1, "style", style);
        }
      }
      if (elements)
        for (; elementIndex < elements.length; elementIndex++)
          this.#sceneSlot(vs, used++, elements[elementIndex]);
      this.#truncate(vs, used);
    }
    this.#truncateViews(viewIndex);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#truncateViews(0);
    this.#surface = null;
    this.#draws.length = 0;
    this.events.removeAllListeners();
  }

  #collectIndexedTriangles(
    item: RenderItem,
    itemLayer: number,
    itemOrder: number,
    matrix: Float64Array,
    objectDepth: number,
    pos: Float32Array,
    idx: Uint16Array | Uint32Array,
    start: number,
    end: number,
    vCount: number,
    ox: number,
    oy: number,
    halfW: number,
    halfH: number,
    lowerW: number,
    depthSign: number,
    sortElems: boolean,
    color: ArrayLike<number>,
    fill: string,
    opacity: number,
    opacityStr: string,
    colors: Float32Array | undefined,
    emissive: ArrayLike<number> | undefined,
    lighting: FaceLighting | undefined,
    drawCount: number,
    stats: RenderStatistics | null,
  ): number {
    this.#ensureProjCapacity(vCount);
    const projX = this.#projX;
    const projY = this.#projY;
    const projZ = this.#projZ;
    const projW = this.#projW;
    const projNdcZ = this.#projNdcZ;
    const projFlag = this.#projFlag;
    const projStr = this.#projStr;
    const m0 = matrix[0],
      m1 = matrix[1],
      m2 = matrix[2],
      m3 = matrix[3];
    const m4 = matrix[4],
      m5 = matrix[5],
      m6 = matrix[6],
      m7 = matrix[7];
    const m8 = matrix[8],
      m9 = matrix[9],
      m10 = matrix[10],
      m11 = matrix[11];
    const m12 = matrix[12],
      m13 = matrix[13],
      m14 = matrix[14],
      m15 = matrix[15];

    for (let v = 0, p = 0; v < vCount; v += 1, p += 3) {
      const px = pos[p];
      const py = pos[p + 1];
      const pz = pos[p + 2];
      const x = m0 * px + m4 * py + m8 * pz + m12;
      const y = m1 * px + m5 * py + m9 * pz + m13;
      const z = m2 * px + m6 * py + m10 * pz + m14;
      const w = m3 * px + m7 * py + m11 * pz + m15;
      projX[v] = x;
      projY[v] = y;
      projZ[v] = z;
      projW[v] = w;
      if (z < -lowerW * w || z > w) {
        projFlag[v] = 1;
      } else if (w > 0) {
        const inv = 1 / w;
        projNdcZ[v] = z * inv;
        projStr[v] =
          num(ox + x * inv * halfW) + "," + num(oy - y * inv * halfH);
        projFlag[v] = 0;
      } else {
        projFlag[v] = 2;
      }
    }

    const fastLighting =
      lighting !== undefined && lighting.lights.punctualCount === 0 && !colors;
    const nm = lighting !== undefined ? lighting.normalMatrix.elements : null;
    const nm0 = nm ? nm[0] : 0,
      nm1 = nm ? nm[1] : 0,
      nm2 = nm ? nm[2] : 0;
    const nm3 = nm ? nm[3] : 0,
      nm4 = nm ? nm[4] : 0,
      nm5 = nm ? nm[5] : 0;
    const nm6 = nm ? nm[6] : 0,
      nm7 = nm ? nm[7] : 0,
      nm8 = nm ? nm[8] : 0;
    const ambR = lighting ? lighting.lights.ambientColor[0] : 0;
    const ambG = lighting ? lighting.lights.ambientColor[1] : 0;
    const ambB = lighting ? lighting.lights.ambientColor[2] : 0;
    const hasDir = lighting ? lighting.lights.hasDirectionalLight : false;
    const dirX = lighting ? lighting.lights.direction.x : 0;
    const dirY = lighting ? lighting.lights.direction.y : 0;
    const dirZ = lighting ? lighting.lights.direction.z : 0;
    const dirR = lighting ? lighting.lights.directionalColor[0] : 0;
    const dirG = lighting ? lighting.lights.directionalColor[1] : 0;
    const dirB = lighting ? lighting.lights.directionalColor[2] : 0;
    const colR = color[0],
      colG = color[1],
      colB = color[2];
    const emR = emissive ? emissive[0] : 0;
    const emG = emissive ? emissive[1] : 0;
    const emB = emissive ? emissive[2] : 0;
    const ambientFill = fastLighting
      ? rgb3(colR * ambR + emR, colG * ambG + emG, colB * ambB + emB)
      : "";
    let lastRgbKey = -1;
    let lastRgbStr = "";
    const maxNewDraws = drawCount + (((end - start) / 3) | 0);
    this.#ensureDrawCapacity(maxNewDraws);
    const draws = this.#draws;
    const drawDepth = this.#drawDepth;
    const drawOrder = this.#drawOrder;

    for (let t = start; t + 3 <= end; t += 3) {
      const i0 = idx[t];
      const i1 = idx[t + 1];
      const i2 = idx[t + 2];
      const flags = projFlag[i0] | projFlag[i1] | projFlag[i2];
      let points = "";
      let depth = 0;
      let triCount = 1;
      if (flags === 0) {
        points = projStr[i0] + " " + projStr[i1] + " " + projStr[i2];
        depth =
          depthSign *
          (sortElems
            ? (projNdcZ[i0] + projNdcZ[i1] + projNdcZ[i2]) / 3
            : objectDepth);
      } else if ((flags & 1) === 0) {
        continue;
      } else {
        this.#vertices[0].set(projX[i0], projY[i0], projZ[i0], projW[i0]);
        this.#vertices[1].set(projX[i1], projY[i1], projZ[i1], projW[i1]);
        this.#vertices[2].set(projX[i2], projY[i2], projZ[i2], projW[i2]);
        const lowerCount = clipDepthPlane(
          this.#vertices,
          3,
          this.#lower,
          1,
          lowerW,
        );
        const count = clipDepthPlane(
          this.#lower,
          lowerCount,
          this.#upper,
          -1,
          1,
        );
        if (count < 3) continue;
        const polygon = this.#upper;
        let depthSum = 0;
        for (let k = 0; k < count; k++) {
          const v = polygon[k];
          const w = v.w;
          if (!(w > 0)) {
            points = "";
            break;
          }
          const inv = 1 / w;
          depthSum += v.z * inv;
          points += `${k === 0 ? "" : " "}${num(ox + v.x * inv * halfW)},${num(oy - v.y * inv * halfH)}`;
        }
        if (!points) continue;
        depth = depthSign * (sortElems ? depthSum / count : objectDepth);
        triCount = count - 2;
      }

      let faceFill: string;
      if (fastLighting) {
        if (!hasDir) {
          faceFill = ambientFill;
        } else {
          const a3 = i0 * 3,
            b3 = i1 * 3,
            c3 = i2 * 3;
          const ax = pos[a3],
            ay = pos[a3 + 1],
            az = pos[a3 + 2];
          const abx = pos[b3] - ax,
            aby = pos[b3 + 1] - ay,
            abz = pos[b3 + 2] - az;
          const acx = pos[c3] - ax,
            acy = pos[c3 + 1] - ay,
            acz = pos[c3 + 2] - az;
          const fnx = aby * acz - abz * acy;
          const fny = abz * acx - abx * acz;
          const fnz = abx * acy - aby * acx;
          const nx = nm0 * fnx + nm3 * fny + nm6 * fnz;
          const ny = nm1 * fnx + nm4 * fny + nm7 * fnz;
          const nz = nm2 * fnx + nm5 * fny + nm8 * fnz;
          const rawDot = -(nx * dirX + ny * dirY + nz * dirZ);
          if (rawDot <= 0) {
            faceFill = ambientFill;
          } else {
            const dot = rawDot / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
            const cr = channel(colR * (ambR + dirR * dot) + emR);
            const cg = channel(colG * (ambG + dirG * dot) + emG);
            const cb = channel(colB * (ambB + dirB * dot) + emB);
            const key = (cr << 16) | (cg << 8) | cb;
            if (key === lastRgbKey) {
              faceFill = lastRgbStr;
            } else {
              lastRgbKey = key;
              faceFill =
                "rgb(" + INT256[cr] + "," + INT256[cg] + "," + INT256[cb] + ")";
              lastRgbStr = faceFill;
            }
          }
        }
      } else if (lighting !== undefined) {
        const base = colors
          ? [
              colR * colors[4 * i0],
              colG * colors[4 * i0 + 1],
              colB * colors[4 * i0 + 2],
            ]
          : color;
        faceFill = rgb(
          lighting.shade(pos, i0, i1, i2, item.worldMatrix, base, emissive),
        );
      } else if (colors) {
        faceFill = rgb3(
          colR * colors[4 * i0],
          colG * colors[4 * i0 + 1],
          colB * colors[4 * i0 + 2],
        );
      } else {
        faceFill = fill;
      }

      let draw = draws[drawCount];
      if (draw === undefined) {
        draw = new ProjectedDraw(item);
        draws[drawCount] = draw;
      }
      draw.item = item;
      draw.coordinates = points;
      draw.depth = depth;
      draw.paint = faceFill;
      draw.opacity = opacity;
      draw.opacityStr = opacityStr;
      draw.renderLayer = itemLayer;
      draw.renderOrder = itemOrder;
      drawDepth[drawCount] = depth;
      drawOrder[drawCount] = drawCount;
      drawCount += 1;
      if (stats !== null) {
        stats.drawCalls += 1;
        stats.triangles += triCount;
      }
    }
    return drawCount;
  }

  #ensureDrawCapacity(count: number): void {
    if (this.#drawDepth.length >= count) return;
    let next = Math.max(256, this.#drawDepth.length);
    while (next < count) next *= 2;
    const nextDepth = new Float64Array(next);
    nextDepth.set(this.#drawDepth);
    this.#drawDepth = nextDepth;
    const nextOrder = new Int32Array(next);
    nextOrder.set(this.#drawOrder);
    this.#drawOrder = nextOrder;
    this.#drawOrderTmp = new Int32Array(next);
  }

  #ensureProjCapacity(count: number): void {
    if (this.#projX.length >= count) return;
    let next = Math.max(256, this.#projX.length);
    while (next < count) next *= 2;
    this.#projX = new Float64Array(next);
    this.#projY = new Float64Array(next);
    this.#projZ = new Float64Array(next);
    this.#projW = new Float64Array(next);
    this.#projNdcZ = new Float64Array(next);
    this.#projFlag = new Uint8Array(next);
  }

  #record(
    index: number,
    item: RenderItem,
    coordinates: string,
    depth: number,
    paint: string,
    opacity: number,
    opacityStr: string,
  ): void {
    this.#ensureDrawCapacity(index + 1);
    const draw = (this.#draws[index] ??= new ProjectedDraw(item));
    draw.item = item;
    draw.coordinates = coordinates;
    draw.depth = depth;
    draw.paint = paint;
    draw.opacity = opacity;
    draw.opacityStr = opacityStr;
    draw.renderLayer = item.renderLayer;
    draw.renderOrder = item.renderOrder;
    this.#drawDepth[index] = depth;
    this.#drawOrder[index] = index;
  }

  #setSize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    const viewBox = `0 0 ${String(width)} ${String(height)}`;
    if (viewBox !== this.#viewBox && this.#surface !== null) {
      this.#viewBox = viewBox;
      this.#surface.setAttribute("viewBox", viewBox);
    }
  }

  /** Never-resized fallback: pixel views' extent; 1x1 when all views are normalized. */
  #sizeFromViews(views: readonly Viewport[]): void {
    let w = 0;
    let h = 0;
    for (const view of views) {
      if (view.normalized === true) continue;
      w = Math.max(w, view.x + view.width);
      h = Math.max(h, view.y + view.height);
    }
    this.#setSize(Math.round(w) || 1, Math.round(h) || 1);
  }

  #viewSlot(index: number): ViewSlot {
    const views = this.#views;
    const existing = views[index] as ViewSlot | undefined;
    if (existing !== undefined) return existing;
    const surface = this.#surface as SvgSurface;
    const factory = surface.ownerDocument;
    const id = `fourjs-svg-clip-${String(index)}`;
    const clipPath = factory.createElementNS(SVG_NAMESPACE, "clipPath");
    clipPath.setAttribute("id", id);
    const rect = factory.createElementNS(SVG_NAMESPACE, "rect");
    clipPath.appendChild(rect as never);
    const group = factory.createElementNS(SVG_NAMESPACE, "g");
    group.setAttribute("clip-path", `url(#${id})`);
    surface.appendChild(clipPath as never);
    surface.appendChild(group as never);
    const view: ViewSlot = {
      clipPath,
      group,
      clipRect: {
        tag: "rect",
        parent: clipPath,
        element: rect,
        v: ["", "", "", ""],
        fill: "",
        fillOpacity: "1",
      },
      items: [],
      elements: new WeakMap(),
    };
    views.push(view);
    return view;
  }

  #sceneSlot(view: ViewSlot, index: number, projected: ProjectedElement): void {
    let element = view.elements.get(projected.binding);
    if (!element) {
      element = projected.binding.create(
        (this.#surface as SvgSurface).ownerDocument,
      );
      view.elements.set(projected.binding, element);
    }
    this.#write(
      this.#slot(view, index, "anchor", element),
      0,
      "transform",
      projected.transform,
    );
  }

  /** The element for item `index` of a view, created/replaced only when needed. */
  #slot(
    view: ViewSlot,
    index: number,
    tag: Slot["tag"],
    authored?: SvgElement,
  ): Slot {
    const slots = view.items;
    const existing = slots[index] as Slot | undefined;
    if (existing !== undefined) {
      if (existing.tag === tag && (!authored || authored === existing.element))
        return existing;
      this.#truncate(view, index);
    }
    const surface = this.#surface as SvgSurface;
    const element =
      authored ?? surface.ownerDocument.createElementNS(SVG_NAMESPACE, tag);
    view.group.appendChild(element as never);
    const slot: Slot = {
      tag,
      parent: view.group,
      element,
      v: ["", "", "", ""],
      fill: "",
      fillOpacity: "1",
    };
    slots.push(slot);
    return slot;
  }

  #write(slot: Slot, field: 0 | 1 | 2 | 3, name: string, value: string): void {
    if (slot.v[field] !== value) {
      slot.v[field] = value;
      slot.element.setAttribute(name, value);
    }
  }

  #fill(slot: Slot, fill: string, opacity: number): void {
    const element = slot.element;
    if (slot.fill !== fill) {
      slot.fill = fill;
      element.setAttribute("fill", fill);
    }
    const o = num(unit(opacity));
    if (slot.fillOpacity !== o) {
      slot.fillOpacity = o;
      element.setAttribute("fill-opacity", o);
    }
  }

  #truncate(view: ViewSlot, keep: number): void {
    const slots = view.items;
    while (slots.length > keep) {
      const slot = slots.pop() as Slot;
      view.group.removeChild(slot.element as never);
    }
  }

  #truncateViews(keep: number): void {
    const surface = this.#surface;
    const views = this.#views;
    while (views.length > keep) {
      const view = views.pop() as ViewSlot;
      surface?.removeChild(view.group as never);
      surface?.removeChild(view.clipPath as never);
    }
  }

  #assertUsable(method: string): void {
    if (this.#disposed) {
      throw new FourError(
        LIFECYCLE_ERROR_CODE,
        `SvgRenderer.${method}() was called on a disposed renderer; disposal is terminal (§83).`,
        { context: { method, disposed: true } },
      );
    }
  }
}
