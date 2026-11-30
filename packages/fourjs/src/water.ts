import type { BufferGeometry } from "@fourjs/geometry";
import type { NodeMaterial } from "@fourjs/materials";
import { Matrix4, Plane, Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget, type Renderer } from "@fourjs/render";
import {
  Camera,
  Node,
  PlanarReflectionCamera,
  PlanarRefractionCamera,
  copyCameraProjection,
  createFullscreenViewport,
  resolveWorldTransforms,
  resolveWorldTransform,
} from "@fourjs/scene";
import {
  buildWaterMaterial,
  type WaterShadingOptions,
} from "./water-material.js";

/** Capture size and shading for a local XY water plane whose front normal is +Z. */
export type WaterSurfaceOptions = WaterShadingOptions & {
  /** Capture width in texels, default 512. */
  readonly width?: number;
  /** Capture format, default linear HDR rgba16float. */
  readonly captureFormat?: "rgba16float" | "rgba8";
  /** Capture height in texels, default 512. */
  readonly height?: number;
};

/** Native planar water mesh with animated normal sampling and clipped scene captures. */
export class WaterSurface extends Mesh<NodeMaterial> {
  /** Source-facing color capture used by both shading modes. */
  readonly reflectionTarget: RenderTarget;
  /** Opposite-side color capture for flowing water. */
  readonly refractionTarget: RenderTarget | null;
  readonly #mirror = new PlanarReflectionCamera();
  readonly #through = new PlanarRefractionCamera();
  readonly #plane = new Plane();
  readonly #projection = new Matrix4();
  readonly #eye = new Vector3();

  constructor(geometry: BufferGeometry, options: WaterSurfaceOptions) {
    const dimensions = {
      width: options.width ?? 512,
      format: options.captureFormat ?? ("rgba16float" as const),
      height: options.height ?? 512,
    };
    const reflection = new RenderTarget(dimensions);
    const refraction =
      options.mode === "flow" ? new RenderTarget(dimensions) : null;
    super(
      geometry,
      buildWaterMaterial(
        options,
        reflection.colorTexture,
        refraction?.colorTexture,
      ),
    );
    this.reflectionTarget = reflection;
    this.refractionTarget = refraction;
  }

  /** Refresh the projected captures before drawing the main view, using absolute animation time in seconds. */
  capture(
    renderer: Pick<Renderer, "render" | "capabilities">,
    root: Node,
    camera: Camera,
    time: number,
  ): boolean {
    if (!Number.isFinite(time))
      throw new RangeError("Water animation time must be finite.");
    resolveWorldTransforms(root);
    const world = resolveWorldTransform(this);
    this.#plane.normal.set(0, 0, 1);
    this.#plane.constant = 0;
    this.#plane.applyMatrix4(world);
    camera.updateViewMatrix();
    this.#eye.setFromMatrixPosition(camera.transform.worldMatrix);
    if (this.#plane.distanceToPoint(this.#eye) <= 0) return false;
    const range = camera.projectionDepthRange;
    if (!this.#mirror.update(camera, this.#plane, range)) return false;
    if (
      this.refractionTarget &&
      !this.#through.update(camera, this.#plane, range)
    )
      return false;
    this.material
      .setUniform(
        "waterTargetY",
        renderer.capabilities.backend === "webgpu" ? -1 : 1,
      )
      .setUniform("waterTime", time)
      .setUniform("waterWorld", world.toArray())
      .setUniform("waterEye", this.#eye.toArray())
      .setUniform(
        "waterProjection",
        copyCameraProjection(camera, this.#projection, "negative-one-to-one")
          .multiply(camera.viewMatrix)
          .toArray(),
      );
    if (!this.refractionTarget)
      this.material.setUniform(
        "waterPlaneNormal",
        this.#plane.normal.toArray(),
      );
    const visible = this.visible;
    this.visible = false;
    try {
      renderer.render(
        root,
        [createFullscreenViewport(this.#mirror)],
        undefined,
        this.reflectionTarget,
      );
      if (this.refractionTarget)
        renderer.render(
          root,
          [createFullscreenViewport(this.#through)],
          undefined,
          this.refractionTarget,
        );
    } finally {
      this.visible = visible;
    }
    return true;
  }
  /** Release the captures and shader. Input geometry and normal/flow textures remain caller-owned. */
  override dispose(): void {
    this.reflectionTarget.dispose();
    this.refractionTarget?.dispose();
    this.material.dispose();
    super.dispose();
  }
}
