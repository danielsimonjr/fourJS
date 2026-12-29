import type { BufferGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { RenderTarget, type Renderer } from "@fourjs/render";
import { copyCameraProjection, type Node, type Camera } from "@fourjs/scene";
import { PlanarSurface } from "./planar-surface.js";

function groundOpacity() {
  const g = new ShaderGraphBuilder("screen"),
    uv = g.attribute("uv");
  const depth = g.sampler("sourceDepth", uv).swizzle("x");
  const world = g
    .uniform("worldFromClip", "mat4")
    .multiply(g.vec4(uv.multiply(2).subtract(1), depth, 1));
  const height = world.swizzle("y").divide(world.swizzle("w"));
  const options = g.uniform("options", "vec4");
  const ratio = g.constant(1).subtract(height.divide(options.swizzle("x")));
  const distance = g
    .constant(1)
    .mix(ratio.multiply(ratio), options.swizzle("y"));
  g.output.color = g.vec4(
    g.sampler("source", uv).swizzle("xyz"),
    height
      .step(options.swizzle("x"))
      .multiply(distance)
      .multiply(options.swizzle("z"))
      .multiply(options.swizzle("w")),
  );
  return g.graph();
}
let graph: ReturnType<typeof groundOpacity> | undefined;

/** Ground receiver that filters mirrored scene depth by world Y before projecting the reflection. */
export class SsrGroundReflector extends PlanarSurface {
  maxDistance = 180;
  distanceAttenuation = true;
  fresnel = true;
  private readonly filtered: RenderTarget;
  private readonly inverse = new Matrix4();
  private readonly world = new Matrix4();
  constructor(
    geometry: BufferGeometry,
    options: {
      width?: number;
      height?: number;
      color?: readonly [number, number, number];
    } = {},
  ) {
    const dimensions = {
      width: options.width ?? 512,
      height: options.height ?? 512,
      format: "rgba16float" as const,
    };
    const target = new RenderTarget({ ...dimensions, depthTexture: true });
    const filtered = new RenderTarget({ ...dimensions, depth: false });
    super(geometry, {
      mode: "reflection",
      target,
      projectedCapture: filtered.colorTexture,
      color: options.color,
    });
    this.filtered = filtered;
    this.opacity = 0.5;
  }
  override resizeCapture(
    width: number,
    height: number,
    resolutionScale = 1,
  ): void {
    super.resizeCapture(width, height, resolutionScale);
    if (
      this.filtered.width !== this.target.width ||
      this.filtered.height !== this.target.height
    )
      this.filtered.resize(this.target.width, this.target.height);
  }

  override capture(
    renderer: Pick<Renderer, "render" | "renderEffect" | "capabilities">,
    root: Node,
    camera: Camera,
    exclude: readonly Node[] = [],
  ): boolean {
    if (!(
      this.maxDistance > 0 &&
      Number.isFinite(this.maxDistance) &&
      this.opacity >= 0 &&
      this.opacity <= 1
    ))
      throw new RangeError(
        "Expected a positive reflection distance and unit opacity.",
      );
    if (!renderer.renderEffect)
      throw new Error("Ground reflections require graph effect rendering.");
    if (!super.capture(renderer, root, camera, exclude)) return false;
    const captured = this.captureCamera;
    copyCameraProjection(
      captured,
      this.inverse,
      this.target.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
    ).invert();
    captured.getViewWorldMatrix(this.world).multiply(this.inverse);
    const eye = camera.position,
      length = eye.lengthSq();
    const fresnel = this.fresnel
      ? length
        ? 1 - (eye.y * eye.y) / length
        : 0.5
      : 1;
    renderer.renderEffect({
      kind: "effect",
      source: this.target.colorTexture,
      target: this.filtered,
      effect: {
        kind: "graph",
        graph: (graph ??= groundOpacity()),
        sourceDepth: true,
        uniforms: {
          worldFromClip: this.world.toArray(),
          options: [
            this.maxDistance,
            Number(this.distanceAttenuation),
            this.opacity,
            fresnel,
          ],
        },
      },
    });
    return true;
  }
  override dispose() {
    this.filtered.dispose();
    this.target.dispose();
    super.dispose();
  }
}
