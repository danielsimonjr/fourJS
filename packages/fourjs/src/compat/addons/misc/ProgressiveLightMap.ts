import { LightMapper } from "@fourjs/render";
import type { Material } from "@fourjs/materials";
import type { Mesh as NativeMesh } from "@fourjs/render";
import { DirectionalLight, PointLight, SpotLight } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/**
 * Progressive UV1 lightmap accumulator backed by native `@fourjs/render`
 * {@link LightMapper}.
 */
export class ProgressiveLightMap {
  readonly renderer: unknown;
  readonly res: number;
  readonly lightMapObjects: Object3D[] = [];
  debugVisible = false;
  #mapper: LightMapper | null = null;
  readonly #nativeMeshes: NativeMesh<Material>[] = [];
  readonly #nativeLights: (DirectionalLight | PointLight | SpotLight)[] = [];

  constructor(renderer: unknown, res = 1024) {
    this.renderer = renderer;
    this.res = res;
  }

  /** Number of accumulated irradiance samples. */
  get samples(): number {
    return this.#mapper?.samples ?? 0;
  }

  /** Underlying native linear RGBA16F lightmap texture once created. */
  get lightmapTexture() {
    return this.#mapper?.texture ?? null;
  }

  /** Registers meshes (with UV1 coordinates) and direct lights for progressive baking. */
  addObjectsToLightMap(objects: readonly Object3D[]): void {
    for (const obj of objects) {
      this.lightMapObjects.push(obj);
      if (obj instanceof Mesh) {
        obj.syncResources();
        this.#nativeMeshes.push(obj.native);
      } else {
        const native = obj.native;
        if (
          native instanceof DirectionalLight ||
          native instanceof PointLight ||
          native instanceof SpotLight
        ) {
          this.#nativeLights.push(native);
        }
      }
    }
  }

  /** Accumulates additional Halton-jittered irradiance samples onto the UV1 atlas. */
  update(_camera?: Camera, blendWindow = 100, _blurEdges = true): void {
    if (!this.#mapper) {
      this.#mapper = new LightMapper(
        this.res,
        (_pos, normal, _sample, out) => {
          const sky = Math.max(0, normal.y) * 0.35 + 0.15;
          out.set(sky, sky, sky);
        },
        { lights: this.#nativeLights },
      );
      this.#mapper.addObjects(this.#nativeMeshes);
    }
    const step = Math.max(1, Math.min(4, Math.floor(blendWindow)));
    if (this.#mapper.samples + step <= 256) {
      this.#mapper.update(step);
    }
  }

  /** Toggles debug visualization visibility for the lightmap atlas. */
  showDebugLightmap(visible: boolean): void {
    this.debugVisible = Boolean(visible);
  }

  /** Releases the underlying native lightmap texture and object references. */
  dispose(): void {
    this.#mapper?.dispose();
    this.#mapper = null;
    this.lightMapObjects.length = 0;
    this.#nativeMeshes.length = 0;
    this.#nativeLights.length = 0;
  }
}
