import {
  jitterProjection,
  jitter32,
  blendSamples,
  type SampleRenderer,
} from "./supersampling.js";
import {
  createFullscreenViewport,
  type Camera,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { SSAARenderPass } from "./spatial-supersampling.js";
import { COPY_EFFECT } from "./effect-pass.js";
import { RenderTarget } from "./render-target.js";

/** Accumulates 32 subpixel views of a static scene using linear half-float history. */
export class TemporalAntialiasingPass {
  /** When disabled, present a fresh spatially supersampled frame and reset temporal history. */
  accumulate = true;
  /** Compensate quantization in the spatial hold frame. */
  unbiased = true;
  readonly #spatial = new SSAARenderPass();
  #surfaces?: {
    hold: RenderTarget;
    sample: RenderTarget;
    read: RenderTarget;
    write: RenderTarget;
  };
  #renderer?: SampleRenderer;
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
    renderer: SampleRenderer,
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
    this.#spatial.sampleLevel = sampleLevel;
    this.#spatial.unbiased = this.unbiased;
    if (!this.accumulate) {
      this.reset();
      this.#spatial.render(renderer, scene, camera, target, clearColor);
      return;
    }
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
    if (this.#count === 0) {
      if (sampleLevel === 0)
        renderer.render(scene, [view], undefined, buffers.hold);
      else
        this.#spatial.render(renderer, scene, camera, buffers.hold, clearColor);
    }
    const stop = Math.min(32, this.#count + 2 ** sampleLevel);
    if (this.#count < stop) {
      const projection = camera.projectionMatrix.clone(),
        inverse = camera.inverseProjectionMatrix.clone();
      try {
        while (this.#count < stop) {
          const [x, y] = jitter32[this.#count];
          jitterProjection(camera, projection, x, y, width, height);
          renderer.render(scene, [view], undefined, buffers.sample);
          blendSamples(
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
    else
      blendSamples(
        renderer,
        buffers.hold,
        buffers.read,
        this.#count / 32,
        target,
      );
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
    this.#spatial.dispose();
    this.#disposed = true;
  }
}
