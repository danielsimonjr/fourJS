/*!
 * Branch growth and tube topology adapted from the Three.js r187 TreeGenerator addon.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { createMulberry32, Quaternion, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";

/** Branch growth controls. Angles are degrees and lengths are local-space units. Per-level arrays repeat their last entry. */
export interface TreeGeometryOptions {
  seed?: number;
  levels?: number;
  children?: readonly number[];
  branchAngle?: readonly number[];
  angleVariance?: number;
  lengthRatio?: number;
  lengthVariance?: number;
  branchLengthFalloff?: number;
  trunkLength?: number;
  trunkRadius?: number;
  taper?: number;
  taperCurve?: number;
  rootFlare?: number;
  flareFrac?: number;
  radiusExponent?: number;
  minRadius?: number;
  minLength?: number;
  droop?: number;
  upPull?: number;
  gnarl?: readonly number[];
  radialSegments?: number;
  sectionLength?: number;
  childStart?: number;
  trunkClear?: number;
}

const defaults: Required<TreeGeometryOptions> = {
  seed: 1,
  levels: 4,
  children: [3, 12, 8],
  branchAngle: [38, 50, 58],
  angleVariance: 14,
  lengthRatio: 0.62,
  lengthVariance: 0,
  branchLengthFalloff: 0,
  trunkLength: 9,
  trunkRadius: 0.42,
  taper: 0.55,
  taperCurve: 0.7,
  rootFlare: 0.6,
  flareFrac: 0.18,
  radiusExponent: 2.3,
  minRadius: 0.05,
  minLength: 0.6,
  droop: 0.05,
  upPull: 0.3,
  gnarl: [0.05, 0.16, 0.26, 0.32],
  radialSegments: 6,
  sectionLength: 1.3,
  childStart: 0.12,
  trunkClear: 0.25,
};
interface Ring {
  pos: Vector3;
  tangent: Vector3;
  normal: Vector3;
  radius: number;
}

/** Grows one indexed branch skeleton. Each invocation returns independent geometry suitable for ordinary or instanced native meshes. */
export function treeGeometry(
  options: TreeGeometryOptions = {},
): BufferGeometry {
  const p = { ...defaults, ...options };
  for (const [key, value] of Object.entries(p)) {
    if (
      typeof value === "number"
        ? !Number.isFinite(value)
        : !value.length || !value.every(Number.isFinite)
    )
      throw new RangeError("Invalid tree parameter " + key);
  }
  if (
    !Number.isInteger(p.levels) ||
    p.levels < 1 ||
    p.levels > 128 ||
    !Number.isInteger(p.radialSegments) ||
    p.radialSegments < 3 ||
    p.children.some((n) => !Number.isInteger(n) || n < 0) ||
    p.sectionLength <= 0 ||
    p.radiusExponent <= 0 ||
    p.taperCurve < 0 ||
    (p.rootFlare > 0 && p.flareFrac <= 0)
  )
    throw new RangeError("Invalid tree branching or tube dimensions.");
  const stream = createMulberry32(p.seed >>> 0 || 1);
  const random = () => stream.nextFloat01(),
    up = new Vector3(0, 1, 0),
    axis = new Vector3(),
    turn = new Quaternion();
  const golden = Math.PI * (3 - Math.sqrt(5));
  const tubes: { rings: Ring[]; sides: number }[] = [];
  let vertexCount = 0,
    indexCount = 0;
  function grow(
    base: Vector3,
    dir: Vector3,
    length: number,
    radius: number,
    level: number,
  ): void {
    const sections = Math.max(
      3,
      Math.min(24, Math.round(length / p.sectionLength)),
    );
    const sides = Math.max(3, p.radialSegments - level);
    vertexCount += (sections + 1) * sides;
    indexCount += sections * sides * 6;
    if (vertexCount > 4_000_000)
      throw new RangeError("Tree exceeds four million vertices.");
    const step = length / sections,
      gnarl = p.gnarl[Math.min(level, p.gnarl.length - 1)];
    let tangent = dir.clone().normalize();
    const normal = new Vector3()
      .crossVectors(
        tangent,
        Math.abs(tangent.x) < 0.9 ? axis.set(1, 0, 0) : axis.set(0, 1, 0),
      )
      .normalize();
    const pos = base.clone(),
      rings: Ring[] = [];
    for (let s = 0; s <= sections; s++) {
      const t = s / sections;
      let r = radius * (1 - p.taper + p.taper * Math.pow(1 - t, p.taperCurve));
      if (level === 0 && p.rootFlare > 0) {
        const flare = Math.max(0, (p.flareFrac - t) / p.flareFrac);
        r *= 1 + p.rootFlare * flare * flare * flare;
      }
      rings.push({
        pos: pos.clone(),
        tangent: tangent.clone(),
        normal: normal.clone(),
        radius: r,
      });
      if (s === sections) break;
      const next = tangent.clone();
      next.x += (random() * 2 - 1) * gnarl;
      next.y += (random() * 2 - 1) * gnarl;
      next.z += (random() * 2 - 1) * gnarl;
      if (level > 0) next.y -= p.droop * step;
      next.normalize();
      axis.crossVectors(tangent, next);
      const sin = axis.length();
      if (sin >= 1e-6)
        normal.applyQuaternion(
          turn.setFromAxisAngle(
            axis.divideScalar(sin),
            Math.atan2(sin, tangent.dot(next)),
          ),
        );
      pos.addScaledVector(next, step);
      tangent = next;
    }
    tubes.push({ rings, sides });
    if (level >= p.levels - 1 || length < p.minLength) return;
    const count = p.children[Math.min(level, p.children.length - 1)],
      angle = p.branchAngle[Math.min(level, p.branchAngle.length - 1)];
    const drop = Math.pow(1 / count, 1 / p.radiusExponent),
      start = level === 0 ? p.trunkClear : p.childStart;
    for (let i = 0; i < count; i++) {
      const t =
        start + ((i + 0.5 + (random() - 0.5) * 0.6) / count) * (1 - start);
      const f = Math.max(0, Math.min(0.999, t)) * sections,
        k = Math.floor(f),
        frac = f - k,
        a = rings[k],
        b = rings[k + 1];
      const childTangent = a.tangent.clone().lerp(b.tangent, frac).normalize();
      const childNormal = a.normal.clone().lerp(b.normal, frac).normalize();
      const tilt =
        (angle + (random() * 2 - 1) * p.angleVariance) * (Math.PI / 180);
      const roll = i * golden + (random() * 2 - 1) * 0.4;
      const childDirection = childTangent
        .clone()
        .applyQuaternion(turn.setFromAxisAngle(childNormal, tilt))
        .applyQuaternion(turn.setFromAxisAngle(childTangent, roll));
      if (p.upPull > 0) childDirection.lerp(up, p.upPull).normalize();
      const childRadius = Math.max(
        p.minRadius,
        Math.min(radius * drop, a.radius + (b.radius - a.radius) * frac),
      );
      let childLength =
        length * p.lengthRatio * (1 - p.branchLengthFalloff * t);
      if (p.lengthVariance > 0)
        childLength *= 1 + (random() * 2 - 1) * p.lengthVariance;
      grow(
        a.pos.clone().lerp(b.pos, frac),
        childDirection,
        childLength,
        childRadius,
        level + 1,
      );
    }
  }
  grow(new Vector3(), up, p.trunkLength, p.trunkRadius, 0);
  const positions = new Float32Array(vertexCount * 3),
    normals = new Float32Array(positions.length);
  const indices =
    vertexCount > 65535
      ? new Uint32Array(indexCount)
      : new Uint16Array(indexCount);
  const binormal = new Vector3(),
    n = new Vector3();
  let vertex = 0,
    index = 0;
  const uvs = new Float32Array(vertexCount * 2);
  const chartWidth = Math.ceil(Math.sqrt(tubes.length));
  for (const [tube, { rings, sides }] of tubes.entries()) {
    const begin = vertex;
    for (const [section, ring] of rings.entries()) {
      // Concentric polygon rings form a seamless UV annulus for each open tube.
      const uvRadius = 0.14 + (0.32 * section) / (rings.length - 1);
      binormal.crossVectors(ring.tangent, ring.normal);
      for (let j = 0; j < sides; j++) {
        const theta = (j / sides) * (2 * Math.PI);
        n.copy(ring.normal)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(binormal, Math.sin(theta));
        uvs[vertex * 2] =
          ((tube % chartWidth) + 0.5 + uvRadius * Math.cos(theta)) / chartWidth;
        uvs[vertex * 2 + 1] =
          (Math.floor(tube / chartWidth) + 0.5 + uvRadius * Math.sin(theta)) /
          chartWidth;
        n.toArray(normals, vertex * 3);
        positions[vertex * 3] = ring.pos.x + n.x * ring.radius;
        positions[vertex * 3 + 1] = ring.pos.y + n.y * ring.radius;
        positions[vertex * 3 + 2] = ring.pos.z + n.z * ring.radius;
        vertex++;
      }
    }
    for (let a = begin; a < vertex - sides; a += sides) {
      for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        indices[index++] = a + j;
        indices[index++] = a + sides + next;
        indices[index++] = a + sides + j;
        indices[index++] = a + j;
        indices[index++] = a + next;
        indices[index++] = a + sides + next;
      }
    }
  }
  return new BufferGeometry({ positions, normals, indices, uvs });
}
