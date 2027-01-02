import {
  bakeLightProbeGrid,
  type LightProbeBakeOptions,
  type Renderer,
} from "@fourjs/render";
import {
  LightProbeGrid as NativeLightProbeGrid,
  type Node,
} from "@fourjs/scene";
import { Box3, Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";

/** Renderer accepted by {@link LightProbeGrid.bake}. */
export type LightProbeRendererInput = Renderer | { readonly native: Renderer };

/** Scene accepted by {@link LightProbeGrid.bake}. */
export type LightProbeSceneInput = Node | { readonly native: Node };

/** Volume of 3D spherical-harmonic light probes backed by native {@link NativeLightProbeGrid}. */
export class LightProbeGrid extends Object3D {
  readonly isLightProbeGrid = true;
  override type = "LightProbeGrid";
  declare readonly native: NativeLightProbeGrid;
  readonly boundingBox = new Box3();

  constructor(
    width = 1,
    height = 1,
    depth = 1,
    nx = Math.max(1, Math.round(width)),
    ny = Math.max(1, Math.round(height)),
    nz = Math.max(1, Math.round(depth)),
  ) {
    super(new NativeLightProbeGrid(width, height, depth, nx, ny, nz));
    this.updateBoundingBox();
  }

  /** Grid width along local X. */
  get width(): number {
    return this.native.width;
  }

  /** Grid height along local Y. */
  get height(): number {
    return this.native.height;
  }

  /** Grid depth along local Z. */
  get depth(): number {
    return this.native.depth;
  }

  /** Immutable per-axis probe resolution counts. */
  get resolution(): Readonly<{ x: number; y: number; z: number }> {
    return this.native.resolution;
  }

  /** Intensity multiplier for irradiance sampled from this volume. */
  get intensity(): number {
    return this.native.intensity;
  }

  set intensity(value: number) {
    this.native.intensity = value;
  }

  /** Priority used when multiple probe grids overlap. */
  get priority(): number {
    return this.native.priority;
  }

  set priority(value: number) {
    this.native.priority = value;
  }

  /** Packed linear RGB spherical-harmonic coefficients, 27 floats per probe. */
  get coefficients(): Float32Array {
    return this.native.coefficients;
  }

  /** Returns the world-space center of probe `(x, y, z)`. */
  getProbePosition(
    x: number,
    y: number,
    z: number,
    target = new Vector3(),
  ): Vector3 {
    this.updateWorldMatrix(true, false);
    this.native.getProbePosition(x, y, z, target);
    return target;
  }

  /** Recomputes the world-space axis-aligned bounding box of this probe volume. */
  updateBoundingBox(): Box3 {
    this.updateWorldMatrix(true, false);
    const hx = this.width * 0.5;
    const hy = this.height * 0.5;
    const hz = this.depth * 0.5;
    this.boundingBox.min.set(-hx, -hy, -hz);
    this.boundingBox.max.set(hx, hy, hz);
    this.boundingBox.applyMatrix4(this.matrixWorld);
    return this.boundingBox;
  }

  /** Captures HDR cube faces per probe and projects them into L2 spherical harmonics. */
  async bake(
    renderer: LightProbeRendererInput,
    scene: LightProbeSceneInput,
    options?: LightProbeBakeOptions,
  ): Promise<void> {
    const nativeRenderer = "native" in renderer ? renderer.native : renderer;
    const nativeScene = "native" in scene ? scene.native : scene;
    await bakeLightProbeGrid(nativeRenderer, nativeScene, this.native, options);
  }

  /**
   * Dispatches the `dispose` event. The grid stays in its parent and keeps its
   * coefficients, because both are plain memory that the collector reclaims.
   */
  override dispose(): void {
    super.dispose();
  }
}
