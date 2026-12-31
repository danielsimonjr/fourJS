import { Texture as NativeTexture } from "@fourjs/render";
import { WaterSurface } from "../../../water.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import { Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";
import type { Texture } from "../../texture.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Configuration options for sunlit {@link Water}. */
export interface WaterOptions {
  readonly textureWidth?: number;
  readonly textureHeight?: number;
  readonly waterNormals?: Texture;
  readonly sunDirection?: Vector3;
  readonly sunColor?: ColorRepresentation;
  readonly waterColor?: ColorRepresentation;
  readonly distortionScale?: number;
  readonly alpha?: number;
  readonly time?: number;
  readonly size?: number;
}

/** Sunlit planar water surface backed by native {@link WaterSurface} (`mode: "sunlit"`). */
export class Water extends Object3D {
  readonly isWater = true;
  readonly #surface: WaterSurface;
  readonly #ownedNormal?: NativeTexture;
  readonly material: {
    readonly uniforms: {
      readonly time: { value: number };
      readonly distortionScale: { value: number };
      readonly size: { value: number };
      readonly alpha: { value: number };
    };
  };

  constructor(geometry: BufferGeometry, options: WaterOptions = {}) {
    let ownedNormal: NativeTexture | undefined;
    const normalMap =
      options.waterNormals?.native ??
      (ownedNormal = new NativeTexture({
        width: 1,
        height: 1,
        data: new Uint8Array([128, 128, 255, 255]),
        wrapS: "repeat",
        wrapT: "repeat",
        filter: "linear",
        colorSpace: "linear",
      }));
    const sunColor =
      options.sunColor !== undefined ? new Color(options.sunColor) : undefined;
    const waterColor =
      options.waterColor !== undefined
        ? new Color(options.waterColor)
        : undefined;
    const sunDir = options.sunDirection;
    const surface = new WaterSurface(geometry.native, {
      mode: "sunlit",
      width: options.textureWidth ?? 512,
      height: options.textureHeight ?? 512,
      normalMap,
      ...(waterColor
        ? { color: [waterColor.r, waterColor.g, waterColor.b] as const }
        : {}),
      ...(sunColor
        ? { sunColor: [sunColor.r, sunColor.g, sunColor.b] as const }
        : {}),
      ...(sunDir
        ? { sunDirection: [sunDir.x, sunDir.y, sunDir.z] as const }
        : {}),
      distortionScale: options.distortionScale,
      scale: options.size,
      alpha: options.alpha,
    });
    super(surface);
    this.type = "Water";
    this.#surface = surface;
    this.#ownedNormal = ownedNormal;
    this.material = {
      uniforms: {
        time: { value: options.time ?? 0 },
        distortionScale: { value: options.distortionScale ?? 20 },
        size: { value: options.size ?? 1 },
        alpha: { value: options.alpha ?? 1 },
      },
    };
  }

  /** Capture planar reflection before rendering the main view. */
  capture(
    renderer: PassRenderer,
    scene: Object3D,
    camera: Camera,
    time = this.material.uniforms.time.value,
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
