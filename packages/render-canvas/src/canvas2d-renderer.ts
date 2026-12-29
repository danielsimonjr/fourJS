/**
 * The Canvas 2D backend (§62 backend 3) — a `Renderer` over `buildRenderList`.
 *
 * ```ts
 * const renderer = new Canvas2dRenderer();
 * await renderer.initialize({ canvas });
 * renderer.render(scene, [{ ...createFullscreenViewport(camera), clearColor }]);
 * ```
 *
 * ## What it draws
 *
 * - **Mesh items** (`unlit`, `lit`, `standard`, and skinned items in bind
 *   pose): every triangle is projected through `projection * view * world`
 *   and filled as one flat polygon in the material colour (linear-light in,
 *   sRGB out) with `opacity` as alpha. There is no depth buffer: items paint
 *   in render-list order and triangles in index order, so overlap is
 *   resolved by §64's sort alone. Triangles with a vertex at or behind the
 *   eye are skipped. No lighting, no vertex colours, no textures on meshes.
 * - **Sprites**, with `drawImage`, when the texture resolves to an image
 *   source (see {@link Canvas2dRendererOptions.imageOf}).
 * - **Everything else** (`node` materials, particles, line geometry, sprites
 *   without an image, render targets) is counted in
 *   {@link Canvas2dRenderer.skippedItems} and skipped with one §85 warning.
 *
 * Picking and `readPixels` are **omitted**, not emulated (RFC 0005 Q6).
 *
 * ## Contract kept
 *
 * Nothing in the scene is mutated; an empty `views` array draws and clears
 * nothing; a view without `clearColor` does not clear; the clear and every
 * draw are clipped to the viewport rectangle; `dispose()` is idempotent and
 * leaves no listeners on `events`.
 */

import { DEV, EventEmitter, FourError, devWarnOnce } from "@fourjs/core";
import { Matrix4, linearToSrgb } from "@fourjs/math";
import {
  getSceneBackgroundColor,
  buildInterpolatedRenderList,
  buildRenderList,
  createRenderStatistics,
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
import type { Node, Viewport } from "@fourjs/scene";

import {
  canvasTop,
  projectPoint,
  resolveViewRect,
  type PixelRect,
  type ProjectedPoint,
} from "./project.js";

/** A drawable image: any host image with a size (`ImageBitmap`, canvas, ...). */
export interface Canvas2dImageLike {
  readonly width: number;
  readonly height: number;
}

/**
 * The 2D context calls this backend makes, described structurally so the
 * package compiles without `lib.dom` and Node tests drive a recording fake.
 */
export interface Canvas2dContextLike {
  fillStyle: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, width: number, height: number): void;
  clip(): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): void;
  drawImage(
    image: Canvas2dImageLike,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

/** The drawing surface (`HTMLCanvasElement` / `OffscreenCanvas` fit). */
export interface Canvas2dSurface {
  width: number;
  height: number;
  getContext(contextId: "2d", attributes?: object): unknown;
}

/** Construction options. */
export interface Canvas2dRendererOptions {
  /** The surface; alternatively pass `initialize({ canvas })`. */
  readonly canvas?: Canvas2dSurface;
  /**
   * Maps a sprite texture to a drawable image, or `null`. Default: the
   * texture's own `image` property (or a drawable, `data`-less `source`);
   * stock `Texture`s expose neither, so sprites from them need this. A result that **is the
   * surface being rendered** is refused (RFC 0004: feedback is refused, not
   * drawn).
   */
  readonly imageOf?: (texture: object) => Canvas2dImageLike | null;
  /**
   * Attributes for the one `getContext("2d", ...)` call, e.g.
   * `{ willReadFrequently: true }`. An application that reads pixels back
   * (`getImageData`) should pass it: Chromium otherwise migrates a
   * GPU-backed canvas to software after the first readbacks, which changes
   * antialiasing between frames and breaks §33's byte-identical output.
   */
  readonly contextAttributes?: object;
}

const skippedKinds = {
  "render-target": "off-screen render targets",
  lines: "line geometry",
  "sprite-no-image": "sprites without an image source",
  particles: "particle systems",
  node: "node materials",
} as const;

const REQUIRED_METHODS = [
  "save",
  "restore",
  "beginPath",
  "rect",
  "clip",
  "clearRect",
  "fillRect",
  "moveTo",
  "lineTo",
  "closePath",
  "fill",
  "setTransform",
  "drawImage",
] as const;

function isSurface(value: unknown): value is Canvas2dSurface {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Canvas2dSurface).getContext === "function"
  );
}

function isContext(value: unknown): value is Canvas2dContextLike {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return REQUIRED_METHODS.every(
    (name) => typeof candidate[name] === "function",
  );
}

function isImageLike(value: unknown): value is Canvas2dImageLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Canvas2dImageLike).width === "number" &&
    typeof (value as Canvas2dImageLike).height === "number"
  );
}

/**
 * The default texture-to-image mapping. `@fourjs/render`'s `Texture` is a
 * CPU-side, DOM-free resource: its public `source` is a `TextureSource`
 * (width, height, optional RGBA8 `data` bytes), which `drawImage` cannot
 * consume, and `CanvasTexture`/host textures keep their surface private. So
 * the default resolves only a texture that publicly carries a drawable host
 * image: an `image` property, or a `source` that has a size and no `data`
 * bytes (an `ImageBitmap`-like source). Any other texture, including every
 * stock `Texture`, needs `imageOf` (e.g. a map from texture to the canvas it
 * was created from). The RFC 0004 feedback refusal applies to whatever this
 * (or a custom resolver) returns.
 */
function defaultImageOf(texture: object): Canvas2dImageLike | null {
  const { image, source } = texture as { image?: unknown; source?: unknown };
  if (isImageLike(image)) return image;
  if (isImageLike(source) && !("data" in source)) return source;
  return null;
}

/** A linear-light RGBA tuple as a CSS colour, sRGB-encoded, deterministic. */
export function cssColor(r: number, g: number, b: number, a: number): string {
  // NaN becomes 0: an unparsable colour would leave the previous fillStyle in place.
  const unit = (v: number): number => (v > 0 ? Math.min(1, v) : 0);
  const channel = (v: number): number =>
    Math.round(unit(linearToSrgb(v)) * 255);
  const alpha = Math.round(unit(a) * 1000) / 1000;
  return `rgba(${String(channel(r))},${String(channel(g))},${String(channel(b))},${String(alpha)})`;
}

interface TexturedMaterial {
  readonly map?: object | null;
  readonly texture?: object | null;
}

/** Draws fourJS scenes with Canvas 2D (§62). */
export class Canvas2dRenderer implements Renderer {
  readonly capabilities: RendererCapabilities = {
    backend: "canvas2d",
    maxTextureSize: 4096,
  };
  readonly events = new EventEmitter<RendererEventMap>();
  statistics: RenderStatistics | null = createRenderStatistics();

  /** Items this backend could not draw, accumulated across frames. */
  skippedItems = 0;

  #surface: Canvas2dSurface | null;
  #context: Canvas2dContextLike | null = null;
  #disposed = false;
  #bufferWidth = 0;
  #bufferHeight = 0;
  #pendingSize = false;
  readonly #imageOf: (texture: object) => Canvas2dImageLike | null;
  readonly #contextAttributes: object | undefined;
  readonly #items: RenderItem[] = [];
  readonly #viewItems: RenderItem[][] = [];
  readonly #rect: PixelRect = { x: 0, y: 0, width: 0, height: 0 };
  readonly #viewProjection = new Matrix4();
  readonly #matrix = new Matrix4();
  readonly #a: ProjectedPoint = { x: 0, y: 0, w: 0 };
  readonly #b: ProjectedPoint = { x: 0, y: 0, w: 0 };
  readonly #c: ProjectedPoint = { x: 0, y: 0, w: 0 };
  #projected = new Float64Array(0);

  constructor(options: Canvas2dRendererOptions = {}) {
    this.#surface = options.canvas ?? null;
    this.#imageOf = options.imageOf ?? defaultImageOf;
    this.#contextAttributes = options.contextAttributes;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get initialized(): boolean {
    return this.#context !== null;
  }

  initialize(options?: RendererOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      if (this.#disposed) {
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "Canvas2dRenderer.initialize() called after dispose().",
        );
      }
      const candidate = options?.canvas ?? this.#surface;
      if (!isSurface(candidate)) {
        throw new FourError(
          "RENDERER_INITIALIZATION_FAILED",
          "Pass a canvas to Canvas2dRenderer.initialize({ canvas }).",
          { context: { received: typeof candidate } },
        );
      }
      const context = candidate.getContext("2d", this.#contextAttributes);
      if (!isContext(context)) {
        throw new FourError(
          "RENDERER_INITIALIZATION_FAILED",
          "Canvas 2D context unavailable or incomplete.",
        );
      }
      this.#surface = candidate;
      this.#context = context;
      if (this.#pendingSize) {
        // A resize() issued before initialize wins over the canvas's own size.
        candidate.width = this.#bufferWidth;
        candidate.height = this.#bufferHeight;
        this.#pendingSize = false;
      }
      this.#bufferWidth = candidate.width;
      this.#bufferHeight = candidate.height;
      resolve();
    });
  }

  resize(width: number, height: number, resolution = 1): void {
    const size = resolveSurfaceSize(
      width,
      height,
      resolution,
      "Canvas2dRenderer.resize",
    );
    const surface = this.#surface;
    this.#bufferWidth = size.bufferWidth;
    this.#bufferHeight = size.bufferHeight;
    if (surface !== null) {
      surface.width = this.#bufferWidth;
      surface.height = this.#bufferHeight;
    } else {
      this.#pendingSize = true;
    }
  }

  render(
    root: Node,
    views: readonly Viewport[],
    interpolation?: RenderInterpolation,
    target?: RenderTarget | null,
  ): void {
    if (this.#disposed) return;
    const context = this.#context;
    if (context === null) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Canvas2dRenderer.render() called before initialize().",
      );
    }
    if (views.length === 0) return;
    if (target != null) {
      this.#skip("render-target");
      return;
    }
    // One frame snapshot supplies every view. Keep the derived lists alive until
    // all feedback checks succeed, then draw exactly the lists we inspected.
    const items =
      interpolation === undefined
        ? buildRenderList(root, this.#items)
        : buildInterpolatedRenderList(
            root,
            interpolation.poseBuffer,
            interpolation.alpha,
            this.#items,
          );
    this.#viewItems.length = views.length;
    for (let index = 0; index < views.length; index++) {
      const view = views[index];
      const list = (this.#viewItems[index] ??= []);
      buildUnculledViewRenderList(
        items,
        view,
        list,
        resolveViewRect(
          view,
          this.#bufferWidth,
          this.#bufferHeight,
          this.#rect,
        ),
      );
      this.#assertNoFeedback(list);
    }
    for (let index = 0; index < views.length; index++) {
      const view = views[index];
      this.#drawView(context, root, view, this.#viewItems[index]);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#context = null;
    this.#surface = null;
    this.#items.length = 0;
    this.#viewItems.length = 0;
    this.#projected = new Float64Array(0);
    this.events.removeAllListeners();
  }

  #skip(key: keyof typeof skippedKinds): void {
    this.skippedItems += 1;
    if (DEV) {
      devWarnOnce(
        `render-canvas:${key}`,
        `The Canvas 2D backend does not draw ${skippedKinds[key]}; skipped (§62).`,
      );
    }
  }

  #assertNoFeedback(items: readonly RenderItem[]): void {
    const surface = this.#surface;
    for (const item of items) {
      const material = item.material as TexturedMaterial | undefined;
      const texture = material?.texture ?? material?.map;
      if (texture == null) continue;
      if ((this.#imageOf(texture) as unknown) === surface) {
        throw new FourError(
          "INVALID_RENDER_GRAPH",
          "A texture samples the active Canvas 2D surface (RFC 0004 feedback loop).",
          { context: { materialId: item.materialId } },
        );
      }
    }
  }

  #drawView(
    context: Canvas2dContextLike,
    root: Node,
    view: Viewport,
    items: readonly RenderItem[],
  ): void {
    const rect = resolveViewRect(
      view,
      this.#bufferWidth,
      this.#bufferHeight,
      this.#rect,
    );
    const top = canvasTop(rect, this.#bufferHeight);
    context.save();
    try {
      // Everything below, clear included, is confined to the view rectangle.
      context.beginPath();
      context.rect(rect.x, top, rect.width, rect.height);
      context.clip();
      const clear = getSceneBackgroundColor(root) ?? view.clearColor;
      if (clear !== undefined) {
        context.clearRect(rect.x, top, rect.width, rect.height);
        context.fillStyle = cssColor(...clear);
        context.fillRect(rect.x, top, rect.width, rect.height);
      }
      if (items.length > 0) {
        const camera = view.camera;
        camera.updateViewMatrix();
        this.#viewProjection
          .copy(camera.projectionMatrix)
          .multiply(camera.viewMatrix);
        for (const item of items) {
          this.#drawItem(context, item, rect, top);
        }
      }
    } finally {
      // A throwing imageOf/drawImage must not leak the clip into later frames.
      context.restore();
    }
  }

  #drawItem(
    context: Canvas2dContextLike,
    item: RenderItem,
    rect: PixelRect,
    top: number,
  ): void {
    switch (item.kind) {
      case "unlit":
      case "lit":
      case "standard":
      case "skinned-unlit":
      case "skinned-lit": {
        // A container node carries an empty geometry: nothing to draw.
        if (item.geometry.positions.length === 0) return;
        if (item.geometry.mode !== "triangles") {
          this.#skip("lines");
          return;
        }
        const m = item.material;
        const color = (m as { color?: readonly number[] }).color ??
          (m as { baseColor?: readonly number[] }).baseColor ?? [1, 1, 1, 1];
        context.fillStyle = cssColor(
          color[0],
          color[1],
          color[2],
          color[3] * m.opacity,
        );
        this.#fillMesh(context, item, rect, top);
        return;
      }
      case "sprite": {
        const texture = item.material.texture;
        const image = this.#imageOf(texture);
        if (image === null) {
          this.#skip("sprite-no-image");
          return;
        }
        this.#drawSprite(context, item, image, rect, top);
        return;
      }
      case "particles":
        this.#skip("particles");
        return;
      case "node":
        this.#skip("node");
        return;
    }
  }

  #fillMesh(
    context: Canvas2dContextLike,
    item: RenderItem,
    rect: PixelRect,
    top: number,
  ): void {
    const geometry = item.geometry;
    const positions = geometry.positions;
    const indices = geometry.indices;
    const start = item.drawStart ?? 0,
      end = start + (item.drawCount ?? indices?.length ?? positions.length / 3);
    const mvp = this.#matrix
      .copy(this.#viewProjection)
      .multiply(item.worldMatrix).elements;
    const m0 = mvp[0],
      m1 = mvp[1],
      m3 = mvp[3];
    const m4 = mvp[4],
      m5 = mvp[5],
      m7 = mvp[7];
    const m8 = mvp[8],
      m9 = mvp[9],
      m11 = mvp[11];
    const m12 = mvp[12],
      m13 = mvp[13],
      m15 = mvp[15];
    const halfW = rect.width * 0.5;
    const halfH = rect.height * 0.5;
    const cx = rect.x + halfW;
    const cy = top + halfH;
    let emitted = 0;
    context.beginPath();

    if (indices !== undefined && end - start > positions.length / 3) {
      const vertexFloats = positions.length;
      if (this.#projected.length < vertexFloats) {
        this.#projected = new Float64Array(vertexFloats);
      }
      const proj = this.#projected;
      for (let p = 0; p < vertexFloats; p += 3) {
        const px = positions[p],
          py = positions[p + 1],
          pz = positions[p + 2];
        const w = m3 * px + m7 * py + m11 * pz + m15;
        if (w > 0) {
          const inv = 1 / w;
          proj[p] = cx + (m0 * px + m4 * py + m8 * pz + m12) * inv * halfW;
          proj[p + 1] = cy - (m1 * px + m5 * py + m9 * pz + m13) * inv * halfH;
        }
        proj[p + 2] = w;
      }
      for (let t = start; t + 3 <= end; t += 3) {
        const oa = indices[t] * 3;
        const ob = indices[t + 1] * 3;
        const oc = indices[t + 2] * 3;
        if (proj[oa + 2] <= 0 || proj[ob + 2] <= 0 || proj[oc + 2] <= 0)
          continue;
        const ax = proj[oa],
          ay = proj[oa + 1];
        const bx = proj[ob],
          by = proj[ob + 1];
        const cxp = proj[oc],
          cyp = proj[oc + 1];
        const area = (bx - ax) * (cyp - ay) - (cxp - ax) * (by - ay);
        context.moveTo(ax, ay);
        if (area >= 0) {
          context.lineTo(bx, by);
          context.lineTo(cxp, cyp);
        } else {
          context.lineTo(cxp, cyp);
          context.lineTo(bx, by);
        }
        context.closePath();
        emitted += 1;
      }
    } else {
      for (let t = start; t + 3 <= end; t += 3) {
        const oa = (indices !== undefined ? indices[t] : t) * 3;
        const ob = (indices !== undefined ? indices[t + 1] : t + 1) * 3;
        const oc = (indices !== undefined ? indices[t + 2] : t + 2) * 3;
        const p0x = positions[oa],
          p0y = positions[oa + 1],
          p0z = positions[oa + 2];
        const aw = m3 * p0x + m7 * p0y + m11 * p0z + m15;
        if (aw <= 0) continue;
        const p1x = positions[ob],
          p1y = positions[ob + 1],
          p1z = positions[ob + 2];
        const bw = m3 * p1x + m7 * p1y + m11 * p1z + m15;
        if (bw <= 0) continue;
        const p2x = positions[oc],
          p2y = positions[oc + 1],
          p2z = positions[oc + 2];
        const cw = m3 * p2x + m7 * p2y + m11 * p2z + m15;
        if (cw <= 0) continue;
        const invA = 1 / aw,
          invB = 1 / bw,
          invC = 1 / cw;
        const ax = cx + (m0 * p0x + m4 * p0y + m8 * p0z + m12) * invA * halfW;
        const ay = cy - (m1 * p0x + m5 * p0y + m9 * p0z + m13) * invA * halfH;
        const bx = cx + (m0 * p1x + m4 * p1y + m8 * p1z + m12) * invB * halfW;
        const by = cy - (m1 * p1x + m5 * p1y + m9 * p1z + m13) * invB * halfH;
        const cxp = cx + (m0 * p2x + m4 * p2y + m8 * p2z + m12) * invC * halfW;
        const cyp = cy - (m1 * p2x + m5 * p2y + m9 * p2z + m13) * invC * halfH;
        const area = (bx - ax) * (cyp - ay) - (cxp - ax) * (by - ay);
        context.moveTo(ax, ay);
        if (area >= 0) {
          context.lineTo(bx, by);
          context.lineTo(cxp, cyp);
        } else {
          context.lineTo(cxp, cyp);
          context.lineTo(bx, by);
        }
        context.closePath();
        emitted += 1;
      }
    }
    if (emitted === 0) return;
    context.fill();
    if (this.statistics !== null) {
      this.statistics.drawCalls += 1;
      this.statistics.triangles += emitted;
    }
  }

  #drawSprite(
    context: Canvas2dContextLike,
    item: RenderItem,
    image: Canvas2dImageLike,
    rect: PixelRect,
    top: number,
  ): void {
    const { min, max } = item.geometry.bounds;
    const mvp = this.#matrix
      .copy(this.#viewProjection)
      .multiply(item.worldMatrix).elements;
    const origin = projectPoint(mvp, min.x, max.y, 0, rect, top, this.#a);
    const right = projectPoint(mvp, max.x, max.y, 0, rect, top, this.#b);
    const down = projectPoint(mvp, min.x, min.y, 0, rect, top, this.#c);
    if (origin.w <= 0 || right.w <= 0 || down.w <= 0) return;
    // Frame is bottom-left-origin texels (§55); images are top-down.
    const frame = (
      item as {
        frame?: { x: number; y: number; width: number; height: number } | null;
      }
    ).frame;
    const sw = frame?.width ?? image.width;
    const sh = frame?.height ?? image.height;
    const sx = frame?.x ?? 0;
    const sy = frame == null ? 0 : image.height - frame.y - frame.height;
    if (!(sw > 0) || !(sh > 0)) return;
    context.save();
    try {
      context.globalAlpha = Math.min(
        1,
        Math.max(0, item.material?.opacity ?? 1),
      );
      context.setTransform(
        (right.x - origin.x) / sw,
        (right.y - origin.y) / sw,
        (down.x - origin.x) / sh,
        (down.y - origin.y) / sh,
        origin.x,
        origin.y,
      );
      context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    } finally {
      context.restore();
    }
    if (this.statistics !== null) {
      this.statistics.drawCalls += 1;
      this.statistics.triangles += 2;
    }
  }
}
