import { Texture as NativeTexture } from "@fourjs/render";
import { WaterSurface } from "../../../water.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import type { Vector2 } from "../../math.js";
import { Object3D } from "../../object3d.js";
import type { Texture } from "../../texture.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Configuration options for flowing {@link Water} (`Water2`). */
export interface Water2Options {
  readonly color?: ColorRepresentation;
  readonly textureWidth?: number;
  readonly textureHeight?: number;
  readonly flowDirection?: Vector2;
  readonly flowSpeed?: number;
  readonly reflectivity?: number;
  readonly scale?: number;
  readonly flowMap?: Texture;
  readonly normalMap0?: Texture;
  readonly normalMap1?: Texture;
}

/** Reflective and refractive flowing water surface backed by native {@link WaterSurface} (`mode: "flow"`). */
export class Water extends Object3D {
  readonly isWater = true;
  readonly #surface: WaterSurface;
  readonly #ownedNormal?: NativeTexture;

  constructor(geometry: BufferGeometry, options: Water2Options = {}) {
    let ownedNormal: NativeTexture | undefined;
    const fallbackNormal = () =>
      (ownedNormal ??= new NativeTexture({
        width: 1,
        height: 1,
        data: new Uint8Array([128, 128, 255, 255]),
        wrapS: "repeat",
        wrapT: "repeat",
        filter: "linear",
        colorSpace: "linear",
      }));
    const n0 = options.normalMap0?.native ?? fallbackNormal();
    const n1 = options.normalMap1?.native ?? fallbackNormal();
    const color =
      options.color !== undefined ? new Color(options.color) : undefined;
    const dir = options.flowDirection;
    const surface = new WaterSurface(geometry.native, {
      mode: "flow",
      width: options.textureWidth ?? 512,
      height: options.textureHeight ?? 512,
      normalMaps: [n0, n1],
      flowMap: options.flowMap?.native,
      ...(dir ? { flowDirection: [dir.x, dir.y] as const } : {}),
      flowSpeed: options.flowSpeed,
      scale: options.scale,
      reflectivity: options.reflectivity,
      ...(color ? { color: [color.r, color.g, color.b] as const } : {}),
    });
    super(surface);
    this.type = "Water";
    this.#surface = surface;
    this.#ownedNormal = ownedNormal;
  }

  /** Capture both reflection and refraction targets at animation `time` (seconds). */
  capture(
    renderer: PassRenderer,
    scene: Object3D,
    camera: Camera,
    time = 0,
  ): boolean {
    return this.#surface.capture(
      renderer.native,
      scene.native,
      camera.native,
      time,
    );
  }

  override dispose(): void {
    this.#surface.dispose();
    this.#ownedNormal?.dispose();
    super.dispose();
  }
}
