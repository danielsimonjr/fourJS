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
  return `fill:none;stroke:${color};stroke-opacity:${num(Math.min(1, Math.max(0, opacity)))};${geometry}`;
}

type UnlitItem = Extract<RenderItem, { kind: "unlit" }>;
class ProjectedDraw {
  constructor(public item: RenderItem) {}
  coordinates = "";
  depth = 0;
  paint = "";
  opacity = 1;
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
  return compareDepth(a.item, a.depth, b.item, b.depth);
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

/** Deterministic, locale-free number text: 3 decimals, trailing zeros trimmed. */
function num(value: number): string {
  const text = value.toFixed(3);
  if (text.indexOf(".") < 0) return text;
  let end = text.length;
  while (text.charCodeAt(end - 1) === 48) end -= 1;
  if (text.charCodeAt(end - 1) === 46) end -= 1;
  const out = text.slice(0, end);
  return out === "-0" ? "0" : out;
}

/** Linear material/clear colour to an 8-bit sRGB channel (§60a), as render-canvas does. */
function channel(value: number): number {
  return Math.round(Math.min(1, Math.max(0, linearToSrgb(value))) * 255);
}

function rgb(color: ArrayLike<number>): string {
  return `rgb(${String(channel(color[0]))},${String(channel(color[1]))},${String(channel(color[2]))})`;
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
  #sceneElements?: WeakMap<Node, SceneElement>;
  #vertices = clipVertices(4);
  #lighting?: FaceLighting;
  #draws: ProjectedDraw[] = [];
  #lower = clipVertices(5);
  #upper = clipVertices(6);
  #modelViewProjection = new Matrix4();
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
    this.#setSize(
      Math.round(width * resolution),
      Math.round(height * resolution),
    );
    const surface = this.#surface;
    const cssW = num(width);
    const cssH = num(height);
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
              ? rgb([
                  color[0] * colors[4 * vertex],
                  color[1] * colors[4 * vertex + 1],
                  color[2] * colors[4 * vertex + 2],
                ])
              : fill;
            this.#record(
              drawCount++,
              item,
              points,
              depthSign * (this.sortElements ? p.z / p.w : objectDepth),
              tint,
              colors ? opacity * colors[4 * vertex + 3] : opacity,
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
        for (let t = start; t + stride <= end; t += stride) {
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

            const d = `M${num(vx + ((x1 + 1) / 2) * vw)},${num(top + ((1 - y1) / 2) * vh)}L${num(vx + ((x2 + 1) / 2) * vw)},${num(top + ((1 - y2) / 2) * vh)}`;
            const depth = this.sortElements
              ? Math.max((depthSign * a.z) / a.w, (depthSign * b.z) / b.w)
              : depthSign * objectDepth;
            this.#record(drawCount++, item, d, depth, lineStyle, opacity);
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
            points += `${k === 0 ? "" : " "}${num(vx + ((x / w + 1) / 2) * vw)},${num(top + ((1 - y / w) / 2) * vh)}`;
          }
          if (!points) continue;
          const depth =
            depthSign * (this.sortElements ? depthSum / count : objectDepth);
          const first = idx?.[t] ?? t;
          const colors =
            (item.kind === "unlit" || item.kind === "standard") &&
            item.material.vertexColors &&
            item.geometry.colors;
          const base = colors
            ? [
                color[0] * colors[4 * first],
                color[1] * colors[4 * first + 1],
                color[2] * colors[4 * first + 2],
              ]
            : color;
          const faceFill = lighting
            ? rgb(
                lighting.shade(
                  pos,
                  first,
                  idx?.[t + 1] ?? t + 1,
                  idx?.[t + 2] ?? t + 2,
                  item.worldMatrix,
                  base,
                  item.kind === "standard" ? item.material.emissive : undefined,
                ),
              )
            : colors
              ? rgb(base)
              : fill;
          this.#record(drawCount++, item, points, depth, faceFill, opacity);
          if (stats !== null) {
            stats.drawCalls += 1;
            stats.triangles += count - 2;
          }
        }
      }
      this.#draws.length = drawCount;
      if (this.sortElements || this.sortObjects) this.#draws.sort(painterOrder);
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
      for (const draw of this.#draws) {
        while (
          this.sortElements &&
          elements &&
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
        const line = draw.item.geometry.mode === "lines";
        const wireframe =
          draw.item.geometry.mode === "triangles" &&
          draw.item.material &&
          this.#wireframes.get(draw.item.material);
        const slot = this.#slot(
          vs,
          used++,
          line || wireframe ? "path" : "polygon",
        );
        if (line || wireframe) {
          const d = wireframe
            ? `M${draw.coordinates.replaceAll(" ", "L")}z`
            : draw.coordinates;
          const style = wireframe
            ? strokePaint(draw.paint, draw.opacity, wireframe)
            : draw.paint;
          this.#write(slot, 0, "d", d);
          this.#write(slot, 1, "style", style);
        } else {
          this.#write(slot, 0, "points", draw.coordinates);
          this.#fill(slot, draw.paint, draw.opacity);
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

  #record(
    index: number,
    item: RenderItem,
    coordinates: string,
    depth: number,
    paint: string,
    opacity: number,
  ): void {
    const draw = (this.#draws[index] ??= new ProjectedDraw(item));
    draw.item = item;
    draw.coordinates = coordinates;
    draw.depth = depth;
    draw.paint = paint;
    draw.opacity = opacity;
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
    const o = num(Math.min(1, Math.max(0, opacity)));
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
