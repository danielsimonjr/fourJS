import { ShaderGraphBuilder } from "@fourjs/materials";
import type { SceneLights } from "./lights.js";
import type { EffectDestinationRect, EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Optional observation of the shadow atlas actually submitted by a renderer. */
export interface ShadowMapCapture {
  readonly owners: Map<object, readonly [number, number]>;
  publish(
    target: RenderTarget | null,
    lights: SceneLights,
    topFirst: boolean,
  ): void;
}

interface ViewerRenderer {
  shadowMapCapture?: ShadowMapCapture;
  renderEffect(pass: EffectRenderPass): void;
}

function depthGraph() {
  const b = new ShaderGraphBuilder("screen");
  const tile = b.uniform("tile", "vec4");
  const coord = b.uv().multiply(tile.swizzle("zw")).add(tile.swizzle("xy"));
  const intensity = b
    .constant(1)
    .subtract(b.sampler("sourceDepth", coord).swizzle("x"));
  b.output.color = b.vec4(intensity, intensity, intensity, b.constant(1));
  return b.graph();
}

/** Displays the current renderer-owned shadow depth as inverse grayscale. Attach before drawing the scene. */
export class ShadowMapViewer implements ShadowMapCapture {
  readonly owners = new Map<object, readonly [number, number]>();
  readonly #graph = depthGraph();
  #target: RenderTarget | null = null;
  #columns = 1;
  #rows = 1;
  #count = 0;
  #topFirst = false;
  constructor(private readonly renderer: ViewerRenderer) {
    if (renderer.shadowMapCapture)
      throw new Error(
        "A shadow map viewer is already attached to this renderer.",
      );
    renderer.shadowMapCapture = this;
  }
  /** Receives the current atlas descriptor after the native shadow pass. */
  publish(target: RenderTarget | null, lights: SceneLights, topFirst: boolean) {
    if (!target) this.owners.clear();
    this.#target = target;
    this.#columns = lights.shadowAtlasColumns;
    this.#rows = lights.shadowAtlasRows;
    this.#count = lights.shadowTileCount;
    this.#topFirst = topFirst;
  }
  /** Draws a cascade or point-light face into a bottom-left destination pixel rectangle.
   * A numeric selection addresses an absolute atlas tile. Returns false when absent. */
  render(
    light: object | number,
    rect: EffectDestinationRect,
    target: RenderTarget | null = null,
    face = 0,
  ): boolean {
    const atlas = this.#target;
    if (!atlas || atlas.disposed || target?.disposed || target === atlas)
      return false;
    const range =
      typeof light === "number" ? [light, 1] : this.owners.get(light);
    if (!range || !Number.isInteger(face) || face < 0 || face >= range[1])
      return false;
    const index = range[0] + face;
    if (!Number.isInteger(index) || index < 0 || index >= this.#count)
      return false;
    const row = Math.floor(index / this.#columns);
    const tile = [
      (index % this.#columns) / this.#columns,
      (this.#topFirst ? this.#rows - 1 - row : row) / this.#rows,
      1 / this.#columns,
      1 / this.#rows,
    ];
    this.renderer.renderEffect({
      kind: "effect",
      source: atlas.colorTexture,
      target,
      rect,
      effect: {
        kind: "graph",
        graph: this.#graph,
        sourceDepth: true,
        uniforms: { tile },
      },
    });
    return true;
  }
  /** Detaches the observer. The native renderer retains its shadow resources. */
  dispose() {
    if (this.renderer.shadowMapCapture === this)
      delete this.renderer.shadowMapCapture;
    this.#target = null;
    this.owners.clear();
  }
}
