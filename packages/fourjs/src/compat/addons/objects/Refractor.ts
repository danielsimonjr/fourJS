import type { RenderTarget } from "@fourjs/render";
import { PlanarSurface } from "../../../planar-surface.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import { Object3D } from "../../object3d.js";
import type { Texture } from "../../texture.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Configuration options for {@link Refractor}. */
export interface RefractorOptions {
  readonly color?: ColorRepresentation;
  readonly textureWidth?: number;
  readonly textureHeight?: number;
  readonly clipBias?: number;
  readonly multisample?: number;
  readonly dudvMap?: Texture;
}

/** Planar refraction surface backed by native {@link PlanarSurface} (`mode: "refraction"`). */
export class Refractor extends Object3D {
  readonly isRefractor = true;
  readonly #surface: PlanarSurface;

  constructor(geometry: BufferGeometry, options: RefractorOptions = {}) {
    const color =
      options.color !== undefined ? new Color(options.color) : undefined;
    const surface = new PlanarSurface(geometry.native, {
      mode: "refraction",
      width: options.textureWidth ?? 512,
      height: options.textureHeight ?? 512,
      samples: options.multisample && options.multisample > 1 ? 4 : 1,
      dudvMap: options.dudvMap?.native,
      ...(color ? { color: [color.r, color.g, color.b] as const } : {}),
    });
    super(surface);
    this.type = "Refractor";
    this.#surface = surface;
  }

  /** Native refraction render target owned by this refractor. */
  getRenderTarget(): RenderTarget {
    return this.#surface.target;
  }

  /** Update the planar refraction capture before drawing the main scene. */
  capture(
    renderer: PassRenderer,
    scene: Object3D,
    camera: Camera,
    time?: number,
  ): boolean {
    if (time !== undefined) this.#surface.time = time;
    return this.#surface.capture(renderer.native, scene.native, camera.native);
  }

  override dispose(): void {
    this.#surface.dispose();
    super.dispose();
  }
}
