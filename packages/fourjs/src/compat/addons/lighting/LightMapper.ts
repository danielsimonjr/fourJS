import type { Material } from "@fourjs/materials";
import {
  LightMapper as NativeLightMapper,
  type IrradianceSampler,
  type Mesh as NativeMesh,
} from "@fourjs/render";
import { DirectionalLight, PointLight, SpotLight } from "@fourjs/scene";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Options for UV1 irradiance lightmap baking. */
export interface CompatLightMapperOptions {
  readonly lights?: readonly Object3D[];
  readonly sampler?: IrradianceSampler;
}

type NativeDirectLight = DirectionalLight | PointLight | SpotLight;

function extractDirectLights(
  objects: readonly Object3D[],
): NativeDirectLight[] {
  const result: NativeDirectLight[] = [];
  for (const obj of objects) {
    const native = obj.native;
    if (
      native instanceof DirectionalLight ||
      native instanceof PointLight ||
      native instanceof SpotLight
    ) {
      result.push(native);
    }
  }
  return result;
}

const defaultSkySampler: IrradianceSampler = (_pos, normal, _sample, out) => {
  const sky = Math.max(0, normal.y) * 0.35 + 0.15;
  out.set(sky, sky, sky);
};

/**
 * Progressive UV1 lightmap baker backed by native `@fourjs/render`
 * {@link NativeLightMapper}.
 */
export class LightMapper {
  readonly size: number;
  readonly #sampler: IrradianceSampler;
  readonly #meshes: NativeMesh<Material>[] = [];
  readonly #lights: NativeDirectLight[] = [];
  #mapper: NativeLightMapper | null = null;

  constructor(size = 256, options: CompatLightMapperOptions = {}) {
    this.size = size;
    this.#sampler = options.sampler ?? defaultSkySampler;
    if (options.lights) {
      this.#lights.push(...extractDirectLights(options.lights));
    }
  }

  /** Number of accumulated irradiance samples in the current lightmap atlas. */
  get samples(): number {
    return this.#mapper?.samples ?? 0;
  }

  /** Linear RGBA16F lightmap atlas texture managed by the native baker. */
  get texture() {
    return this.#ensureMapper().texture;
  }

  #ensureMapper(): NativeLightMapper {
    if (!this.#mapper) {
      this.#mapper = new NativeLightMapper(this.size, this.#sampler, {
        lights: this.#lights,
      });
      if (this.#meshes.length > 0) this.#mapper.addObjects(this.#meshes);
    }
    return this.#mapper;
  }

  /** Registers static UV1 meshes and direct lights for progressive lightmap baking. */
  addObjects(objects: readonly Object3D[]): void {
    const addedMeshes: NativeMesh<Material>[] = [];
    for (const obj of objects) {
      if (obj instanceof Mesh) {
        obj.syncResources();
        this.#meshes.push(obj.native);
        addedMeshes.push(obj.native);
      } else {
        const native = obj.native;
        if (
          native instanceof DirectionalLight ||
          native instanceof PointLight ||
          native instanceof SpotLight
        ) {
          this.#lights.push(native);
        }
      }
    }
    if (this.#mapper && addedMeshes.length > 0) {
      this.#mapper.addObjects(addedMeshes);
    }
  }

  /** Accumulates additional Halton-jittered irradiance samples into the atlas. */
  update(count = 1): void {
    this.#ensureMapper().update(count);
  }

  /** Clears accumulated samples and resets the lightmap atlas for a fresh bake. */
  reset(): void {
    this.#mapper?.dispose();
    this.#mapper = null;
  }

  /** Releases the lightmap atlas and borrowed scene references. */
  dispose(): void {
    this.#mapper?.dispose();
    this.#mapper = null;
    this.#meshes.length = 0;
    this.#lights.length = 0;
  }
}
