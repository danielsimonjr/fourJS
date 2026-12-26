import type { Matrix4 } from "@fourjs/math";
import {
  OrthographicCamera,
  PerspectiveCamera,
  type Camera,
} from "@fourjs/scene";
import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { ScreenEffectRenderer } from "./effect-pass.js";
import type { Renderer } from "./renderer.js";
import type { RenderTarget } from "./render-target.js";
// Three.js r187 SSAARenderPass, level 5, in sixteenths of a pixel.
export const jitter32 = [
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
/** Scene and screen-effect operations shared by spatial and temporal sampling. */
export type SampleRenderer = Pick<Renderer, "render"> & ScreenEffectRenderer;
let graph: ShaderGraph | undefined;
/** Blends the captured sample into the current half-float color estimate. */
export function blendSamples(
  renderer: SampleRenderer,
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

/** Shifts a camera's authored clip projection by a sixteenth-pixel sampling offset. */
export function jitterProjection(
  camera: Camera,
  projection: Matrix4,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  // Offset the authored tile in its logical pixels even when the target is scaled.
  if (
    (camera instanceof OrthographicCamera ||
      camera instanceof PerspectiveCamera) &&
    camera.view?.enabled
  ) {
    width = camera.view.width;
    height = camera.view.height;
  }
  const e = camera.projectionMatrix.copy(projection).elements;
  for (let i = 0; i < 16; i += 4) {
    e[i] -= (x * e[i + 3]) / (8 * width);
    e[i + 1] += (y * e[i + 3]) / (8 * height);
  }
  camera.inverseProjectionMatrix.copy(camera.projectionMatrix).invert();
}
