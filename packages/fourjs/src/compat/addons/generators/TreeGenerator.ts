import { treeGeometry, type TreeGeometryOptions } from "@fourjs/geometry";
import { treeBarkGrain } from "../../../tree-bark.js";
import { BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import {
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from "../../standard.js";

/** Options accepted by {@link createTreeMaterial}. */
export type TreeMaterialOptions = MeshStandardMaterialParameters & {
  barkScale?: readonly [number, number, number];
};

/**
 * Creates a standard bark surface material whose default tint incorporates
 * native fourJS three-octave {@link treeBarkGrain} shading.
 */
export function createTreeMaterial(
  options: TreeMaterialOptions = {},
): MeshStandardMaterial {
  const { barkScale, ...materialOptions } = options;
  const grain = treeBarkGrain(0.25, 0.5, 0.25, barkScale);
  const baseR = Math.min(1, Math.max(0, 0.38 * grain));
  const baseG = Math.min(1, Math.max(0, 0.27 * grain));
  const baseB = Math.min(1, Math.max(0, 0.19 * grain));
  const mat = new MeshStandardMaterial({
    roughness: 0.92,
    metalness: 0.02,
    ...materialOptions,
  });
  if (materialOptions.color === undefined) {
    mat.color.setRGB(baseR, baseG, baseB);
  }
  return mat;
}

/**
 * Procedural branching tree generator backed by native `@fourjs/geometry`
 * {@link treeGeometry}.
 */
export class TreeGenerator {
  readonly parameters: TreeGeometryOptions;
  #geometry: BufferGeometry | null = null;
  #material: MeshStandardMaterial | null = null;

  constructor(options: TreeGeometryOptions = {}) {
    this.parameters = { ...options };
  }

  /** Builds a branching tree mesh using native fourJS procedural tree geometry. */
  build(
    material?: MeshStandardMaterial,
  ): Mesh<BufferGeometry, MeshStandardMaterial> {
    this.#geometry?.dispose();
    const geometry = new BufferGeometry(treeGeometry(this.parameters));
    this.#geometry = geometry;
    let resolvedMaterial = material;
    if (!resolvedMaterial) {
      this.#material?.dispose();
      resolvedMaterial = createTreeMaterial();
      this.#material = resolvedMaterial;
    }
    const mesh = new Mesh(geometry, resolvedMaterial);
    mesh.name = "Tree";
    return mesh;
  }

  /** Releases generated tree geometry and internally created material. */
  dispose(): void {
    this.#geometry?.dispose();
    this.#geometry = null;
    this.#material?.dispose();
    this.#material = null;
  }
}
