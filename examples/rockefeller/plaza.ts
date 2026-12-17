import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import type { Group } from "fourJS/scene";
import { Model } from "../model.js";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const lit = (r: number, g: number, b: number) =>
  new LitMaterial({ color: [r, g, b, 1] });
const glow = (r: number, g: number, b: number) =>
  new UnlitMaterial({ color: [r, g, b, 1] });
const tau = 2 * Math.PI;

// Sections define the center and two radii of a bronze casting in metres.
type Section = [number, number, number, number, number?];

function addPaintedMesh(
  parent: Group,
  positions: number[],
  colors: number[],
  indices: number[],
) {
  const geometry = new BufferGeometry({
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    indices: new Uint16Array(indices),
  });
  parent.add(
    new Renderable(
      geometry,
      new UnlitMaterial({ vertexColors: true, side: "double" }),
    ),
  );
  return geometry;
}

function prometheus(parent: Group, trim: Model) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const forward = v(0, 0, 1),
    up = v(0, 1, 0);
  const key = v(-0.56, 0.51, 0.65).normalize();
  const rim = v(0.64, -0.49, 0.59).normalize();

  // Bake the reflected strips of light into one mesh. Use a separate
  // reference axis for the band that wraps around the figure.
  function cast(rows: Section[], axis = forward, sides = 16, flame = false) {
    const points = rows.map(([x, y, z]) => v(x, y, z));
    const last = points.length - 1;
    const closed = points[0].distanceToSquared(points[last]) < 1e-12;
    rows.forEach((row, i) => {
      const before = i === 0 ? (closed ? last - 1 : 0) : i - 1;
      const after = i === last ? (closed ? 1 : last) : i + 1;
      const tangent = points[after].clone().sub(points[before]);
      const slope = (rows[before][3] - rows[after][3]) / tangent.length();
      tangent.normalize();
      const across = axis.clone().cross(tangent).normalize(),
        depth = tangent.clone().cross(across);
      const radius = row[3],
        thickness = row[4] ?? radius;
      const offset = positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const angle = (tau * j) / sides,
          x = Math.cos(angle),
          z = Math.sin(angle);
        const p = points[i]
          .clone()
          .addScaled(across, x * radius)
          .addScaled(depth, z * thickness);
        positions.push(p.x, p.y, p.z);
        const n = across
          .clone()
          .scale(x)
          .addScaled(depth, (z * radius) / thickness)
          .addScaled(tangent, slope)
          .normalize();
        const light = Math.max(0, n.dot(key));
        const glint = 0.77 * light ** 32 + 0.51 * Math.max(0, n.dot(rim)) ** 25;
        const band = 0.32 * Math.exp(-140 * (n.y - 0.29) ** 2);
        const contact = Math.min(1, 0.36 + Math.max(0, p.y - 0.7) * 1.84);
        const k =
          contact *
          (0.16 + 0.52 * light + 0.23 * Math.abs(n.y) + 0.09 * n.z + band);
        if (flame) colors.push(1, 0.78 - i * 0.17, 0.18 - i * 0.065, 1);
        else
          colors.push(
            Math.min(1, k * 1.11 + glint),
            Math.min(1, 0.635 * k + glint * 0.94),
            Math.min(1, 0.175 * k * k + glint * 0.51),
            1,
          );
        if (i) {
          const left = offset + j,
            right = offset + ((j + 1) % sides);
          indices.push(
            left - sides,
            right - sides,
            left,
            left,
            right - sides,
            right,
          );
        }
      }
    });
  }

  // The raised arm carries fire. The other arm leads the flight.
  cast([
    [-0.43, 2.42, 7.23, 0.05],
    [-0.35, 2.57, 7.23, 0.37, 0.31],
    [-0.05, 2.78, 7.25, 0.28],
    [0.19, 2.99, 7.22, 0.35, 0.32],
    [0.42, 3.18, 7.19, 0.48, 0.33],
    [0.55, 3.33, 7.19, 0.35, 0.29],
    [0.64, 3.44, 7.21, 0.18],
    [0.84, 3.54, 7.28, 0.14],
  ]);
  cast([
    [0.19, 3.43, 7.23, 0.06],
    [0.11, 3.45, 7.22, 0.22],
    [-0.14, 3.51, 7.14, 0.19],
    [-0.55, 3.51, 7.2, 0.11],
    [-0.54, 3.63, 7.21, 0.15],
    [-0.24, 3.99, 7.25, 0.08],
    [-0.12, 4.16, 7.28, 0.11],
    [-0.02, 4.29, 7.31, 0.02],
  ]);
  cast([
    [0.62, 3, 7.21, 0.06],
    [0.81, 3.01, 7.19, 0.22],
    [1.11, 2.97, 7.24, 0.18],
    [1.42, 2.84, 7.29, 0.12],
    [1.61, 2.88, 7.28, 0.15],
    [2.03, 3.06, 7.33, 0.08],
    [2.15, 3.14, 7.35, 0.105],
    [2.32, 3.18, 7.37, 0.015],
  ]);

  // A tilted mask with a raised nose and swept curls.
  cast([
    [1.01, 3.29, 7.48, 0.04],
    [1.01, 3.37, 7.48, 0.15, 0.17],
    [0.99, 3.56, 7.42, 0.21, 0.23],
    [0.91, 3.75, 7.37, 0.24],
    [0.87, 3.84, 7.34, 0.17],
    [0.84, 3.88, 7.34, 0.01],
  ]);
  cast([
    [1.07, 3.47, 7.61, 0.05],
    [1.055, 3.5, 7.71, 0.047],
    [1.01, 3.61, 7.6, 0.01],
  ]);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.35 - 1.4;
    const x = 0.9 + 0.22 * Math.sin(a),
      y = 3.67 + 0.12 * Math.cos(a);
    cast(
      [
        [x + 0.06, y - 0.06, 7.56, 0.012],
        [x, y, 7.51, 0.07],
        [x - 0.07, y + 0.075, 7.32, 0.084],
        [x - 0.19, y, 7.13, 0.016],
      ],
      forward,
      8,
    );
  }

  // The near leg bends beneath the pleated tunic.
  cast([
    [-0.38, 2.64, 7.23, 0.18],
    [-0.73, 2.69, 7.28, 0.235],
    [-1.27, 2.72, 7.23, 0.135],
    [-1.6, 2.77, 7.25, 0.16],
    [-2.14, 2.84, 7.3, 0.082],
    [-2.24, 2.92, 7.31, 0.113],
    [-2.3, 3.13, 7.3, 0.02],
  ]);
  cast([
    [-0.32, 2.53, 7.34, 0.25],
    [-0.25, 2.31, 7.5, 0.22],
    [-0.18, 2.04, 7.72, 0.166],
    [-0.36, 1.99, 7.74, 0.135],
    [-0.67, 2.02, 7.65, 0.155],
    [-1.08, 2.05, 7.59, 0.08],
    [-1.16, 1.98, 7.61, 0.099],
    [-1.23, 1.74, 7.66, 0.026],
  ]);
  for (let i = 0; i < 6; i++) {
    const h = i * 0.085;
    cast(
      [
        [-2.34 + h * 0.6, 2.51 - h, 7.29, 0.014],
        [-1.74, 2.34 - h * 0.5, 7.47, 0.098],
        [-0.59, 2.56 - h * 0.7, 7.7, 0.084],
        [-0.21, 2.7 - h * 0.76, 7.74, 0.095],
        [0.11, 2.84 - h, 7.54, 0.074],
        [0.24, 3.07 - h * 0.3, 7.49, 0.064],
        [0.13, 3.43, 7.3, 0.046],
        [0, 3.42, 7.15, 0.01],
      ],
      forward,
      10,
    );
  }

  // The zodiac is a continuous ribbon tipped towards the rink.
  const gold = glow(0.91, 0.57, 0.2);
  const band: Section[] = [];
  for (let j = 0; j <= 120; j++) {
    const a = (tau * j) / 120;
    const x = 2.13 * Math.cos(a),
      z = 1.03 * Math.sin(a),
      y = 2.06 - 0.63 * z - 0.085 * x;
    band.push([x, y, 7.47 + z, 0.085, 0.19]);
    if (j < 120)
      trim.ball(
        gold,
        v(x * 1.047, y, 7.47 + 1.08 * z),
        j % 10 === 0 ? 0.115 : 0.027,
      );
  }
  cast(band, up);
  cast(
    [
      [0, 0.61, 7.16, 1.49, 0.94],
      [0, 0.72, 7.16, 1.4, 0.9],
      [0, 0.96, 7.14, 1.02, 0.78],
      [0, 1.55, 7.09, 0.62, 0.58],
      [0.13, 1.88, 7, 0.43, 0.38],
      [-0.37, 2.68, 6.94, 0.1],
    ],
    forward,
    48,
  );
  const fire = glow(1, 0.79, 0.42);
  trim.beam(gold, v(1.003, 3.385, 7.645), v(1.116, 3.407, 7.642), 0.017);
  const patina = glow(0.35, 0.14, 0.04);
  for (const i of [-1, 1])
    trim.beam(
      patina,
      v(1.015 + i * 0.038, 3.57 + i * 0.019, 7.65),
      v(1.015 + i * 0.12, 3.596 + i * 0.035, 7.63),
      0.016,
    );
  for (let i = -2; i <= 2; i++) {
    const p = v(-0.12, 4.16, 7.26);
    const m = v(-0.14 + i * 0.087, 4.4, 7.25);
    trim.beam(gold, p, m, 0.065);
    const tip = v(-0.15 + 0.05 * i, 4.82 - 0.12 * Math.abs(i), 7.25);
    trim.ball(fire, m, 0.054);
    cast(
      [
        [m.x, m.y, 7.25, 0.071],
        [m.x + 0.013, m.y + 0.095, 7.25, 0.056],
        [tip.x, tip.y, tip.z, 0.002],
      ],
      forward,
      9,
      true,
    );
  }

  addPaintedMesh(parent, positions, colors, indices);
}

// The lit stream narrows at the lip and spreads where it hits the lower pool.
function fountain(parent: Group, model: Model, random: SeededRandom) {
  const basalt = lit(0.14, 0.13, 0.17),
    bronze = lit(0.48, 0.32, 0.18);
  const blue = glow(0.28, 0.79, 1),
    white = glow(0.95, 0.94, 0.82);
  model.box(basalt, v(0, 1.97, 5.61), 11, 3.95, 0.24);
  model.box(bronze, v(0, 3.75, 5.84), 10.4, 0.08, 0.44);
  model.box(basalt, v(0, 0.32, 7.12), 13.7, 0.71, 3.48);
  model.box(glow(0.018, 0.12, 0.29), v(0, 0.68, 7.2), 13.44, 0.025, 3.06);

  model.box(blue, v(0, 0.66, 8.85), 13.74, 0.055, 0.09);
  model.box(bronze, v(0, 0.17, 8.85), 13.9, 0.23, 0.22);
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  // The base casts a soft elliptical shadow across the pool.
  for (let i = 0; i <= 64; i++) {
    const a = (tau * i) / 64;
    for (const r of [0.47, 1]) {
      positions.push(
        2.08 * r * Math.cos(a),
        0.695,
        7.15 + 1.41 * r * Math.sin(a),
      );
      if (r === 1) colors.push(0.018, 0.12, 0.29, 1);
      else colors.push(0.009, 0.024, 0.072, 1);
    }
    const k = 2 * i;
    if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  const firstDrop = colors.length;
  for (let i = 0; i < 260; i++) {
    const x = (i / 259 - 0.5) * 10.24;
    const radius = random.nextRange(0.004, 0.034);
    const alpha = random.nextRange(0.24, 1);
    const offset = positions.length / 3;
    for (let j = 0; j <= 7; j++) {
      const t = j / 7;
      const shadow =
        1 - 0.82 * Math.exp(-0.31 * x * x - 0.12 * (3.09 * t * t - 1.4) ** 2);
      const f =
        shadow *
        alpha *
        (0.36 + 0.79 * t * t + 0.42 * (1 - t) ** 9) *
        random.nextRange(0.53, 1.08);
      for (const side of [-1, 1]) {
        positions.push(
          x + side * radius * (1 + t * 0.4),
          3.77 - 3.09 * t * t,
          6.03 + t * 0.62 + random.nextRange(0, 0.04),
        );
        colors.push(f * 0.59, f * 0.96, f * 1.5, 1);
      }
      const k = offset + 2 * j;
      if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    if (i % 9 === 0)
      model.ball(i % 18 ? white : blue, v(x, 0.714, 6.73), 0.066);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 20; i++) {
      const a = side * (1.91 + i * 0.24);
      model.ball(i % 2 ? white : blue, v(a, 0.703, 8.54), 0.045);
      model.box(blue, v(a, 0.438, 8.871), 0.095, 0.27, 0.036);
    }
  }
  const water = addPaintedMesh(parent, positions, colors, indices);
  const stream = water.colors!;
  return (time: number) => {
    // Rows use t squared for distance so highlights accelerate as the water falls.
    for (let i = firstDrop; i < stream.length; i += 8) {
      const row = (i - firstDrop) / 8;
      const brightness =
        0.9 +
        0.32 *
          Math.sin((row % 8) * 1.28 + Math.floor(row / 8) * 8.1 - time * 10);
      for (let c = 0; c < 3; c++)
        stream[i + c] = stream[i + 4 + c] = colors[i + c] * brightness;
    }
    water.markDirty();
  };
}

/** Surround the ice at y=0 with shopfronts and a raised pedestrian terrace. */
export function buildPlaza(parent: Group) {
  const model = new Model(),
    rng = new SeededRandom(136);
  const stone = lit(0.39, 0.39, 0.44),
    coping = lit(0.69, 0.67, 0.64),
    tile = lit(0.32, 0.34, 0.43);
  const bronze = lit(0.58, 0.39, 0.19),
    iron = lit(0.081, 0.106, 0.157);
  const warm = glow(1, 0.82, 0.5),
    frost = glow(0.65, 0.79, 0.92);
  const panes = [
    glow(0.79, 0.51, 0.29),
    glow(0.55, 0.34, 0.25),
    glow(0.31, 0.29, 0.29),
    glow(0.24, 0.31, 0.44),
  ];

  // Both levels leave an opening for the mirrored camera below the ice.
  model.box(tile, v(0, -0.085, 7.25), 43, 0.17, 3.5);
  model.box(tile, v(0, -0.085, 28.5), 43, 0.17, 3);
  model.box(stone, v(0, 2.45, -9.25), 90, 5.1, 29.5);
  model.box(stone, v(0, 2.45, 42.5), 90, 5.1, 25);
  for (const sign of [-1, 1]) {
    model.box(stone, v(33.25 * sign, 2.45, 17.75), 23.5, 5.1, 24.5);
    model.box(tile, v(20 * sign, -0.085, 18), 3, 0.17, 18);
  }
  for (let i = -16; i <= 16; i++) {
    if (Math.abs(i) > 10)
      model.box(tile, v(i * 2, 5, 17.75), 0.025, 0.006, 24.5);
  }
  for (let z = 5.5; z <= 30; z += 1.5) {
    for (const x of [-27.25, 27.25])
      model.box(tile, v(x, 5, z), 11.5, 0.006, 0.02);
  }
  model.cylinder(iron, v(0, 5.14, 0), 4.8, 4.88, 0.28, 48);
  model.cylinder(bronze, v(0, 5.32, 0), 4.53, 4.76, 0.11, 48);
  model.cylinder(warm, v(0, 5.39, 0), 4.5, 4.5, 0.043, 48);
  model.cylinder(iron, v(0, 5.42, 0), 4.51, 4.52, 0.04, 48);
  // Black metal spindles and brass caps on the upper and lower railings.
  function rail(a: Vector3, b: Vector3, upper: boolean) {
    const length = b.clone().sub(a).length();
    const height = upper ? 1.06 : 0.91;
    const top = v(0, height, 0),
      foot = v(0, 0.08, 0);
    model.beam(
      upper ? bronze : iron,
      a.clone().add(top),
      b.clone().add(top),
      0.041,
    );
    model.beam(
      upper ? iron : coping,
      a.clone().add(foot),
      b.clone().add(foot),
      0.067,
    );
    const steps = Math.ceil(length / (upper ? 0.19 : 0.82));
    for (let i = 0; i <= steps; i++) {
      const p = a.clone().lerp(b, i / steps);
      const wide = i % 7 === 0;
      model.beam(
        iron,
        p,
        p.clone().add(top),
        upper && !wide ? 0.016 : 0.035,
        4,
      );
    }
  }

  // The inward axis keeps the pilasters, transoms and glass on the same side
  // of each wall, including the two returns beside the rink.
  function concourse(a: Vector3, b: Vector3, bays: number, short = false) {
    const along = b.clone().sub(a);
    const step = along.length() / bays;
    along.normalize();
    const normal = v(-along.z, 0, along.x);
    const h = short ? 2.32 : 3.62;
    const place = (x: number, y: number, depth: number) =>
      a
        .clone()
        .addScaled(along, x)
        .addScaled(normal, depth)
        .add(v(0, y, 0));
    const panel = (
      material: LitMaterial | UnlitMaterial,
      x: number,
      y: number,
      d: number,
      w: number,
      height: number,
      depth: number,
    ) =>
      model.box(
        material,
        place(x, y, d),
        along.x === 0 ? depth : w,
        height,
        along.x === 0 ? w : depth,
      );
    panel(iron, 0.5 * step * bays, h * 0.5, 0.04, step * bays, h, 0.14);
    panel(
      coping,
      0.5 * step * bays,
      h + 0.04,
      0.13,
      step * bays + 0.16,
      0.12,
      0.39,
    );
    panel(warm, 0.5 * step * bays, h - 0.1, 0.18, step * bays, 0.042, 0.12);
    for (let i = 0; i < bays; i++) {
      const x = i * step;
      for (let j = 0; j < 3; j++) {
        const mid = x + 0.14 + ((j + 0.5) * (step - 0.28)) / 3;
        const glass = panes[Math.floor(rng.nextRange(0, panes.length))];
        panel(
          glass,
          mid,
          h * 0.48,
          0.11,
          (step - 0.28) / 3 - 0.05,
          h - 0.36,
          0.055,
        );
        panel(bronze, mid, 0.74, 0.15, (step - 0.28) / 3, 0.065, 0.07);
        panel(warm, mid, h * 0.81, 0.14, (step - 0.28) / 3 - 0.18, 0.12, 0.06);
        panel(iron, mid, h * 0.72, 0.15, (step - 0.28) / 3, 0.068, 0.058);
        for (let k = 0; k < 4; k++) {
          const shadow = rng.nextRange(0.19, 0.64);
          panel(
            k === 0 ? bronze : tile,
            mid + ((step - 0.28) * (k - 1.5)) / 13,
            shadow * 0.5,
            0.145,
            (step - 0.28) / 13.5,
            shadow,
            0.035,
          );
        }
      }
      panel(stone, x, 0.5 * h, 0.13, 0.28, h, 0.39);
      panel(bronze, x, 0.5 * h, 0.34, 0.063, h, 0.026);
      panel(frost, x, h - 0.36, 0.367, 0.095, 0.31, 0.08);
    }
    panel(stone, step * bays, 0.5 * h, 0.13, 0.28, h, 0.39);
  }
  for (const sign of [-1, 1]) {
    const x = 21.5 * sign;
    rail(v(x, 5, 5.5), v(x, 5, 30), true);
    rail(v(x, 5, 30), v(5 * sign, 5, 30), true);
    rail(v(x, 5, 5.5), v(5.6 * sign, 5, 5.5), true);
    rail(v(18.58 * sign, 0, 9), v(18.58 * sign, 0, 27), false);
    rail(v(18.58 * sign, 0, 8.94), v(6.92 * sign, 0, 8.94), false);
    const z = 17.75;
    concourse(v(x, 0, z - sign * 12.25), v(x, 0, z + sign * 12.25), 7);
    concourse(
      v(sign * 14.39 - 4.45, 0, 5.5),
      v(sign * 14.39 + 4.45, 0, 5.5),
      3,
      true,
    );

    // Vertical expansion joints keep the limestone blocks in scale.
    for (let i = 0; i <= 5; i++)
      model.box(
        tile,
        v(sign * (9.67 + 2.22 * i), 3.71, 5.506),
        0.016,
        2.43,
        0.026,
      );
    for (let i = 0; i < 3; i++)
      model.box(
        tile,
        v(sign * 15.37, 2.73 + i * 0.84, 5.504),
        12.07,
        0.017,
        0.026,
      );
    // Recessed borders and graduated ribs flank the gilded centerpiece.
    model.box(tile, v(sign * 7.35, 3.02, 5.6), 3.62, 3.83, 0.24);
    model.box(bronze, v(sign * 7.35, 1.08, 5.85), 3.76, 0.22, 0.6);
    for (let i = 0; i < 15; i++) {
      const h = 2.24 + 1.07 * (1 - Math.abs(i - 7) / 7);
      model.box(
        i % 2 ? bronze : iron,
        v(sign * (5.81 + 0.22 * i), 1.2 + h * 0.5, 5.8),
        0.15,
        h,
        0.27,
      );
      model.box(
        warm,
        v(sign * (5.81 + 0.22 * i), 1.2 + h * 0.5, 5.95),
        0.025,
        h,
        0.023,
      );
    }
  }
  rail(v(-18.58, 0, 27.08), v(18.58, 0, 27.08), false);
  concourse(v(21.5, 0, 30), v(-21.5, 0, 30), 12);
  model.box(coping, v(0, 4.93, 5.54), 43, 0.14, 0.23);
  model.box(coping, v(0, 4.93, 29.96), 43, 0.14, 0.23);
  model.box(iron, v(0, 4.5, 5.58), 11, 1.02, 0.23);
  for (const h of [4.03, 4.97])
    model.box(bronze, v(0, h, 5.71), 11, 0.075, 0.04);
  // Build the capitals on a three-by-three grid for the low brass frieze.
  const glyphs: Record<string, string[]> = {
    R: ["60253", "48"],
    O: ["02860"],
    C: ["2068"],
    K: ["06", "23", "38"],
    E: ["2068", "35"],
    F: ["206", "34"],
    L: ["068"],
    N: ["6082"],
    T: ["02", "17"],
  };
  function engrave(word: string, left: number, step: number) {
    for (let i = 0; i < word.length; i++) {
      const point = (c: string) =>
        v(
          left + i * step + ((Number(c) % 3) - 1) * 0.144,
          4.67 - Math.floor(Number(c) / 3) * 0.184,
          5.72,
        );
      for (const line of glyphs[word.charAt(i)]) {
        for (let k = 1; k < line.length; k++) {
          model.beam(warm, point(line[k - 1]), point(line[k]), 0.018, 5);
        }
      }
    }
  }
  engrave("ROCKEFELLER", -5.04, 0.435);
  engrave("CENTER", 0.74, 0.78);
  const flow = fountain(parent, model, rng);
  prometheus(parent, model);
  model.finish(parent);
  return flow;
}
