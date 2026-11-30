import {
  createFullscreenViewport,
  OrthographicCamera,
  PerspectiveCamera,
  type Camera,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { COPY_EFFECT } from "./effect-pass.js";
import { RenderTarget } from "./render-target.js";
import {
  jitterProjection,
  jitter32,
  blendSamples,
  type SampleRenderer,
} from "./supersampling.js";

// Subpixel sample positions in sixteenths of a pixel, by sample level (r187).
const patterns = [
  [[0, 0]],
  [
    [4, 4],
    [-4, -4],
  ],
  [
    [-2, -6],
    [6, -2],
    [-6, 2],
    [2, 6],
  ],
  [
    [1, -3],
    [-1, 3],
    [5, 1],
    [-3, -5],
    [-5, 5],
    [-7, -1],
    [3, 7],
    [7, -7],
  ],
  [
    [1, 1],
    [-1, -3],
    [-3, 2],
    [4, -1],
    [-5, -2],
    [2, 5],
    [5, 3],
    [3, -5],
    [-2, 6],
    [0, -7],
    [-4, -6],
    [-6, 4],
    [-8, 0],
    [7, -4],
    [6, 7],
    [-7, -8],
  ],
  jitter32,
] as const;

/** Resolves a fresh set of subpixel scene renders into one antialiased frame. */
export class SSAARenderPass {
  sampleLevel = 4;
  unbiased = true;
  #disposed = false;
  #surfaces?: { sample: RenderTarget; read: RenderTarget; write: RenderTarget };
  #renderer?: SampleRenderer;

  /** Renders one through 32 subpixel views. The camera retains its authored tile and matrices. */
  render(
    renderer: SampleRenderer,
    scene: Node,
    camera: Camera,
    target: RenderTarget,
    clearColor: Viewport["clearColor"] = [0, 0, 0, 0],
  ): void {
    if (this.#disposed || target.disposed)
      throw new Error("Spatial supersampling requires a live pass and target.");
    if (!Number.isInteger(this.sampleLevel))
      throw new RangeError("Expected an integer sample level.");
    const offsets = patterns[Math.max(0, Math.min(5, this.sampleLevel))];
    const { width, height } = target;
    if (
      this.#renderer !== renderer ||
      this.#surfaces?.sample.width !== width ||
      this.#surfaces.sample.height !== height
    ) {
      this.release();
      const make = (depth: boolean) =>
        new RenderTarget({ width, height, depth, format: "rgba16float" });
      this.#surfaces = {
        sample: make(true),
        read: make(false),
        write: make(false),
      };
      this.#renderer = renderer;
    }
    const buffers = this.#surfaces,
      viewport = { ...createFullscreenViewport(camera), clearColor };
    const projection = camera.projectionMatrix.clone(),
      inverse = camera.inverseProjectionMatrix.clone();
    const tile =
      camera instanceof OrthographicCamera ||
      camera instanceof PerspectiveCamera
        ? camera.view
        : null;
    const w = tile?.enabled ? tile.width : width,
      h = tile?.enabled ? tile.height : height;
    let total = 0;
    try {
      for (const [i, [x, y]] of offsets.entries()) {
        jitterProjection(camera, projection, x, y, w, h);
        renderer.render(scene, [viewport], undefined, buffers.sample);
        const weight =
          1 / offsets.length +
          (this.unbiased ? ((i + 0.5) / offsets.length - 0.5) / 32 : 0);
        total += weight;
        if (i === 0)
          renderer.renderEffect({
            kind: "effect",
            source: buffers.sample.colorTexture,
            target: offsets.length === 1 ? target : buffers.read,
            effect: COPY_EFFECT,
          });
        else {
          blendSamples(
            renderer,
            buffers.read,
            buffers.sample,
            weight / total,
            i === offsets.length - 1 ? target : buffers.write,
          );
          [buffers.read, buffers.write] = [buffers.write, buffers.read];
        }
      }
    } finally {
      camera.projectionMatrix.copy(projection);
      camera.inverseProjectionMatrix.copy(inverse);
    }
  }
  private release(): void {
    if (this.#surfaces)
      for (const surface of Object.values(this.#surfaces)) surface.dispose();
    this.#surfaces = undefined;
  }
  /** Releases the private half-float render targets. */
  dispose(): void {
    this.release();
    this.#renderer = undefined;
    this.#disposed = true;
  }
}
