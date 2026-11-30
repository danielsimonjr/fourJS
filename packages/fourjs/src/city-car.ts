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
import { Vector2, Vector3, Matrix4, srgbToLinear } from "@fourjs/math";
import {
  BufferGeometry,
  loftGeometry,
  type LoftOptions,
} from "@fourjs/geometry";
import { CityPart, cityPrimitive, part, mergeCityParts } from "./city-part.js";
import { parseObjectGeometry } from "./three-primitive.js";
function loft(sections: Vector3[][], opts: LoftOptions) {
  return new CityPart(loftGeometry(sections, opts));
}
function lathe(points: Vector2[], segments: number) {
  return new CityPart(
    parseObjectGeometry({ type: "LatheGeometry", points, segments }).geometry,
  );
}
function circle(
  radius: number,
  segments: number,
  thetaStart = 0,
  thetaLength = Math.PI * 2,
) {
  return new CityPart(
    parseObjectGeometry({
      type: "CircleGeometry",
      radius,
      segments,
      thetaStart,
      thetaLength,
    }).geometry,
  );
}
const BODY = 0,
  WINDOW = 1,
  TYRE = 2,
  ALLOY = 3,
  TRIM = 4,
  MIRROR = 5,
  SIGN = 6,
  FRONT = 7,
  REAR = 8;

/** Flat geometry attributes consumed by the city vehicle surface. */
export const carParts = {
  BODY,
  WINDOW,
  TYRE,
  ALLOY,
  TRIM,
  MIRROR,
  SIGN,
  FRONT,
  REAR,
} as const;

// Body sections are [ z, half-width, shoulder height, deck height ]. The cabin
// has separate base and roof corners, so changing its shape also moves its panes.
const BODY_SPECS = {
  sedan: {
    body: [
      [2.25, 0.79, 0.67, 0.79],
      [2.11, 0.89, 0.78, 0.91],
      [1.38, 0.94, 0.87, 1.0],
      [0.75, 0.92, 0.89, 1.025],
      [-0.45, 0.92, 0.91, 1.04],
      [-1.38, 0.94, 0.88, 1.06],
      [-2.1, 0.89, 0.77, 0.97],
      [-2.25, 0.81, 0.7, 0.85],
    ],
    front: { base: [0.82, 0.99, 0.78], roof: [0.69, 1.45, 0.12] },
    rear: { base: [0.83, 1.02, -1.15], roof: [0.71, 1.47, -0.72] },
    wheelRadius: 0.35,
    wheelZ: 1.38,
    wheelX: 0.83,
    pillars: [-0.3],
    lamps: [0.71, 0.76],
    sign: false,
    rails: false,
  },

  suv: {
    body: [
      [2.3, 0.84, 0.84, 0.99],
      [2.15, 0.94, 0.94, 1.1],
      [1.4, 0.98, 1.02, 1.17],
      [0.76, 0.96, 1.04, 1.19],
      [-0.45, 0.96, 1.05, 1.2],
      [-1.4, 0.98, 1.03, 1.21],
      [-2.16, 0.94, 0.94, 1.16],
      [-2.3, 0.84, 0.86, 1.03],
    ],
    front: { base: [0.86, 1.15, 0.78], roof: [0.76, 1.73, 0.18] },
    rear: { base: [0.87, 1.15, -2.12], roof: [0.77, 1.75, -1.66] },
    wheelRadius: 0.39,
    wheelZ: 1.4,
    wheelX: 0.87,
    pillars: [-0.3, -1.16],
    lamps: [0.91, 0.94],
    sign: false,
    rails: true,
  },
};

const taxi = { ...BODY_SPECS.sedan, sign: true };
type Spec = typeof BODY_SPECS.sedan;
/** Body dimensions shared by the generated mesh and its position-dependent surfaces. */
export function carBodySpec(type: "sedan" | "suv" | "taxi"): Spec {
  const spec = type === "taxi" ? taxi : BODY_SPECS[type];
  if (!spec) throw RangeError("Unknown car body type.");
  return spec;
}

function buildBody(spec: Spec) {
  const profile = spec.body;
  const radius = spec.wheelRadius + 0.055;
  const stations = new Set(profile.map((section) => section[0]));

  // Sample the arches around the axle, then interpolate the body profile at
  // those stations. Wheel size and placement no longer need hand-shaped cuts.
  for (const axle of [-spec.wheelZ, spec.wheelZ]) {
    for (let i = 0; i <= 6; i++)
      stations.add(axle + radius * Math.cos((i / 6) * Math.PI));
  }

  const sections = Array.from(stations)
    .sort((a, b) => b - a)
    .map((z) => {
      let index = 0;
      while (index < profile.length - 2 && z < profile[index + 1][0]) index++;

      const a = profile[index],
        b = profile[index + 1];
      const t = (z - a[0]) / (b[0] - a[0]);
      const w = a[1] + (b[1] - a[1]) * t;
      const shoulder = a[2] + (b[2] - a[2]) * t;
      const deck = a[3] + (b[3] - a[3]) * t;
      const distance = Math.abs(Math.abs(z) - spec.wheelZ);
      const sill =
        distance <= radius
          ? spec.wheelRadius +
            Math.sqrt(Math.max(0, radius * radius - distance * distance))
          : 0.28;

      const right = [
        new Vector3(w * 0.82, sill, z),
        new Vector3(w * 0.97, sill + (shoulder - sill) * 0.12, z),
        new Vector3(w, shoulder, z),
        new Vector3(w * 0.91, deck - 0.025, z),
        new Vector3(w * 0.52, deck, z),
      ];

      return [
        ...right,
        ...right
          .slice()
          .reverse()
          .map((p) => new Vector3(-p.x, p.y, p.z)),
      ].reverse();
    });

  const geometry = part(loft(sections, { capStart: true, capEnd: true }), BODY);
  const normals = geometry.geometry.normals!;
  const ids = geometry.geometry.getAttribute("partId")!.array;
  for (let i = 0; i < ids.length; i++) {
    if (normals[i * 3 + 2] > 0.9999) ids[i] = FRONT;
    if (normals[i * 3 + 2] < -0.9999) ids[i] = REAR;
  }

  return geometry;
}

// Independent panel vertices preserve the crease at each pillar and roof edge.
// Their UVs also give the material an exact outline for the window seals.
function panel(corners: Vector3[], id: number, curved = false) {
  const columns = curved ? 4 : 1,
    rows = curved ? 2 : 1;
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const normal = corners[1]
    .clone()
    .sub(corners[0])
    .cross(corners[3].clone().sub(corners[0]))
    .normalize();

  for (let y = 0; y <= rows; y++) {
    const v = y / rows;
    for (let x = 0; x <= columns; x++) {
      const u = x / columns;
      const p = corners[0]
        .clone()
        .lerp(corners[1], u)
        .lerp(corners[3].clone().lerp(corners[2], u), v);
      if (curved) {
        const arch = 4 * u * (1 - u);
        p.y += arch * v * 0.035;
        p.addScaledVector(normal, arch * 4 * v * (1 - v) * 0.025);
      }

      p.toArray(positions, positions.length);
      uvs.push(u, v);

      if (x < columns && y < rows) {
        const a = y * (columns + 1) + x,
          b = a + 1,
          d = a + columns + 1,
          c = d + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  const geometry = new BufferGeometry({
    positions: Float32Array.from(positions),
    uvs: Float32Array.from(uvs),
    indices: Uint16Array.from(indices),
  });
  geometry.computeVertexNormals();
  return part(new CityPart(geometry), id);
}

/** Builds a sedan, SUV or signed taxi mesh with curved glass, wheel wells and material part IDs. */
export function carGeometry(type: "sedan" | "suv" | "taxi") {
  const spec = carBodySpec(type);

  const parts = [buildBody(spec)];
  const corner = (point: number[], side: number) =>
    new Vector3(point[0] * side, point[1], point[2]);
  const fl = corner(spec.front.base, -1),
    fr = corner(spec.front.base, 1);
  const rl = corner(spec.rear.base, -1),
    rr = corner(spec.rear.base, 1);
  const tfl = corner(spec.front.roof, -1),
    tfr = corner(spec.front.roof, 1);
  const trl = corner(spec.rear.roof, -1),
    trr = corner(spec.rear.roof, 1);

  parts.push(
    panel([fl, fr, tfr, tfl], WINDOW, true),
    panel([rr, rl, trl, trr], WINDOW, true),
    panel([fr, rr, trr, tfr], WINDOW),
    panel([rl, fl, tfl, trl], WINDOW),
  );

  const roof = [spec.front.roof, spec.rear.roof].map(([width, y, z]) =>
    Array.from({ length: 5 }, (_, i) => {
      const u = i / 4;
      return new Vector3((u * 2 - 1) * width, y + 4 * u * (1 - u) * 0.035, z);
    }),
  );
  parts.push(part(loft(roof, { closed: false }), BODY));

  const r = spec.wheelRadius;
  const rim = r * 0.64;
  const width = r * 0.68;
  const wheelProfile = [
    new Vector2(r * 0.93, -width * 0.44),
    new Vector2(r, -width * 0.12),
    new Vector2(r * 0.98, width * 0.27),
    new Vector2(rim + 0.014, width * 0.44),
  ];

  for (const side of [-1, 1]) {
    for (const z of [-spec.wheelZ, spec.wheelZ]) {
      const x = side * spec.wheelX;
      const tyre = lathe(wheelProfile, 24)
        .rotateZ((-side * Math.PI) / 2)
        .translate(x, r, z);
      const lip = lathe(
        [
          new Vector2(rim + 0.014, width * 0.44),
          new Vector2(rim, width * 0.29),
        ],
        24,
      )
        .rotateZ((-side * Math.PI) / 2)
        .translate(x, r, z);
      const hub = circle(rim, 24);
      hub.geometry.positions[2] = -0.015;
      hub.geometry.computeVertexNormals();
      hub
        .rotateY((side * Math.PI) / 2)
        .translate(x + side * width * 0.29, r, z);
      const well = circle(r + 0.06, 8, 0, Math.PI)
        .rotateY((side * Math.PI) / 2)
        .translate(x - side * (width * 0.5 + 0.02), r, z);

      parts.push(
        part(tyre, TYRE),
        part(lip, ALLOY),
        part(hub, ALLOY),
        part(well, TRIM),
      );
    }

    const mirror = cityPrimitive
      .box(0.16, 0.1, 0.2)
      .rotateY(side * 0.2)
      .translate(
        side * (spec.body[2][1] + 0.06),
        spec.front.base[1] + 0.05,
        spec.front.base[2] - 0.16,
      );
    parts.push(part(mirror, MIRROR));

    if (spec.rails) {
      const sections = [0.06, 0.13, 0.87, 0.94].map((t, i) => {
        const z = tfr.z + (trr.z - tfr.z) * t;
        const roofWidth = tfr.x + (trr.x - tfr.x) * t;
        const y =
          tfr.y +
          (trr.y - tfr.y) * t +
          (1 - (0.63 / roofWidth) ** 2) * 0.035 +
          (i === 0 || i === 3 ? 0.005 : 0.05);
        const x = side * 0.63;
        return [
          new Vector3(x - 0.022, y - 0.018, z),
          new Vector3(x + 0.022, y - 0.018, z),
          new Vector3(x + 0.022, y + 0.018, z),
          new Vector3(x - 0.022, y + 0.018, z),
        ].reverse();
      });
      parts.push(part(loft(sections, { capStart: true, capEnd: true }), TRIM));
    }
  }

  if (spec.sign) {
    const roofY = (tfr.y + trr.y) / 2 + 0.04;
    const section = (w: number, d: number, y: number) => [
      new Vector3(w, y, d),
      new Vector3(-w, y, d),
      new Vector3(-w, y, -d),
      new Vector3(w, y, -d),
    ];
    const sign = loft(
      [section(0.16, 0.065, roofY + 0.1), section(0.2, 0.095, roofY)],
      { capStart: true, capEnd: true },
    ).translate(0, 0, -0.2);
    parts.push(part(sign, SIGN));
  }

  return mergeCityParts(parts).geometry;
}

/** Groups city cars into instanced shells and writes their authored sRGB paint in linear RGB. */
export function carInstances(
  cars: readonly { matrix: Matrix4; color: number }[],
) {
  const groups = new Map<
    "sedan" | "suv" | "taxi",
    { matrices: Matrix4[]; colors: number[] }
  >();
  for (const [i, car] of cars.entries()) {
    const type =
      car.color === 0xf5c518
        ? "taxi"
        : ((i * 2654435761) >>> 0) % 100 < 42
          ? "suv"
          : "sedan";
    let bucket = groups.get(type);
    if (!bucket) {
      bucket = { matrices: [], colors: [] };
      groups.set(type, bucket);
    }
    bucket.matrices.push(car.matrix);
    for (const shift of [16, 8, 0])
      bucket.colors.push(srgbToLinear(((car.color >>> shift) & 255) / 255));
  }
  return groups;
}
