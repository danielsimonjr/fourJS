import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  COPY_EFFECT,
  RenderTarget,
  type EffectRenderPass,
  type RenderTargetTexture,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  type Camera as NativeCamera,
  type Scene as NativeScene,
} from "@fourjs/scene";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { PassRenderer, PassTarget } from "./Pass.js";

let coverageMaskGraph: ShaderGraph | undefined;

/** Composite `filtered` over `original` using a coverage texture (`red >= 0.5`). */
export function compositeCoverageMask(
  renderer: PassRenderer,
  original: RenderTarget,
  filtered: RenderTarget,
  coverage: RenderTargetTexture,
  inverse: boolean,
  target: RenderTarget | null,
): void {
  if (!coverageMaskGraph) {
    const b = new ShaderGraphBuilder("screen");
    const inside = b.constant(0.5).step(b.sampler("coverage").swizzle("x"));
    const weight = inside.mix(
      b.constant(1).subtract(inside),
      b.uniform("inverse", "float"),
    );
    b.output.color = b.sampler("source").mix(b.sampler("filtered"), weight);
    coverageMaskGraph = b.graph();
  }
  renderer.native.renderEffect({
    kind: "effect",
    source: original.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: coverageMaskGraph,
      textures: { filtered: filtered.colorTexture, coverage },
      uniforms: { inverse: Number(inverse) },
    },
  });
}

/** Ensure a linear render target matches requested dimensions and optional depth texture. */
export function ensureLinearTarget(
  existing: RenderTarget | undefined,
  width: number,
  height: number,
  options: { float?: boolean; depthTexture?: boolean } = {},
): RenderTarget {
  const format = options.float ? "rgba16float" : "rgba8";
  const depthTexture = Boolean(options.depthTexture);
  if (
    existing &&
    !existing.disposed &&
    existing.format === format &&
    existing.depthTexture === depthTexture
  ) {
    if (existing.width !== width || existing.height !== height) {
      existing.resize(width, height);
    }
    return existing;
  }
  existing?.dispose();
  return new RenderTarget({
    width,
    height,
    format,
    colorSpace: "linear",
    depth: depthTexture,
    depthTexture,
  });
}

/** Ensure a pair of matching linear scratch targets for multi-stage screen effects. */
export function ensureScratchPair(
  existing: [RenderTarget, RenderTarget] | undefined,
  width: number,
  height: number,
  float: boolean,
): [RenderTarget, RenderTarget] {
  const first = ensureLinearTarget(existing?.[0], width, height, { float });
  const second = ensureLinearTarget(existing?.[1], width, height, { float });
  return [first, second];
}

/**
 * Resolve a depth-enabled source render target for screen-space depth effects.
 * Reuses `readBuffer.native` directly when it already carries a depth texture;
 * otherwise captures `(scene, camera)` into a lazily resized internal depth target.
 */
export function resolveDepthSource(
  renderer: PassRenderer,
  readBuffer: PassTarget,
  scene: NativeScene,
  camera: NativeCamera,
  existing: RenderTarget | undefined,
  float: boolean,
): { source: RenderTarget; owned: RenderTarget | undefined } {
  if (readBuffer.native.depthTexture) {
    return { source: readBuffer.native, owned: existing };
  }
  const owned = ensureLinearTarget(
    existing,
    readBuffer.width,
    readBuffer.height,
    { float, depthTexture: true },
  );
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 0] as [number, number, number, number],
  };
  renderer.native.render(scene, [view], undefined, owned);
  return { source: owned, owned };
}

/** Submit an ordered array of native effect passes. */
export function submitPasses(
  renderer: PassRenderer,
  passes: readonly EffectRenderPass[],
): void {
  for (const pass of passes) {
    renderer.native.renderEffect(pass);
  }
}

/** Convert an optional compatibility clear color and alpha into a linear RGBA tuple. */
export function toClearTuple(
  color: ColorRepresentation | null | undefined,
  alpha: number | null | undefined,
  renderer: PassRenderer,
): [number, number, number, number] {
  const resolved =
    color !== null && color !== undefined
      ? new Color(color)
      : renderer.getClearColor(new Color());
  const resolvedAlpha =
    alpha !== null && alpha !== undefined ? alpha : renderer.getClearAlpha();
  return [resolved.r, resolved.g, resolved.b, resolvedAlpha];
}

/** Copy a native render target to the default framebuffer when rendering to screen. */
export function presentToScreen(
  renderer: PassRenderer,
  source: RenderTarget,
): void {
  renderer.native.renderEffect({
    kind: "effect",
    source: source.colorTexture,
    target: null,
    effect: COPY_EFFECT,
  });
}
