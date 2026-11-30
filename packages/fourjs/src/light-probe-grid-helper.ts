import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, SphericalHarmonics3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransform, type LightProbeGrid } from "@fourjs/scene";

const normals = [
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, -1, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 0, -1),
];
const faces = [
  0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 4, 3, 0, 1, 3, 4, 5, 3, 1, 0, 3, 5,
];

/** Displays each probe as an octahedron shaded by its six axial diffuse samples. */
export class LightProbeGridHelper extends Mesh<UnlitMaterial> {
  constructor(
    readonly grid: LightProbeGrid,
    readonly radius = 0.05,
  ) {
    if (!Number.isFinite(radius) || radius <= 0)
      throw new RangeError("Probe helper radius must be positive and finite.");
    const count = grid.coefficients.length / 27;
    const indices = new Uint32Array(count * faces.length);
    for (let i = 0; i < count; i++)
      for (let j = 0; j < faces.length; j++)
        indices[i * faces.length + j] = i * 6 + faces[j];
    super(
      new BufferGeometry({
        positions: new Float32Array(count * 18),
        colors: new Float32Array(count * 24),
        indices,
      }),
      new UnlitMaterial({ vertexColors: true }),
    );
    this.update();
  }

  /** Refreshes world positions and direction-dependent colors after grid or helper changes. */
  update(): this {
    const inverse = resolveWorldTransform(this, new Matrix4());
    if (inverse.determinantAffine() === 0)
      throw new RangeError(
        "Probe helper requires an invertible world transform.",
      );
    inverse.invert();
    const sh = new SphericalHarmonics3(),
      center = new Vector3(),
      sample = new Vector3();
    const r = this.grid.resolution;
    let i = 0;
    for (let z = 0; z < r.z; z++)
      for (let y = 0; y < r.y; y++)
        for (let x = 0; x < r.x; x++, i++) {
          this.grid.getProbePosition(x, y, z, center);
          sh.fromArray(this.grid.coefficients, i * 27);
          for (let j = 0; j < 6; j++) {
            const v = i * 6 + j;
            sample
              .copy(normals[j])
              .multiplyScalar(this.radius)
              .add(center)
              .applyMatrix4(inverse)
              .toArray(this.geometry.positions, 3 * v);
            sh.getIrradianceAt(normals[j], sample).multiplyScalar(
              this.grid.intensity / Math.PI,
            );
            const colors = this.geometry.colors!;
            colors[4 * v] = Math.max(0, sample.x);
            colors[4 * v + 1] = Math.max(0, sample.y);
            colors[4 * v + 2] = Math.max(0, sample.z);
            colors[4 * v + 3] = 1;
          }
        }
    this.geometry.markDirty();
    return this;
  }

  /** Releases the helper's mesh geometry and unlit material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
