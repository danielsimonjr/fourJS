import { Matrix3, type Matrix4 } from "@fourjs/math";
import { createSceneLights, EXTRA_DIRECTIONAL_FLAG } from "@fourjs/render";

/** Face-center Lambert lighting for SVG's flat color fills. Vectors and light storage are reused. */
export class FaceLighting {
  readonly lights = createSceneLights();
  readonly normalMatrix = new Matrix3();
  readonly #rgb = [0, 0, 0];

  shade(
    positions: Float32Array,
    a: number,
    b: number,
    c: number,
    world: Matrix4,
    color: ArrayLike<number>,
    emissive?: ArrayLike<number>,
  ): number[] {
    const a3 = a * 3,
      b3 = b * 3,
      c3 = c * 3;
    const ax = positions[a3],
      ay = positions[a3 + 1],
      az = positions[a3 + 2];
    const bx = positions[b3],
      by = positions[b3 + 1],
      bz = positions[b3 + 2];
    const cx = positions[c3],
      cy = positions[c3 + 1],
      cz = positions[c3 + 2];

    const abx = bx - ax,
      aby = by - ay,
      abz = bz - az;
    const acx = cx - ax,
      acy = cy - ay,
      acz = cz - az;
    const fnx = aby * acz - abz * acy;
    const fny = abz * acx - abx * acz;
    const fnz = abx * acy - aby * acx;

    const nm = this.normalMatrix.elements;
    let nx = nm[0] * fnx + nm[3] * fny + nm[6] * fnz;
    let ny = nm[1] * fnx + nm[4] * fny + nm[7] * fnz;
    let nz = nm[2] * fnx + nm[5] * fny + nm[8] * fnz;
    const invN = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    nx *= invN;
    ny *= invN;
    nz *= invN;

    const lights = this.lights;
    let sumX = lights.ambientColor[0];
    let sumY = lights.ambientColor[1];
    let sumZ = lights.ambientColor[2];

    if (lights.hasDirectionalLight) {
      const dir = lights.direction;
      const dot = -(nx * dir.x + ny * dir.y + nz * dir.z);
      if (dot > 0) {
        const dc = lights.directionalColor;
        sumX += dc[0] * dot;
        sumY += dc[1] * dot;
        sumZ += dc[2] * dot;
      }
    }

    const punctualCount = lights.punctualCount;
    if (punctualCount > 0) {
      const lx = (ax + bx + cx) * (1 / 3);
      const ly = (ay + by + cy) * (1 / 3);
      const lz = (az + bz + cz) * (1 / 3);
      const w = world.elements;
      const wx = w[0] * lx + w[4] * ly + w[8] * lz + w[12];
      const wy = w[1] * lx + w[5] * ly + w[9] * lz + w[13];
      const wz = w[2] * lx + w[6] * ly + w[10] * lz + w[14];

      const params = lights.punctualParams;
      const dirs = lights.punctualDirections;
      const pPos = lights.punctualPositions;
      const pCol = lights.punctualColors;
      for (let i = 0; i < punctualCount; i++) {
        const flag = params[4 * i + 3];
        const i3 = 3 * i;
        let intensity: number;
        if (flag === EXTRA_DIRECTIONAL_FLAG) {
          intensity = Math.max(
            0,
            -(nx * dirs[i3] + ny * dirs[i3 + 1] + nz * dirs[i3 + 2]),
          );
        } else if (flag === 0) {
          const dx = pPos[i3] - wx;
          const dy = pPos[i3 + 1] - wy;
          const dz = pPos[i3 + 2] - wz;
          const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const invDist = 1 / (distance || 1);
          const range = params[4 * i];
          intensity =
            Math.max(0, (nx * dx + ny * dy + nz * dz) * invDist) *
            (range > 0 ? Math.max(0, 1 - distance / range) : 1);
        } else continue;
        sumX += pCol[i3] * intensity;
        sumY += pCol[i3 + 1] * intensity;
        sumZ += pCol[i3 + 2] * intensity;
      }
    }

    this.#rgb[0] = color[0] * sumX + (emissive?.[0] ?? 0);
    this.#rgb[1] = color[1] * sumY + (emissive?.[1] ?? 0);
    this.#rgb[2] = color[2] * sumZ + (emissive?.[2] ?? 0);
    return this.#rgb;
  }
}
