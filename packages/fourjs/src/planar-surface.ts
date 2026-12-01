import type { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  type MaterialTexture,
  type NodeMaterial,
} from "@fourjs/materials";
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
  /** Borrowed repeating linear RG displacement map for animated water refraction. */
  readonly dudvMap?: MaterialTexture;
  /** Borrow an existing target; otherwise the surface owns its capture. */
  readonly target?: RenderTarget;
  /** Optional processed capture projected in place of the raw color, including straight alpha. */
  readonly projectedCapture?: MaterialTexture;
  /** Dimensions of an owned linear HDR capture, default 512 by 512. */
  readonly width?: number;
  readonly height?: number;
  /** Allocate sampleable depth for later effects reading the owned capture. */
  readonly depthTexture?: boolean;
  /** Raster samples for the owned capture. Defaults to one. */
  readonly samples?: number;
}

/** A planar optical surface with a clipped, projectively sampled scene capture. */
export class PlanarSurface extends Mesh<NodeMaterial> {
  /** Absolute animation time in seconds, applied when capturing the displaced surface. */
  time = 0;
  readonly target: RenderTarget;
  readonly #animated: boolean;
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
        depthTexture: options.depthTexture,
        samples: options.samples,
      });
    const g = new NodeMaterialBuilder();
    const clip = g
      .uniform("planarProjection", "mat4")
      .multiply(g.vec4(g.attribute("position"), 1));
    let projected = clip.swizzle("xy");
    if (options.dudvMap) {
      const meshUv = g.uv();
      const phase = g.uniform("planarTime", "float").multiply(0.03);
      const first = g
        .texture(options.dudvMap, meshUv.add(g.vec2(phase, 0)))
        .swizzle("xy")
        .multiply(0.5);
      const wave = g
        .texture(options.dudvMap, meshUv.add(first).add(g.vec2(0, phase)))
        .swizzle("xy")
        .multiply(2)
        .subtract(1);
      // r187 adds half of this signed displacement after clip XY is biased into
      // texture space, before division by W. Here the half-scale follows below.
      projected = projected.add(wave);
    }
    const ndc = projected.divide(clip.swizzle("w"));
    const uv = ndc
      .multiply(g.vec2(0.5, g.uniform("planarY", "float")))
      .add(0.5);
    const sampled = g.texture(
      options.projectedCapture ?? target.colorTexture,
      uv,
    );
    const base = sampled.swizzle("xyz");
    const tint = g.uniform("planarColor", "vec3");
    // Channel-wise overlay, including captured radiance above one.
    const blend = base.add(
      tint
        .multiply(2)
        .subtract(1)
        .multiply(base.min(g.constant([1, 1, 1]).subtract(base))),
    );
    const alpha = options.projectedCapture
      ? sampled.swizzle("w")
      : g.constant(1);
    g.output.color = g.vec4(blend, alpha);
    super(
      geometry,
      g.build({
        transparent: !!options.projectedCapture,
        depthWrite: !options.projectedCapture,
      }),
    );
    this.#animated = options.dudvMap !== undefined;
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

  /** Match the capture to a drawing buffer in physical pixels, optionally at reduced resolution. */
  resizeCapture(width: number, height: number, resolutionScale = 1): void {
    if (
      !Number.isSafeInteger(width) ||
      width <= 0 ||
      !Number.isSafeInteger(height) ||
      height <= 0 ||
      !Number.isFinite(resolutionScale) ||
      resolutionScale <= 0
    )
      throw new RangeError(
        "Capture dimensions must be positive integers and resolution scale finite and positive.",
      );
    const scaledWidth = Math.max(1, Math.round(width * resolutionScale));
    const scaledHeight = Math.max(1, Math.round(height * resolutionScale));
    if (
      this.target.disposed ||
      this.target.width !== scaledWidth ||
      this.target.height !== scaledHeight
    )
      this.target.resize(scaledWidth, scaledHeight);
  }

  /** Camera used for the most recent capture, including its oblique projection. */
  protected get captureCamera(): Camera {
    return this.#camera;
  }

  /** Refresh before rendering a viewport. Skips back-facing or clipped-out surfaces. */
  capture(
    renderer: Pick<Renderer, "render" | "capabilities">,
    root: Node,
    source: Camera,
    exclude: readonly Node[] = [],
  ): boolean {
    if (this.target.disposed || this.material.disposed) return false;
    if (this.#animated) {
      if (!Number.isFinite(this.time))
        throw new RangeError("Planar surface time must be finite.");
      this.material.setUniform("planarTime", this.time);
    }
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
      const viewport = createFullscreenViewport(this.#camera);
      if (this.material.transparent) viewport.clearColor = [0, 0, 0, 0];
      renderer.render(root, [viewport], undefined, this.target);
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
