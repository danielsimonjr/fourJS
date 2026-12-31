import { Color, MeshBasicMaterial } from "../../basic.js";
import type { BufferGeometry } from "../../geometry.js";
import { DoubleSide } from "../../material.js";
import { Matrix4, type Plane, type Vector4 } from "../../math.js";
import { Mesh } from "../../mesh.js";

/** Planar shadow mesh projected onto an arbitrary world plane from a directional or point light. */
export class ShadowMesh extends Mesh<BufferGeometry, MeshBasicMaterial> {
  readonly isShadowMesh = true;
  readonly meshMatrix: Matrix4;
  readonly #shadowMatrix = new Matrix4();

  constructor(mesh: Mesh) {
    const shadowMaterial = new MeshBasicMaterial({
      color: new Color(0x000000),
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      side: DoubleSide,
    });
    super(mesh.geometry, shadowMaterial);
    this.meshMatrix = mesh.matrixWorld;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
  }

  /** Project the caster mesh onto `plane` along rays from `lightPosition4D` (`w=1` point, `w=0` directional). */
  update(plane: Plane, lightPosition4D: Vector4): void {
    const dot =
      plane.normal.x * lightPosition4D.x +
      plane.normal.y * lightPosition4D.y +
      plane.normal.z * lightPosition4D.z +
      -plane.constant * lightPosition4D.w;
    const sme = this.#shadowMatrix.elements;
    const lx = lightPosition4D.x;
    const ly = lightPosition4D.y;
    const lz = lightPosition4D.z;
    const lw = lightPosition4D.w;
    const nx = plane.normal.x;
    const ny = plane.normal.y;
    const nz = plane.normal.z;
    const d = -plane.constant;

    sme[0] = dot - lx * nx;
    sme[4] = -lx * ny;
    sme[8] = -lx * nz;
    sme[12] = -lx * d;

    sme[1] = -ly * nx;
    sme[5] = dot - ly * ny;
    sme[9] = -ly * nz;
    sme[13] = -ly * d;

    sme[2] = -lz * nx;
    sme[6] = -lz * ny;
    sme[10] = dot - lz * nz;
    sme[14] = -lz * d;

    sme[3] = -lw * nx;
    sme[7] = -lw * ny;
    sme[11] = -lw * nz;
    sme[15] = dot - lw * d;

    this.matrix.multiplyMatrices(this.#shadowMatrix, this.meshMatrix);
    this.matrixWorld.copy(this.matrix);
  }

  override dispose(): void {
    this.material.dispose();
    super.dispose();
  }
}
