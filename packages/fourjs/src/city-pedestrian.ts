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
import { Quaternion, Vector3, Matrix4 } from "@fourjs/math";
import {
  loftGeometry,
  mergeVertices,
  type LoftOptions,
} from "@fourjs/geometry";
import { CityPart, cityPrimitive, mergeCityParts, part } from "./city-part.js";
import { parseObjectGeometry } from "./three-primitive.js";
const SKIN = 0,
  HEAD = 1,
  COAT = 2,
  LEGS = 3,
  SHOES = 4,
  BAG = 5,
  SLEEVE = 6,
  HANDLE = 7;
type Joint = [Vector3, number, number];
function loft(sections: Vector3[][], opts: LoftOptions = {}) {
  return new CityPart(loftGeometry(sections, opts));
}
const _down = /*@__PURE__*/ new Vector3(0, -1, 0);

function joint(parent: Vector3, length: number, swing: number, splay: number) {
  const vertical = length * Math.cos(splay);
  return new Vector3(
    parent.x + length * Math.sin(splay),
    parent.y - vertical * Math.cos(swing),
    parent.z - vertical * Math.sin(swing),
  );
}

function ring(
  center: Vector3,
  rx: number,
  rz: number,
  segments = 6,
  phase = 0,
) {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2 + phase;
    return new Vector3(
      center.x + Math.cos(a) * rx,
      center.y,
      center.z + Math.sin(a) * rz,
    );
  });
}

// Rings turn with the limb, keeping the elbow and knee sections round as the
// pose bends. The radii describe the clothing or anatomy at each joint.
function limbSections(joints: Joint[], segments = 6, phase = 0) {
  const rotation = new Quaternion();
  return joints.map(([center, rx, rz], i) => {
    const before = joints[Math.max(0, i - 1)][0];
    const after = joints[Math.min(joints.length - 1, i + 1)][0];
    rotation.setFromUnitVectors(_down, after.clone().sub(before).normalize());
    return ring(new Vector3(), rx, rz, segments, phase).map((p) =>
      p.applyQuaternion(rotation).add(center),
    );
  });
}

function limb(joints: Joint[], capEnd = true, segments = 6) {
  return loft(limbSections(joints, segments), { capEnd });
}

// The chest has broad front and back planes with rounded sides.
function torsoSection(y: number, width: number, depth: number) {
  return [
    new Vector3(width, y, depth * 0.45),
    new Vector3(width * 0.65, y, depth),
    new Vector3(-width * 0.65, y, depth),
    new Vector3(-width, y, depth * 0.45),
    new Vector3(-width, y, -depth * 0.45),
    new Vector3(-width * 0.65, y, -depth),
    new Vector3(width * 0.65, y, -depth),
    new Vector3(width, y, -depth * 0.45),
  ];
}

function hipSection(side: number) {
  const profile = [
    [1, 0.5],
    [-0.1, 1],
    [-0.8, 0.7],
    [-1, 0],
    [-0.8, -0.7],
    [-0.1, -1],
    [1, -0.5],
  ];
  const points = profile.map(
    ([x, z], i) =>
      new Vector3(
        side * 0.093 - side * x * 0.093,
        i === 0 || i === 6 ? 0.82 : 0.89,
        z * 0.1,
      ),
  );
  return side > 0 ? points.reverse() : points;
}

/** Builds a clothed pedestrian in the walking or standing pose. Geometry includes model-space clothing UVs and per-vertex surface regions. */
export function pedestrianGeometry(pose: "walk" | "stand", height = 1.75) {
  if (
    !Number.isFinite(height) ||
    height <= 0 ||
    !(pose === "walk" || pose === "stand")
  )
    throw RangeError("Invalid pedestrian height or pose.");

  const walking = pose === "walk";
  const parts: CityPart[] = [];
  const add = (geometry: CityPart, id: number) =>
    parts.push(part(geometry, id));

  const headProfile = [
    [1.75, 0.014, 0.014, -0.012],
    [1.708, 0.081, 0.081, -0.01],
    [1.656, 0.093, 0.086, 0],
    [1.617, 0.086, 0.077, 0.009],
    [1.561, 0.072, 0.065, 0.012],
    [1.532, 0.045, 0.043, 0.005],
  ];
  const headSections = headProfile.map(([y, rx, rz, z]) =>
    ring(new Vector3(0, y, z), rx, rz, 10, Math.PI / 2),
  );
  headSections[3][0].z += 0.022;
  const head = loft(headSections, { capStart: true, capEnd: true });

  // Store the unposed height alongside the loft's angular UV. Face and hair
  // masks can then follow the head as it turns and tilts.
  for (let i = 0; i < head.geometry.vertexCount; i++)
    head.geometry.uvs![i * 2] = head.geometry.positions[i * 3 + 1];

  const heads = [head];
  for (const side of [-1, 1])
    heads.push(
      cityPrimitive
        .sphere(1, 4, 2)
        .scale(0.016, 0.026, 0.018)
        .translate(side * 0.092, 1.62, -0.004),
    );
  for (const geometry of heads)
    geometry
      .translate(0, -1.535, 0)
      .rotateY(walking ? 0.14 : -0.16)
      .rotateZ(walking ? -0.02 : 0.055)
      .translate(0, 1.535, 0);

  const headOffset = 1.75 - head.geometry.computeBounds().max.y;
  for (const [index, geometry] of heads.entries())
    add(geometry.translate(0, headOffset, 0), index === 0 ? HEAD : SKIN);
  add(
    cityPrimitive
      .cylinder(0.045, 0.052, 0.1, 5, 1, true)
      .translate(0, 1.515, 0),
    SKIN,
  );

  const jacket = [
    [1.5, 0.055, 0.052],
    [1.425, 0.2, 0.1],
    [1.365, 0.195, 0.111],
    [1.285, 0.18, 0.115],
    [1.095, 0.152, 0.103],
    [1.015, 0.166, 0.108],
  ];
  add(
    loft(
      jacket.map((section) => torsoSection(section[0], section[1], section[2])),
      { capEnd: true },
    ),
    COAT,
  );
  const trousers = [];
  const hips = [];

  for (const side of [-1, 1]) {
    const swing = walking ? -side * 0.35 : side < 0 ? -0.12 : 0.06;
    const shoulder = new Vector3(side * 0.197, 1.425, 0.008);
    const upperArm = joint(shoulder, 0.075, swing, side * 0.08);
    const elbow = joint(shoulder, 0.285, swing, side * 0.08);
    const wrist = joint(elbow, 0.255, swing - 0.22, side * 0.03);
    add(
      limb(
        [
          [new Vector3(side * 0.14, 1.415, 0), 0.024, 0.035],
          [upperArm, 0.066, 0.063],
          [elbow, 0.051, 0.048],
          [wrist, 0.029, 0.033],
        ],
        false,
        5,
      ),
      SLEEVE,
    );

    const along = wrist.clone().sub(elbow).normalize();
    const hand = wrist.clone().addScaledVector(along, 0.05);
    add(
      limb(
        [
          [wrist, 0.029, 0.033],
          [hand, 0.032, 0.039],
          [wrist.clone().addScaledVector(along, 0.095), 0.019, 0.025],
        ],
        true,
        5,
      ),
      SKIN,
    );

    if (!walking && side > 0) {
      add(
        cityPrimitive
          .box(0.075, 0.21, 0.22)
          .translate(hand.x, hand.y - 0.19, hand.z),
        BAG,
      );
      add(
        new CityPart(
          parseObjectGeometry({
            type: "TorusGeometry",
            radius: 0.045,
            tube: 0.006,
            radialSegments: 3,
            tubularSegments: 4,
            arc: Math.PI,
          }).geometry,
        )
          .rotateY(Math.PI / 2)
          .translate(hand.x, hand.y - 0.08, hand.z),
        HANDLE,
      );
    }

    const shoe = loft(
      [
        shoeSection(-0.075, 0.044, -0.008),
        shoeSection(0.015, 0.054, 0.016),
        shoeSection(0.125, 0.055, -0.025),
        shoeSection(0.18, 0.036, -0.045),
      ],
      { capStart: true, capEnd: true },
    );

    // Shoe UVs retain local height and length, keeping soles and laces aligned
    // with the foot after its heel or toe is planted on the ground.
    for (let i = 0; i < shoe.geometry.vertexCount; i++) {
      shoe.geometry.uvs![i * 2] = shoe.geometry.positions[i * 3 + 1];
      shoe.geometry.uvs![i * 2 + 1] = shoe.geometry.positions[i * 3 + 2];
    }

    shoe
      .rotateX(walking ? (side < 0 ? -0.12 : 0.25) : 0)
      .rotateY(walking ? side * 0.03 : side * 0.16);

    const hip = new Vector3(side * 0.093, 0.89, 0);
    const ankle = new Vector3(
      side * (walking ? 0.105 : 0.12),
      -shoe.geometry.computeBounds().min.y,
      walking ? -side * 0.235 : side < 0 ? 0.065 : -0.025,
    );
    const knee = hip.clone().lerp(ankle, 0.53);
    knee.z += walking ? (side > 0 ? 0.095 : 0.015) : side < 0 ? 0.06 : 0.01;
    const calf = knee.clone().lerp(ankle, 0.4);
    const legSections = limbSections(
      [
        [hip, 0.087, 0.092],
        [knee, 0.062, 0.067],
        [calf, 0.066, 0.067],
        [ankle.clone().add(new Vector3(0, -0.018, 0)), 0.045, 0.046],
      ],
      7,
      Math.PI / 7 + (side > 0 ? Math.PI : 0),
    );

    // The two upper leg loops share their inner edge at the crotch. Their
    // outer edges together form one loop leading up to the waist.
    legSections[0] = hipSection(side);
    hips.push(legSections[0]);
    trousers.push(trouserLeg(legSections));
    add(shoe.translate(ankle.x, ankle.y, ankle.z), SHOES);
  }

  const crotch = [...hips[0], ...hips[1].slice(1, 6)];
  trousers.push(
    loft([ring(new Vector3(0, 1.04, 0), 0.157, 0.1, 12, Math.PI / 2), crotch]),
  );
  const pants = mergeCityParts(trousers).geometry;
  pants.normals = undefined;
  pants.uvs = undefined;
  const joinedPants = mergeVertices(pants);
  pants.dispose();
  joinedPants.computeVertexNormals();
  joinedPants.uvs = new Float32Array(joinedPants.vertexCount * 2);
  add(new CityPart(joinedPants), LEGS);

  const geometry = mergeCityParts(parts);
  const scale = height / 1.75;
  if (scale !== 1) geometry.scale(scale, scale, scale);
  return geometry.geometry;
}

// Each convex ankle ring is welded to its leg after capping. Matching the cap's
// triangle contributions preserves the weighted normals along the shoe opening.
function trouserLeg(sections: Vector3[][]) {
  const piece = loft(sections, { capEnd: true });
  const g = piece.geometry,
    ring = sections[sections.length - 1],
    n = ring.length;
  const start = g.vertexCount - n,
    offset = g.indices!.length - (n - 2) * 3;
  const capNormal = new Vector3().fromArray(g.normals!, start * 3);
  const clockwise =
    new Vector3()
      .crossVectors(ring[1].clone().sub(ring[0]), ring[2].clone().sub(ring[1]))
      .dot(capNormal) < 0;
  const active = Array.from(
    { length: n },
    (_, i) => start + (clockwise ? n - 1 - i : i),
  );
  let ear = n - 1,
    write = offset;
  while (active.length > 2) {
    const count = active.length;
    g.indices![write++] = active[(ear + count - 1) % count];
    g.indices![write++] = active[ear];
    g.indices![write++] = active[(ear + 1) % count];
    active.splice(ear, 1);
    ear = (ear + 1) % active.length;
  }
  return piece;
}
function shoeSection(z: number, width: number, top: number) {
  return [
    new Vector3(width, top - 0.025, z),
    new Vector3(width * 0.7, top, z),
    new Vector3(-width * 0.7, top, z),
    new Vector3(-width, top - 0.025, z),
    new Vector3(-width * 0.9, -0.085, z),
    new Vector3(width * 0.9, -0.085, z),
  ];
}

/** Overrides the generated pose or seed for one pedestrian placement. */
export interface PedestrianInstanceOptions {
  readonly pose?: "walk" | "stand";
  readonly seed?: number;
}

/** Splits placements into deterministic standing and walking batches with individual proportions and material seeds. */
export function pedestrianInstances(
  placements: readonly Matrix4[],
  options: readonly PedestrianInstanceOptions[] = [],
) {
  const walk = { matrices: [] as Matrix4[], seeds: [] as number[] },
    stand = { matrices: [] as Matrix4[], seeds: [] as number[] },
    matrix = new Matrix4();
  for (let i = 0; i < placements.length; i++) {
    const entry = options[i];
    const seed = entry?.seed ?? i;
    const h1 = ((Math.imul(seed, 2654435761) >>> 0) % 1000) / 1000,
      h2 = ((Math.imul(seed, 1597334677) >>> 0) % 1000) / 1000,
      h3 = ((Math.imul(seed, 3812015801) >>> 0) % 1000) / 1000;
    const scale = 0.92 + h2 * 0.15,
      width = scale * (0.9 + h3 * 0.2);
    const bucket =
      entry?.pose === "stand" || (!entry?.pose && h1 >= 0.65) ? stand : walk;
    const placement = placements[i].clone();
    bucket.matrices.push(
      entry?.pose && entry.seed === undefined
        ? placement
        : placement.multiply(matrix.makeScale(width, scale, width)),
    );
    bucket.seeds.push(seed);
  }
  return { walk, stand };
}
