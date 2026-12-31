import { MarchingCubesField, marchingCubesCases } from "@fourjs/geometry";
import type { Color } from "../../basic.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/** 256-entry marching-cubes edge bitmask lookup table derived from native {@link marchingCubesCases}. */
export const edgeTable = Int32Array.from(marchingCubesCases, (edges) => {
  let mask = 0;
  for (const edge of edges) mask |= 1 << edge;
  return mask;
});

/** 4096-entry (256 × 16) marching-cubes triangle edge table derived from native {@link marchingCubesCases}. */
export const triTable = (() => {
  const table = new Int32Array(256 * 16).fill(-1);
  for (let c = 0; c < 256; c++) {
    const edges = marchingCubesCases[c];
    for (let i = 0; i < edges.length && i < 16; i++) {
      table[c * 16 + i] = edges[i];
    }
  }
  return table;
})();

/** Procedural metaball and scalar-field isosurface mesh backed by native {@link MarchingCubesField}. */
export class MarchingCubes<M extends MeshSurface = MeshSurface> extends Mesh<
  BufferGeometry,
  M
> {
  readonly isMarchingCubes = true;
  readonly resolution: number;
  readonly enableUvs: boolean;
  readonly enableColors: boolean;
  isolation = 80;
  readonly field: Float32Array;
  readonly #field: MarchingCubesField;
  readonly #maxPolyCount: number;

  constructor(
    resolution: number,
    material: M,
    enableUvs = false,
    enableColors = false,
    maxPolyCount = 10000,
  ) {
    const geometry = new BufferGeometry();
    super(geometry, material);
    this.resolution = resolution;
    this.enableUvs = enableUvs;
    this.enableColors = enableColors;
    this.#maxPolyCount = maxPolyCount;
    this.#field = new MarchingCubesField(resolution, {
      colors: enableColors,
    });
    this.field = this.#field.values;
  }

  reset(): void {
    this.#field.reset();
  }

  getCell(x: number, y: number, z: number): number {
    return this.#field.getCell(x, y, z);
  }

  setCell(x: number, y: number, z: number, value: number): void {
    this.#field.setCell(x, y, z, value);
  }

  addBall(
    ballx: number,
    bally: number,
    ballz: number,
    strength: number,
    subtract: number,
    colors?: Color,
  ): void {
    this.#field.addBall(
      ballx,
      bally,
      ballz,
      strength,
      subtract,
      colors ? { r: colors.r, g: colors.g, b: colors.b } : undefined,
    );
  }

  addPlaneX(strength: number, subtract: number): void {
    this.#field.addPlane("x", strength, subtract);
  }

  addPlaneY(strength: number, subtract: number): void {
    this.#field.addPlane("y", strength, subtract);
  }

  addPlaneZ(strength: number, subtract: number): void {
    this.#field.addPlane("z", strength, subtract);
  }

  /** Extract the current scalar field isosurface into `this.geometry`. */
  update(): void {
    const extracted = this.#field.extract(this.isolation, this.#maxPolyCount, {
      uvs: this.enableUvs,
    });
    try {
      this.geometry.setAttribute(
        "position",
        new BufferAttribute(extracted.positions.slice(), 3),
      );
      if (extracted.normals) {
        this.geometry.setAttribute(
          "normal",
          new BufferAttribute(extracted.normals.slice(), 3),
        );
      }
      if (extracted.uvs) {
        this.geometry.setAttribute(
          "uv",
          new BufferAttribute(extracted.uvs.slice(), 2),
        );
      }
      if (extracted.colors) {
        this.geometry.setAttribute(
          "color",
          new BufferAttribute(extracted.colors.slice(), 4),
        );
      }
      this.geometry.setIndex(
        extracted.indices
          ? new BufferAttribute(extracted.indices.slice(), 1)
          : null,
      );
    } finally {
      extracted.dispose();
    }
  }

  override dispose(): void {
    this.geometry.dispose();
    super.dispose();
  }
}
