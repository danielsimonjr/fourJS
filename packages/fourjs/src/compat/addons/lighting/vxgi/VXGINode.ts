import type { Object3D } from "../../../object3d.js";
import { float, vec3, type TslNode } from "../../../tsl.js";
import { VXGIVolume, type VXGIVolumeOptions } from "./VXGIVolume.js";

/** Configuration options for {@link VXGINode}. */
export interface VXGINodeOptions extends VXGIVolumeOptions {
  readonly width?: number;
  readonly height?: number;
}

/**
 * Voxel Global Illumination node that manages a {@link VXGIVolume} and exposes
 * TSL nodes for diffuse GI radiance and ambient occlusion.
 */
class VXGINode {
  /** Node type identifier matching Three.js r187 `VXGINode.type`. */
  static get type(): string {
    return "VXGINode";
  }

  readonly scene: Object3D;
  readonly volume: VXGIVolume;
  width: number;
  height: number;
  #bounces: number;
  #directionalRadiance: boolean;
  #needsUpdate = true;
  #lightingNeedsUpdate = true;
  #giNode: TslNode = vec3(0, 0, 0);
  #aoNode: TslNode = float(1);

  constructor(scene: Object3D, options: VXGINodeOptions = {}) {
    this.scene = scene;
    this.#bounces = options.bounces ?? 0;
    this.#directionalRadiance = options.directionalRadiance ?? false;
    this.width = options.width ?? 1;
    this.height = options.height ?? 1;
    this.volume = new VXGIVolume(options);
  }

  /** Number of indirect diffuse lighting bounces cached in the voxel field. */
  get bounces(): number {
    return this.#bounces;
  }

  set bounces(value: number) {
    if (value !== this.#bounces) {
      this.#bounces = value;
      this.volume.bounces = value;
      this.#lightingNeedsUpdate = true;
    }
  }

  /** Whether coarser voxel radiance levels are filtered anisotropically along 6 axes. */
  get directionalRadiance(): boolean {
    return this.#directionalRadiance;
  }

  set directionalRadiance(value: boolean) {
    if (value !== this.#directionalRadiance) {
      this.#directionalRadiance = value;
      this.volume.directionalRadiance = value;
      this.#needsUpdate = true;
    }
  }

  /** True when scene voxelization needs to be rebuilt on the next update. */
  get needsUpdate(): boolean {
    return this.#needsUpdate;
  }

  set needsUpdate(value: boolean) {
    this.#needsUpdate = value;
  }

  /** True when voxel direct/indirect lighting needs re-injection. */
  get lightingNeedsUpdate(): boolean {
    return this.#lightingNeedsUpdate;
  }

  set lightingNeedsUpdate(value: boolean) {
    this.#lightingNeedsUpdate = value;
  }

  /** Sets the output viewport resolution used for screen-space GI gathering. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Prepares the GI and AO TSL output nodes. */
  setup(): TslNode {
    this.#giNode = vec3(0, 0, 0);
    this.#aoNode = float(1);
    return this.#giNode;
  }

  /** Rebuilds the backing voxel volume whenever geometry or lighting is marked dirty. */
  updateBefore(): void {
    if (!this.#needsUpdate && !this.#lightingNeedsUpdate) return;
    this.volume.update(this.scene, {
      bounces: this.#bounces,
      directionalRadiance: this.#directionalRadiance,
    });
    this.#needsUpdate = false;
    this.#lightingNeedsUpdate = false;
  }

  /** Returns the diffuse global illumination TSL vec3 node. */
  getGINode(): TslNode {
    return this.#giNode;
  }

  /** Returns the voxel ambient occlusion TSL float node. */
  getAONode(): TslNode {
    return this.#aoNode;
  }

  /** Releases the backing voxel volume resources. */
  dispose(): void {
    this.volume.dispose();
  }
}

/** Factory helper creating a {@link VXGINode} for a compat scene. */
export function vxgi(scene: Object3D, options: VXGINodeOptions = {}): VXGINode {
  return new VXGINode(scene, options);
}

// oxlint-disable-next-line import/no-default-export -- required by Three.js r187 VXGINode module surface
export default VXGINode;
