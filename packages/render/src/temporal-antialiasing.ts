import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  createFullscreenViewport,
  type Camera,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { COPY_EFFECT, type ScreenEffectRenderer } from "./effect-pass.js";
import type { Renderer } from "./renderer.js";
import { RenderTarget } from "./render-target.js";

// Three.js r187 SSAARenderPass, level 5, in sixteenths of a pixel.
const offsets = [
  [-4, -7],
  [-7, -5],
  [-3, -5],
  [-5, -4],
  [-1, -4],
  [-2, -2],
  [-6, -1],
  [-4, 0],
  [-7, 1],
  [-1, 2],
  [-6, 3],
  [-3, 3],
  [-7, 6],
  [-3, 6],
  [-5, 7],
  [-1, 7],
  [5, -7],
  [1, -6],
  [6, -5],
  [4, -4],
  [2, -3],
  [7, -2],
  [1, -1],
  [4, -1],
  [2, 1],
  [6, 2],
  [0, 4],
  [4, 4],
  [2, 5],
  [7, 5],
  [5, 6],
  [3, 7],
] as const;
type TemporalRenderer = Pick<Renderer, "render"> & ScreenEffectRenderer;
let graph: ShaderGraph | undefined;
function blend(
  renderer: TemporalRenderer,
  a: RenderTarget,
  b: RenderTarget,
  weight: number,
  target: RenderTarget,
) {
  if (!graph) {
    const builder = new ShaderGraphBuilder("screen");
    builder.output.color = builder
      .sampler("source")
      .mix(builder.sampler("other"), builder.uniform("weight", "float"));
    graph = builder.graph();
  }
  renderer.renderEffect({
    kind: "effect",
    source: a.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph,
      textures: { other: b.colorTexture },
      uniforms: { weight },
    },
  });
}

/** Accumulates 32 subpixel views of a static scene using linear half-float history. */
export class TemporalAntialiasingPass {
  #surfaces?: {
    hold: RenderTarget;
    sample: RenderTarget;
    read: RenderTarget;
    write: RenderTarget;
  };
  #renderer?: TemporalRenderer;
  #count = 0;
  #disposed = false;
  /** Number of jittered samples currently represented in history. */
  get sampleCount(): number {
    return this.#count;
  }
  /** Restart after changing scene content, camera projection, pose, or clear color. */
  reset(): void {
    this.#count = 0;
  }
  /** Render up to 2^sampleLevel new samples and present the current estimate into a caller-owned target. */
  render(
    renderer: TemporalRenderer,
    scene: Node,
    camera: Camera,
    target: RenderTarget,
    sampleLevel = 0,
    clearColor: Viewport["clearColor"] = [0, 0, 0, 0],
  ): void {
    if (this.#disposed || target.disposed)
      throw Error("Temporal antialiasing requires a live pass and target.");
    if (!Number.isInteger(sampleLevel) || sampleLevel < 0 || sampleLevel > 5)
      throw RangeError(
        "Temporal sample level must be an integer from zero through five.",
      );
    const { width, height } = target;
    if (
      this.#renderer !== renderer ||
      this.#surfaces?.hold.width !== width ||
      this.#surfaces.hold.height !== height
    ) {
      this.#release();
      const surface = (depth: boolean) =>
        new RenderTarget({ width, height, depth, format: "rgba16float" });
      this.#surfaces = {
        hold: surface(true),
        sample: surface(true),
        read: surface(false),
        write: surface(false),
      };
      this.#renderer = renderer;
    }
    const buffers = this.#surfaces;
    const view = { ...createFullscreenViewport(camera), clearColor };
    if (this.#count === 0)
      renderer.render(scene, [view], undefined, buffers.hold);
    const stop = Math.min(32, this.#count + 2 ** sampleLevel);
    if (this.#count < stop) {
      const projection = camera.projectionMatrix.clone(),
        inverse = camera.inverseProjectionMatrix.clone();
      try {
        while (this.#count < stop) {
          const [x, y] = offsets[this.#count];
          const e = camera.projectionMatrix.copy(projection).elements;
          for (let i = 0; i < 16; i += 4) {
            e[i] -= (x * e[i + 3]) / (8 * width);
            e[i + 1] += (y * e[i + 3]) / (8 * height);
          }
          camera.inverseProjectionMatrix.copy(camera.projectionMatrix).invert();
          renderer.render(scene, [view], undefined, buffers.sample);
          blend(
            renderer,
            this.#count === 0 ? buffers.sample : buffers.read,
            buffers.sample,
            1 / (this.#count + 1),
            buffers.write,
          );
          [buffers.read, buffers.write] = [buffers.write, buffers.read];
          this.#count++;
        }
      } finally {
        camera.projectionMatrix.copy(projection);
        camera.inverseProjectionMatrix.copy(inverse);
      }
    }
    if (this.#count === 32)
      renderer.renderEffect({
        kind: "effect",
        source: buffers.read.colorTexture,
        target,
        effect: COPY_EFFECT,
      });
    else blend(renderer, buffers.hold, buffers.read, this.#count / 32, target);
  }
  #release(): void {
    if (this.#surfaces)
      for (const surface of Object.values(this.#surfaces)) surface.dispose();
    this.#surfaces = undefined;
    this.reset();
  }
  /** Release private accumulation and capture surfaces. */
  dispose(): void {
    this.#release();
    this.#renderer = undefined;
    this.#disposed = true;
  }
}
