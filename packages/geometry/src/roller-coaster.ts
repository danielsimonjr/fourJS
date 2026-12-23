import { Quaternion, Vector3, srgbToLinear } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";
import type { Point3D } from "./primitives-3d.js";

/** Projects an arc-length sampled track onto the ground as a continuous shadow ribbon. */
export function rollerCoasterShadowGeometry(
  curve: { getPointAt(fraction: number): Point3D },
  divisions: number,
  width = 0.6,
): BufferGeometry {
  requireSegments("divisions", divisions, 1);
  requirePositive("width", width);
  const positions = new Float32Array(requireVertexCount(divisions * 6) * 3);
  const start = curve.getPointAt(0);
  let px = start.x,
    pz = start.z;
  let offsetX = 0,
    offsetZ = -width / 2;
  for (let i = 1; i <= divisions; i++) {
    const { x, z } = curve.getPointAt(i / divisions);
    const heading = Math.atan2(x - px, z - pz);
    const ox = (width / 2) * Math.cos(heading),
      oz = (-width / 2) * Math.sin(heading);
    const left = [x - ox, 0, z - oz],
      right = [x + ox, 0, z + oz];
    const previousLeft = [px - offsetX, 0, pz - offsetZ];
    positions.set(
      [
        ...left,
        ...right,
        ...previousLeft,
        ...right,
        px + offsetX,
        0,
        pz + offsetZ,
        ...previousLeft,
      ],
      (i - 1) * 18,
    );
    px = x;
    pz = z;
    offsetX = ox;
    offsetZ = oz;
  }
  return new BufferGeometry({ positions });
}

/** Creates the coaster sky's horizontal cloud quads using a caller-owned random source. */
export function rollerCoasterSkyGeometry(
  random: () => number,
  count = 100,
): BufferGeometry {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("Expected a nonnegative integer cloud count.");
  const positions = new Float32Array(requireVertexCount(count * 6) * 3);
  for (let i = 0; i < count; i++) {
    const x = 800 * draw(random) - 400,
      y = 50 + 50 * draw(random),
      z = 800 * draw(random) - 400,
      r = 20 + 40 * draw(random);
    positions.set(
      [
        x - r,
        y,
        z - r,
        x + r,
        y,
        z - r,
        x - r,
        y,
        z + r,
        x + r,
        y,
        z - r,
        x + r,
        y,
        z + r,
        x - r,
        y,
        z + r,
      ],
      i * 18,
    );
  }
  return new BufferGeometry({ positions });
}

/** Reads a uniform variate from the application's seeded source. */
function draw(random: () => number): number {
  const value = random();
  if (!(value >= 0 && value < 1))
    throw new RangeError("Expected randomness in [0,1).");
  return value;
}

/** Scatters crossed triangular trees on terrain sampled by a downward ray from y=50.
 * Return the nearest ground height or null for a miss. Only hits consume appearance samples.
 */
export function rollerCoasterTreesGeometry(
  groundHeight: (x: number, z: number) => number | null,
  random: () => number,
  attempts = 2000,
): BufferGeometry {
  if (!Number.isSafeInteger(attempts) || attempts < 0)
    throw new RangeError("Expected a nonnegative integer attempt count.");
  requireVertexCount(attempts * 6);
  const positions: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < attempts; i++) {
    const x = 500 * draw(random) - 250,
      z = 500 * draw(random) - 250,
      y = groundHeight(x, z);
    if (y === null || y > 50) continue;
    if (!Number.isFinite(y))
      throw new RangeError("Expected a finite ground height.");
    const height = 5 * draw(random) + 0.5,
      angle = 2 * Math.PI * draw(random),
      shade = 0.1 * draw(random);
    const red = srgbToLinear(0.2 + shade),
      green = srgbToLinear(0.4 + shade);
    for (let plane = 0; plane < 2; plane++) {
      const a = angle + (plane * Math.PI) / 2;
      positions.push(
        x + Math.sin(a),
        y,
        z + Math.cos(a),
        x,
        y + height,
        z,
        x + Math.sin(a + Math.PI),
        y,
        z + Math.cos(a + Math.PI),
      );
      for (let j = 0; j < 3; j++) colors.push(red, green, 0, 1);
    }
  }
  return new BufferGeometry({
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
  });
}

/** Builds ground supports from arc-length samples and unit tangents. Low track
 * uses a banked attachment; elevated track uses two columns and a crossbeam.
 */
export function rollerCoasterSupportsGeometry(
  curve: { getPointAt(t: number): Point3D; getTangentAt(t: number): Point3D },
  divisions: number,
): BufferGeometry {
  requireSegments("divisions", divisions, 1);
  // Every division has at least one beam of eighteen vertices.
  requireVertexCount(divisions * 18);
  const positions: number[] = [],
    normals: number[] = [];
  const crossbar = [
    [0, 0.05, -0.05],
    [0, 0.05, 0.05],
    [0, -0.05, 0],
  ];
  const leftColumn = [
    [-0.05, 0, 0.05],
    [-0.05, 0, -0.05],
    [0.05, 0, 0],
  ];
  const rightColumn = [
    [0.05, 0, -0.05],
    [0.05, 0, 0.05],
    [-0.05, 0, 0],
  ];
  const up = new Vector3(0, 1, 0),
    yaw = new Quaternion(),
    roll = new Quaternion();
  const normal = new Vector3();
  function beam(profile: number[][], from: Vector3, to: Vector3) {
    const ring = profile.map(([x, y, z]) =>
      new Vector3(x, y, z).applyQuaternion(yaw),
    );
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      for (const [corner, base] of [
        [a, from],
        [b, from],
        [a, to],
        [b, from],
        [b, to],
        [a, to],
      ]) {
        positions.push(base.x + corner.x, base.y + corner.y, base.z + corner.z);
        normal.copy(corner).normalize();
        normals.push(normal.x, normal.y, normal.z);
      }
    }
  }
  const position = new Vector3();
  for (let i = 1; i <= divisions; i++) {
    const t = i / divisions,
      p = curve.getPointAt(t);
    position.set(p.x, p.y, p.z);
    const tangent = curve.getTangentAt(t);
    yaw.setFromAxisAngle(up, Math.atan2(tangent.x, tangent.z));
    const anchor = (x: number, y: number) =>
      new Vector3(x, y, 0).applyQuaternion(yaw).add(position);
    if (position.y > 10) {
      beam(crossbar, anchor(-0.75, -0.35), anchor(0.75, -0.35));
      beam(leftColumn, anchor(-0.7, -0.3), anchor(-0.7, -position.y));
      beam(rightColumn, anchor(0.7, -0.3), anchor(0.7, -position.y));
    } else {
      const axis = new Vector3(tangent.x, tangent.y, tangent.z);
      roll.setFromAxisAngle(axis, coasterBank(curve, t));
      const top = new Vector3(0, -0.2, 0)
        .applyQuaternion(yaw)
        .applyQuaternion(roll)
        .add(position);
      beam(rightColumn, top, new Vector3(top.x, 0, top.z));
    }
  }
  return new BufferGeometry({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
  });
}

/** Roll derived from the wrapped change in horizontal heading around a track sample. */
function coasterBank(
  curve: { getTangentAt(t: number): Point3D },
  t: number,
): number {
  const before = curve.getTangentAt((((t - 0.01) % 1) + 1) % 1);
  const heading = Math.atan2(before.x, before.z);
  const after = curve.getTangentAt((t + 0.01) % 1);
  const delta = Math.atan2(after.x, after.z) - heading;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  return -0.5 * Math.atan(8 * turn);
}

/** Generates three banked rails with alternating double-sided ties from an arc-length curve. */
export function rollerCoasterTrackGeometry(
  curve: { getPointAt(t: number): Point3D; getTangentAt(t: number): Point3D },
  divisions: number,
): BufferGeometry {
  requireSegments("divisions", divisions, 1);
  const count = requireVertexCount(
    102 * divisions + 12 * Math.floor(divisions / 2),
  );
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    colors = new Float32Array(count * 4);
  const start = curve.getPointAt(0);
  const previous = new Vector3(start.x, start.y, start.z),
    current = new Vector3(),
    up = new Vector3(0, 1, 0),
    forward = new Vector3(),
    right = new Vector3();
  const previousRotation = new Quaternion().setFromAxisAngle(up, Math.PI / 2),
    rotation = new Quaternion(),
    roll = new Quaternion();
  function profile(sides: number, radius: number) {
    return Array.from(
      { length: sides },
      (_, i) =>
        new Vector3(
          radius * Math.sin((i * 2 * Math.PI) / sides),
          radius * Math.cos((i * 2 * Math.PI) / sides),
          0,
        ),
    );
  }
  const spine = profile(5, 0.06),
    rail = profile(6, 0.025);
  const tie = [
    [-0.225, 0],
    [0, -0.05],
    [0, -0.175],
    [0, -0.05],
    [0.225, 0],
    [0, -0.175],
  ].map(([x, y]) => new Vector3(x, y, 0));
  const point = new Vector3(),
    normal = new Vector3(),
    offset = new Vector3(),
    tieNormal = new Vector3();
  let vertex = 0;
  function write(
    local: Vector3,
    localNormal: Vector3,
    prior: boolean,
    blue: number,
  ) {
    const q = prior ? previousRotation : rotation;
    point
      .copy(local)
      .add(offset)
      .applyQuaternion(q)
      .add(prior ? previous : current)
      .toArray(positions, vertex * 3);
    normal
      .copy(localNormal)
      .applyQuaternion(q)
      .normalize()
      .toArray(normals, vertex * 3);
    colors.set([1, 1, blue, 1], 4 * vertex++);
  }
  function section(shape: Vector3[], x: number, y: number, blue: number) {
    offset.set(x, y, 0);
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i],
        b = shape[(i + 1) % shape.length];
      write(a, a, false, blue);
      write(b, b, false, blue);
      write(a, a, true, blue);
      write(b, b, false, blue);
      write(b, b, true, blue);
      write(a, a, true, blue);
    }
  }
  for (let i = 1; i <= divisions; i++) {
    const t = i / divisions,
      p = curve.getPointAt(t);
    current.set(p.x, p.y, p.z);
    forward.subVectors(current, previous).normalize();
    right.crossVectors(up.set(0, 1, 0), forward).normalize();
    up.crossVectors(forward, right);
    rotation
      .setFromAxisAngle(up, Math.atan2(forward.x, forward.z))
      .premultiply(roll.setFromAxisAngle(forward, coasterBank(curve, t)));
    if (i % 2 === 0) {
      offset.set(0, 0, 0);
      tieNormal.set(0, 0, -1);
      for (const v of tie) write(v, tieNormal, false, 0);
      tieNormal.z = 1;
      for (let j = tie.length - 1; j >= 0; j--)
        write(tie[j], tieNormal, false, 0);
    }
    section(spine, 0, -0.125, 0);
    section(rail, 0.2, 0, 1);
    section(rail, -0.2, 0, 1);
    previous.copy(current);
    previousRotation.copy(rotation);
  }
  return new BufferGeometry({ positions, normals, colors });
}
