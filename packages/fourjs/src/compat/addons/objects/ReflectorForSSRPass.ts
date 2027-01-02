import type { RenderTarget } from "@fourjs/render";
import { SsrGroundReflector } from "../../../ssr-ground-reflector.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import { Object3D } from "../../object3d.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Configuration options for {@link ReflectorForSSRPass}. */
export interface ReflectorForSSRPassOptions {
  readonly color?: ColorRepresentation;
  readonly textureWidth?: number;
  readonly textureHeight?: number;
  readonly maxDistance?: number;
  readonly distanceAttenuation?: boolean;
  readonly fresnel?: boolean;
  readonly opacity?: number;
}

/** Ground reflection receiver for SSR backed by native {@link SsrGroundReflector}. */
export class ReflectorForSSRPass extends Object3D {
  readonly isReflectorForSSRPass = true;
  readonly #surface: SsrGroundReflector;

  constructor(
    geometry: BufferGeometry,
    options: ReflectorForSSRPassOptions = {},
  ) {
    const color =
      options.color !== undefined ? new Color(options.color) : undefined;
    const surface = new SsrGroundReflector(geometry.native, {
      width: options.textureWidth ?? 512,
      height: options.textureHeight ?? 512,
      ...(color ? { color: [color.r, color.g, color.b] as const } : {}),
    });
    if (options.maxDistance !== undefined)
      surface.maxDistance = options.maxDistance;
    if (options.distanceAttenuation !== undefined)
      surface.distanceAttenuation = options.distanceAttenuation;
    if (options.fresnel !== undefined) surface.fresnel = options.fresnel;
    if (options.opacity !== undefined) surface.opacity = options.opacity;
    super(surface);
    this.type = "ReflectorForSSRPass";
    this.#surface = surface;
  }

  /** Maximum reflection height in world units. */
  get maxDistance(): number {
    return this.#surface.maxDistance;
  }
  set maxDistance(value: number) {
    this.#surface.maxDistance = value;
  }

  /** Reflection opacity in `[0, 1]`. */
  get opacity(): number {
    return this.#surface.opacity;
  }
  set opacity(value: number) {
    this.#surface.opacity = value;
  }

  /** Native reflection capture render target. */
  getRenderTarget(): RenderTarget {
    return this.#surface.target;
  }

  /** Capture mirrored scene depth and color before compositing. */
  capture(renderer: PassRenderer, scene: Object3D, camera: Camera): boolean {
    return this.#surface.capture(renderer.native, scene.native, camera.native);
  }

  override dispose(): void {
    this.#surface.dispose();
    super.dispose();
  }
}
