import type { RenderTarget } from "@fourjs/render";
import { PlanarSurface } from "../../../planar-surface.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import { Object3D } from "../../object3d.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Configuration options for {@link Reflector}. */
export interface ReflectorOptions {
  readonly color?: ColorRepresentation;
  readonly textureWidth?: number;
  readonly textureHeight?: number;
  readonly clipBias?: number;
  readonly multisample?: number;
}

/** Planar mirror surface backed by native {@link PlanarSurface} (`mode: "reflection"`). */
export class Reflector extends Object3D {
  readonly isReflector = true;
  readonly #surface: PlanarSurface;

  constructor(geometry: BufferGeometry, options: ReflectorOptions = {}) {
    const color =
      options.color !== undefined ? new Color(options.color) : undefined;
    const surface = new PlanarSurface(geometry.native, {
      mode: "reflection",
      width: options.textureWidth ?? 512,
      height: options.textureHeight ?? 512,
      samples: options.multisample && options.multisample > 1 ? 4 : 1,
      ...(color ? { color: [color.r, color.g, color.b] as const } : {}),
    });
    super(surface);
    this.type = "Reflector";
    this.#surface = surface;
  }

  /** Native reflection render target owned by this reflector. */
  getRenderTarget(): RenderTarget {
    return this.#surface.target;
  }

  /** Update the planar mirror capture before drawing the main scene. */
  capture(renderer: PassRenderer, scene: Object3D, camera: Camera): boolean {
    return this.#surface.capture(renderer.native, scene.native, camera.native);
  }

  override dispose(): void {
    this.#surface.dispose();
    super.dispose();
  }
}
