import type { BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, type NodeMaterial } from "@fourjs/materials";
import { Matrix4, Plane, Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget, type Renderer } from "@fourjs/render";
import {
  Camera,
  Node,
  PlanarReflectionCamera,
  PlanarRefractionCamera,
  createFullscreenViewport,
  resolveWorldTransform,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Projected reflection or refraction on a mesh lying in its local XY plane. */
export interface PlanarSurfaceOptions {
  readonly mode: "reflection" | "refraction";
  /** Linear RGB overlay tint. Half intensity preserves the captured channel. */
  readonly color?: readonly [number, number, number];
  /** Borrow an existing target; otherwise the surface owns its capture. */
  readonly target?: RenderTarget;
  /** Dimensions of an owned linear HDR capture, default 512 by 512. */
  readonly width?: number;
  readonly height?: number;
}

/** A planar optical surface with a clipped, projectively sampled scene capture. */
export class PlanarSurface extends Mesh<NodeMaterial> {
  readonly target: RenderTarget;
  readonly #ownsTarget: boolean;
  readonly #camera: PlanarReflectionCamera | PlanarRefractionCamera;
  readonly #projection = new Matrix4();
  readonly #plane = new Plane();
  readonly #eye = new Vector3();

  constructor(geometry: BufferGeometry, options: PlanarSurfaceOptions) {
    const target =
      options.target ??
      new RenderTarget({
        width: options.width ?? 512,
        height: options.height ?? 512,
        format: "rgba16float",
      });
    const g = new NodeMaterialBuilder();
    const clip = g
      .uniform("planarProjection", "mat4")
      .multiply(g.vec4(g.attribute("position"), 1));
    const ndc = clip.swizzle("xy").divide(clip.swizzle("w"));
    const uv = ndc
      .multiply(g.vec2(0.5, g.uniform("planarY", "float")))
      .add(0.5);
    const base = g.texture(target.colorTexture, uv).swizzle("xyz");
    const tint = g.uniform("planarColor", "vec3");
    // Channel-wise overlay, including captured radiance above one.
    const blend = base.add(
      tint
        .multiply(2)
        .subtract(1)
        .multiply(base.min(g.constant([1, 1, 1]).subtract(base))),
    );
    g.output.color = g.vec4(blend, 1);
    super(geometry, g.build());
    this.target = target;
    this.#ownsTarget = options.target === undefined;
    this.#camera =
      options.mode === "reflection"
        ? new PlanarReflectionCamera()
        : new PlanarRefractionCamera();
    // r187's default sRGB 0x7f converted to linear.
    this.material.setUniform(
      "planarColor",
      options.color ?? [0.21223076, 0.21223076, 0.21223076],
    );
  }

  /** Refresh before rendering a viewport. Skips back-facing or clipped-out surfaces. */
  capture(
    renderer: Pick<Renderer, "render" | "capabilities">,
    root: Node,
    source: Camera,
    exclude: readonly Node[] = [],
  ): boolean {
    if (this.target.disposed || this.material.disposed) return false;
    resolveWorldTransforms(root);
    const world = resolveWorldTransform(this);
    this.#plane.normal.set(0, 0, 1);
    this.#plane.constant = 0;
    this.#plane.applyMatrix4(world);
    this.#eye.setFromMatrixPosition(
      source.getViewWorldMatrix(this.#projection),
    );
    if (
      this.#plane.distanceToPoint(this.#eye) <= 0 ||
      !this.#camera.update(source, this.#plane, source.projectionDepthRange)
    )
      return false;
    const visible = this.visible;
    const hidden: Node[] = [];
    this.visible = false;
    try {
      for (const node of exclude)
        if (node.visible) {
          hidden.push(node);
          node.visible = false;
        }
      renderer.render(
        root,
        [createFullscreenViewport(this.#camera)],
        undefined,
        this.target,
      );
    } finally {
      for (const node of hidden) node.visible = true;
      this.visible = visible;
    }
    this.material
      .setUniform(
        "planarY",
        renderer.capabilities.backend === "webgpu" ? -0.5 : 0.5,
      )
      .setUniform(
        "planarProjection",
        this.#projection
          .copy(this.#camera.projectionMatrix)
          .multiply(this.#camera.viewMatrix)
          .multiply(world)
          .toArray(),
      );
    return true;
  }
  /** Releases the shader and owned target. Supplied targets and geometry remain caller-owned. */
  override dispose(): void {
    if (this.#ownsTarget) this.target.dispose();
    this.material.dispose();
    super.dispose();
  }
}
