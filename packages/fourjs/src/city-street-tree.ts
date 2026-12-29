/**
 * Component geometry adapted from Three.js r187 city generators.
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
import { Vector3 } from "@fourjs/math";
import { mergeVertices } from "@fourjs/geometry";
import { CityPart, cityPrimitive, part, mergeCityParts } from "./city-part.js";
import { parseObjectGeometry } from "./three-primitive.js";
const defaults = { trunkHeight: 2.6, trunkRadius: 0.18 };
const TRUNK = 0,
  LEAF = 1,
  GRATE = 2;
const crownCenter = /* @__PURE__ */ new Vector3(0, 3.9, 0.1);
function leafClump(radius: number, x: number, y: number, z: number): CityPart {
  const original = cityPrimitive.ico(radius, 1).scale(1, 0.82, 1);
  const canopy = new CityPart(mergeVertices(original.geometry));
  original.geometry.dispose();
  const v = new Vector3(),
    p = canopy.geometry.positions;
  for (let offset = 0; offset < p.length; offset += 3) {
    v.fromArray(p, offset);
    const noise = Math.sin(v.x * 127.1 + v.y * 311.7 + v.z * 74.7) * 43758.5453;
    v.multiplyScalar(0.86 + (noise - Math.floor(noise)) * 0.3).toArray(
      p,
      offset,
    );
  }
  canopy.translate(x, y, z);
  const g = canopy.geometry;
  g.computeVertexNormals();
  const n = g.normals!,
    normal = new Vector3();
  for (let offset = 0; offset < n.length; offset += 3) {
    v.fromArray(g.positions, offset).sub(crownCenter).normalize();
    normal
      .fromArray(n, offset)
      .multiplyScalar(0.45)
      .addScaledVector(v, 0.55)
      .toArray(n, offset);
    normal.fromArray(n, offset).normalize().toArray(n, offset);
  }
  return canopy;
}
/** Builds a city street tree with a pavement grate, tapered trunk and deterministic lobed crowns. */
export function streetTreeGeometry(options: Partial<typeof defaults> = {}) {
  const p = { ...defaults, ...options };
  if (!Object.values(p).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError("Street tree dimensions must be finite and positive.");
  const r = p.trunkRadius,
    h = p.trunkHeight;

  // tree pit: dark soil sunk inside a cast-iron grate ring flush with the pavement
  const soil = cityPrimitive
    .cylinder(0.24, 0.3, 0.05, 10)
    .translate(0, 0.025, 0);
  const grate = new CityPart(
    parseObjectGeometry({
      type: "RingGeometry",
      innerRadius: 0.24,
      outerRadius: 0.62,
      thetaSegments: 16,
      phiSegments: 4,
    }).geometry,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0.045, 0);

  // the trunk flares at the root collar and tapers toward the crown
  const rootFlare = cityPrimitive
    .cylinder(r * 1.15, r * 1.6, 0.22, 8)
    .translate(0, 0.11, 0);
  const trunk = cityPrimitive
    .cylinder(r * 0.55, r * 1.1, h, 8)
    .translate(0, h / 2, 0);

  // a few bare limbs fan from the trunk top into the clumps, so the canopy
  // visibly grows out of the tree instead of hovering over it
  const limbs = [];
  for (const [rx, rz, len] of [
    [0.5, 0.2, 1.5],
    [-0.45, -0.3, 1.4],
    [0.1, -0.55, 1.2],
    [-0.15, 0.5, 1.3],
  ]) {
    limbs.push(
      cityPrimitive
        .cylinder(0.03, 0.07, len, 5)
        .translate(0, len / 2, 0)
        .rotateX(rx)
        .rotateZ(rz)
        .translate(0, h - 0.15, 0),
    );
  }

  // overlapping jittered clumps, one dominant mass with satellites tucked
  // around it so the crown reads irregular rather than as a single ball
  const clumps = [
    leafClump(2.15, 0, 3.9, 0.1),
    leafClump(1.5, 1.15, 4.35, 0.5),
    leafClump(1.45, -1.05, 3.55, -0.5),
    leafClump(1.3, 0.35, 4.75, -0.65),
    leafClump(1.25, -0.35, 4.5, 0.9),
    leafClump(1.1, 0.9, 3.3, -0.85),
  ];

  // Move the finished crown as a unit to preserve its blended normals.
  const offset = h - defaults.trunkHeight;
  if (offset !== 0) for (const clump of clumps) clump.translate(0, offset, 0);

  return mergeCityParts([
    part(soil, TRUNK),
    part(grate, GRATE),
    part(mergeCityParts([rootFlare, trunk, ...limbs]), TRUNK),
    ...clumps.map((c) => part(c, LEAF)),
  ]).geometry;
}
