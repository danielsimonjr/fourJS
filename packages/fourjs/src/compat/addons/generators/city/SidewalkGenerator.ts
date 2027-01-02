import { sidewalkGeometry } from "../../../../city-sidewalk.js";
import { mapCityPaving } from "../../../../city-paving.js";
import { BufferGeometry } from "../../../geometry.js";
import { Matrix4 } from "../../../math.js";
import { Group } from "../../../object3d.js";
import { MeshStandardMaterial } from "../../../standard.js";
import {
  createInstances,
  type InstancedMeshBatch,
} from "./InstancedMeshGenerator.js";

/** Options accepted by {@link SidewalkGenerator}. */
export interface SidewalkGeneratorOptions {
  width?: number;
  depth?: number;
  height?: number;
  radius?: number;
  curbWidth?: number;
  curbLip?: number;
}

/**
 * Procedural city sidewalk slab + raised curb generator backed by native
 * fourJS {@link sidewalkGeometry} and {@link mapCityPaving}.
 */
export class SidewalkGenerator {
  readonly parameters: SidewalkGeneratorOptions;
  #slabGeometry: BufferGeometry | null = null;
  #curbGeometry: BufferGeometry | null = null;
  #slabMaterial: MeshStandardMaterial | null = null;
  #curbMaterial: MeshStandardMaterial | null = null;
  #slabBatch: InstancedMeshBatch | null = null;
  #curbBatch: InstancedMeshBatch | null = null;

  constructor(options: SidewalkGeneratorOptions = {}) {
    this.parameters = { ...options };
  }

  /** Builds a group containing instanced walking slabs and curb rings. */
  build(matrices: readonly Matrix4[] = [new Matrix4()]): Group {
    this.dispose();
    const { slab, curb } = sidewalkGeometry(this.parameters);
    mapCityPaving(slab, false);
    mapCityPaving(curb, true);
    const slabGeometry = new BufferGeometry(slab);
    const curbGeometry = new BufferGeometry(curb);
    const slabMaterial = new MeshStandardMaterial({
      color: 0xb6b3aa,
      roughness: 0.9,
      metalness: 0.02,
    });
    const curbMaterial = new MeshStandardMaterial({
      color: 0xbdbcb3,
      roughness: 0.78,
      metalness: 0.05,
    });

    const slabBatch = createInstances(slabGeometry, slabMaterial, matrices);
    slabBatch.name = "SidewalkSlab";
    const curbBatch = createInstances(curbGeometry, curbMaterial, matrices);
    curbBatch.name = "SidewalkCurb";

    const group = new Group();
    group.name = "Sidewalk";
    group.add(slabBatch, curbBatch);

    this.#slabGeometry = slabGeometry;
    this.#curbGeometry = curbGeometry;
    this.#slabMaterial = slabMaterial;
    this.#curbMaterial = curbMaterial;
    this.#slabBatch = slabBatch;
    this.#curbBatch = curbBatch;
    return group;
  }

  /** Releases generated sidewalk geometries, materials, and batches. */
  dispose(): void {
    this.#slabBatch?.dispose();
    this.#curbBatch?.dispose();
    this.#slabBatch = null;
    this.#curbBatch = null;
    this.#slabGeometry?.dispose();
    this.#curbGeometry?.dispose();
    this.#slabGeometry = null;
    this.#curbGeometry = null;
    this.#slabMaterial?.dispose();
    this.#curbMaterial?.dispose();
    this.#slabMaterial = null;
    this.#curbMaterial = null;
  }
}
