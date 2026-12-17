import { LitMaterial, UnlitMaterial, type Material } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Group, type Scene } from "fourJS/scene";
import { Model } from "../model.js";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const X = v(1, 0, 0),
  Y = v(0, 1, 0),
  Z = v(0, 0, 1);
const turn = 2 * Math.PI;
const rot = (axis: Vector3, a: number) =>
  new Quaternion().setFromAxisAngle(axis, a);
const front = rot(X, Math.PI / 2);
const paint = (r: number, g: number, b: number) =>
  new LitMaterial({ color: [r, g, b, 1] });
const glow = (r: number, g: number, b: number) =>
  new UnlitMaterial({ color: [r, g, b, 1] });
const cream = paint(1, 0.83, 0.54),
  gold = paint(0.98, 0.49, 0.075),
  blue = paint(0.018, 0.12, 0.21);
const red = paint(0.91, 0.045, 0.072),
  jade = paint(0.018, 0.58, 0.56);
const candle = glow(1, 0.85, 0.39),
  ice = glow(0.21, 0.96, 1),
  rose = glow(1, 0.105, 0.25);
const palette = [
  red,
  jade,
  gold,
  paint(0.48, 0.115, 0.69),
  paint(0.085, 0.35, 0.88),
];
const radius = 12.4,
  carCount = 20,
  duration = 54;
const rim = (a: number, r: number, z: number) =>
  v(Math.cos(a) * r, Math.sin(a) * r, z);
const polar = (a: number, r: number, y: number) =>
  v(Math.cos(a) * r, y, Math.sin(a) * r);

function foundations(base: Group) {
  const m = new Model();
  for (const s of [-1, 1]) {
    for (const x of [-6, 6]) {
      const foot = v(x, -13.42, s * 4.6);
      m.box(blue, foot, 1.95, 0.76, 1.8);
      m.box(gold, v(x, -13, s * 4.6), 1.66, 0.14, 1.56);
      const top = v(0, 0, s * 2.18);
      m.beam(cream, foot, top, 0.31, 10);
      m.beam(blue, v(x + 0.67, -13.42, s * 4.6), top, 0.13);
      for (let j = 1; j < 22; j++) {
        const p = foot.clone().lerp(top, j / 22);
        p.z += s * 0.31;
        m.ball(j % 3 ? candle : rose, p, 0.085);
      }
    }
    m.beam(blue, v(-4.4, -9.85, 3.96 * s), v(4.4, -9.85, 3.96 * s), 0.16);
    m.cylinder(blue, v(0, 0, 2.21 * s), 1.48, 1.48, 0.38, 32, front);
    m.cylinder(gold, v(0, 0, 2.43 * s), 1.28, 1.28, 0.12, 32, front);
    m.cylinder(red, v(0, 0, 2.52 * s), 1.15, 1.15, 0.12, 32, front);
    for (let j = 0; j < 24; j++)
      m.ball(candle, rim((j * turn) / 24, 1.28, 2.53 * s), 0.083);
    for (let j = 0; j < 10; j++) {
      const a = (j * turn) / 10 + Math.PI / 2;
      m.beam(
        candle,
        rim(a, j % 2 ? 0.41 : 1, 2.62 * s),
        rim(a + turn / 10, j % 2 ? 1 : 0.41, 2.62 * s),
        0.074,
      );
    }
    m.ball(candle, v(0, 0, 2.58 * s), 0.26);
  }
  m.beam(gold, v(0, 0, -2.2), v(0, 0, 2.2), 0.52);
  m.box(blue, v(0, -13.6, 1.65), 8.4, 0.4, 5.45);
  for (let i = -13; i <= 13; i++)
    m.box(cream, v(i * 0.31, -13.385, 1.65), 0.295, 0.06, 5.42);
  for (let i = 0; i < 3; i++)
    m.box(gold, v(0, -13.74 + i * 0.125, 5.12 - i * 0.3), 3.8, 0.125, 0.32);
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 6; i++)
      m.beam(
        gold,
        v(4 * s, -13.35, 1.25 + 0.5 * i),
        v(4 * s, -12.37, 1.25 + 0.5 * i),
        0.045,
      );
    m.beam(blue, v(4 * s, -12.37, 1.25), v(4 * s, -12.37, 4.25), 0.07);
    m.beam(blue, v(4 * s, -12.37, 4.25), v(2 * s, -12.37, 4.25), 0.07);
    m.beam(gold, v(2 * s, -13.35, 4.25), v(2 * s, -12.37, 4.25), 0.055);
    m.ball(candle, v(2 * s, -12.28, 4.25), 0.15);
  }
  m.finish(base);
}

function lattice(base: Group) {
  const wheel = new Group();
  base.add(wheel);
  const m = new Model();
  for (let i = 0; i < carCount; i++) {
    const a = (i * turn) / carCount,
      b = ((i + 1) * turn) / carCount;
    m.beam(gold, rim(a, radius, -1.25), rim(a, radius, 1.25), 0.09);
    for (const z of [-1.16, 1.16]) {
      m.beam(cream, rim(a, 0.65, z), rim(a, radius, z), 0.074);
      m.beam(ice, rim(a, 1.5, z), rim((a + b) / 2, 10.95, z), 0.032);
      m.beam(cream, rim(b, 1.5, z), rim((a + b) / 2, 10.95, z), 0.037);
      m.beam(gold, rim(a, 5, z), rim((a + b) / 2, 7.8, z), 0.055);
      m.beam(gold, rim(b, 5, z), rim((a + b) / 2, 7.8, z), 0.055);
      m.ball(candle, rim((a + b) / 2, 7.8, z), 0.125);
      for (let j = 0; j < 4; j++) {
        const u = a + ((b - a) * j) / 4,
          w = u + (b - a) / 4;
        for (const r of [10.95, 12.4])
          m.beam(cream, rim(u, r, z), rim(w, r, z), 0.095);
        m.beam(
          j % 2 ? jade : red,
          rim(u, j % 2 ? 10.95 : 12.4, z),
          rim(w, j % 2 ? 12.4 : 10.95, z),
          0.075,
        );
        for (const t of [u, (u + w) / 2]) {
          m.ball(i % 2 ? rose : ice, rim(t, 12.54, z), 0.118);
          m.ball(candle, rim(t, 10.82, z), 0.093);
        }
      }
    }
  }
  m.finish(wheel);
  return wheel;
}

function cabin(parent: Group, color: Material) {
  const car = new Group();
  parent.add(car);
  const m = new Model();
  m.box(color, v(0, -0.62, 0), 1.82, 0.48, 1.49);
  m.box(cream, v(0, -0.87, 0), 1.56, 0.085, 1.4);
  m.box(candle, v(0, -0.37, 0), 1.87, 0.065, 1.54);
  m.box(color, v(0, 0.67, 0), 1.95, 0.13, 1.68);
  m.box(cream, v(0, 0.76, 0), 1.65, 0.08, 1.4);
  for (const x of [-0.84, 0.84]) {
    for (const z of [-0.69, 0.69])
      m.beam(cream, v(x, -0.39, z), v(x, 0.66, z), 0.048);
    m.box(color, v(x, -0.26, 0), 0.12, 0.23, 1.34);
  }
  for (const z of [-0.84, 0.84]) {
    m.box(candle, v(0, 0.61, z), 1.98, 0.052, 0.045);
    m.beam(cream, v(0, 0.68, z), v(0, 0, z * 1.33), 0.06);
  }
  m.finish(car);
  return car;
}

function pavilion(parent: Group) {
  const m = new Model();
  m.cylinder(blue, v(0, 0.2, 0), 4.56, 4.75, 0.4, 64);
  m.cylinder(gold, v(0, 0.45, 0), 4.55, 4.59, 0.1, 64);
  m.cylinder(cream, v(0, 0.52, 0), 4.52, 4.52, 0.06, 64);
  m.cylinder(red, v(0, 2.45, 0), 1.27, 1.27, 3.8, 16);
  for (const y of [0.74, 3.98, 4.32])
    m.cylinder(gold, v(0, y, 0), 1.48, 1.48, 0.22, 32);
  for (let j = 0; j < 16; j++) {
    const a = (j * turn) / 16;
    m.beam(gold, polar(a, 1.28, 0.7), polar(a, 1.28, 4.1), 0.075);
    m.box(
      j % 2 ? blue : jade,
      polar(a + turn / 32, 1.25, 2.36),
      0.1,
      2.66,
      0.39,
      rot(Y, -a - turn / 32),
    );
  }
  m.cylinder(red, v(0, 4.48, 0), 4.64, 4.49, 0.52, 64);
  for (const y of [4.22, 4.74])
    m.cylinder(gold, v(0, y, 0), 4.72, 4.72, 0.09, 64);
  // Taper each stripe toward the crown in overlapping courses.
  const pitch = Math.atan2(2.3, 4.7);
  m.cylinder(red, v(0, 5.93, 0), 0, 4.7, 2.3, 64);
  for (let i = 0; i < 48; i++) {
    const a = (turn * i) / 48;
    const q = rot(Y, -a).multiply(rot(Z, -pitch));
    if (i % 4 < 2) {
      for (let j = 0; j < 8; j++) {
        const t = (j + 0.5) / 8;
        m.box(
          cream,
          polar(a, 4.7 * t, 7.12 - 2.3 * t),
          0.68,
          0.078,
          (4.7 * (t + 0.064) * turn) / 48,
          q,
        );
      }
    }
    if (i % 2 === 0) {
      m.beam(
        gold,
        polar(a - turn / 96, 0.25, 7.09),
        polar(a - turn / 96, 4.72, 4.88),
        0.046,
      );
      m.ball(candle, polar(a - turn / 96, 4.75, 4.81), 0.094);
    }
    m.box(
      i % 2 ? jade : blue,
      polar(a, 4.61, 4.49),
      0.15,
      0.35,
      0.54,
      rot(Y, -a),
    );
    m.ball(i % 2 ? candle : rose, polar(a, 4.72, 4.49), 0.109);
    for (let j = 0; j < 2; j++) {
      const b = a + (j * turn) / 96;
      m.ball(candle, polar(b, 4.57, 0.26), 0.057);
      m.ball(candle, polar(b, 4.63, 4.16 - 0.11 * Math.cos(24 * b)), 0.073);
    }
  }
  m.cylinder(gold, v(0, 7.02, 0), 0.24, 0.65, 0.48, 24);
  m.beam(gold, v(0, 7.1, 0), v(0, 8.12, 0), 0.06);
  m.ball(candle, v(0, 8.17, 0), 0.135);
  for (let j = 0; j < 6; j++)
    m.box(
      red,
      v(0.11 + j * 0.19, 7.79 + 0.065 * Math.sin(j), 0),
      0.2,
      0.43 - 0.057 * j,
      0.052,
    );
  m.finish(parent);
}

function carousel(scene: Scene) {
  const base = new Group();
  base.position.set(-0.7, 0, 0);
  scene.add(base);
  pavilion(base);
  const deck = new Group();
  base.add(deck);
  const poles = new Model();
  // Three moving groups share a bobbing phase across alternating mounts.
  const rows = Array.from({ length: 3 }, (_, i) => {
    const row = new Group();
    deck.add(row);
    const m = new Model();
    for (let j = 0; j < 4; j++) {
      const a = ((3 * j + i) * turn) / 12;
      const r = j % 2 === 0 ? 3.62 : 2.75;
      const center = polar(a, r, 0);
      const at = (x: number, y: number, z: number) =>
        v(
          center.x + x * Math.sin(a) + z * Math.cos(a),
          y,
          center.z - x * Math.cos(a) + z * Math.sin(a),
        );
      poles.beam(gold, at(0, 0.54, 0), at(0, 4.26, 0), 0.052);
      for (const h of [0.67, 4.07]) poles.ball(candle, at(0, h, 0), 0.112);
      const coat = j % 2 === 0 ? cream : gold;
      const saddle = i === 0 ? jade : i === 1 ? red : blue;
      m.beam(coat, at(-0.41, 1.96, 0), at(0.39, 1.99, 0), 0.225, 10);
      m.beam(coat, at(0.3, 1.98, 0), at(0.48, 2.43, 0), 0.151);
      m.beam(coat, at(0.48, 2.43, 0), at(0.8, 2.29, 0), 0.128);
      m.beam(blue, at(0.21, 2.12, 0), at(0.4, 2.53, 0), 0.086);
      m.beam(blue, at(-0.43, 2.03, 0), at(-0.83, 1.68, 0), 0.088);
      m.beam(blue, at(-0.83, 1.68, 0), at(-0.91, 1.41, 0), 0.062);
      m.box(
        saddle,
        at(-0.04, 2.05, 0),
        0.46,
        0.32,
        0.49,
        rot(Y, Math.PI / 2 - a),
      );
      for (const side of [-1, 1]) {
        m.ball(blue, at(0.55, 2.45, 0.12 * side), 0.032);
        m.beam(
          coat,
          at(0.45, 2.49, 0.07 * side),
          at(0.42, 2.68, 0.1 * side),
          0.047,
        );
        m.ball(candle, at(-0.04, 2.03, 0.25 * side), 0.063);
        for (const end of [-1, 1]) {
          const knee = at(end * 0.55, 1.54 + side * 0.104 * end, 0.13 * side);
          const hoof = at(
            end * 0.54 - 0.21,
            1.23 + 0.13 * side * end,
            0.13 * side,
          );
          m.beam(coat, at(end * 0.31, 1.89, 0.115 * side), knee, 0.073);
          m.beam(coat, knee, hoof, 0.061);
          m.ball(blue, hoof, 0.083);
        }
      }
    }
    m.finish(row);
    return row;
  });
  poles.finish(deck);
  return (seconds: number) => {
    deck.rotation.setFromAxisAngle(Y, (turn * seconds) / 22);
    rows.forEach((row, i) => {
      row.position.y = 0.3 * Math.sin(turn * (seconds / 3.6 + i / 3));
    });
  };
}

const phase = (seconds: number) => (turn * seconds) / duration + Math.PI / 2;
const sway = (a: number) => 0.037 * Math.sin(9 * a) + 0.016 * Math.cos(14 * a);
const center = v(17, 13.8, -6);

/** A single clock drives the ride camera, wheel, cars and carousel. */
export function buildMidway(scene: Scene) {
  const base = new Group();
  base.position.copy(center);
  scene.add(base);
  foundations(base);
  const wheel = lattice(base);
  const cars = Array.from({ length: carCount }, (_, i) =>
    cabin(base, palette[i % palette.length]),
  );
  const spin = carousel(scene);
  function update(seconds: number) {
    const angle = phase(seconds);
    wheel.rotation.setFromAxisAngle(Z, angle);
    cars.forEach((car, i) => {
      const a = angle + (i * turn) / carCount;
      car.position.set(radius * Math.cos(a), radius * Math.sin(a), 0);
      car.rotation.setFromAxisAngle(Z, sway(a));
    });
    spin(seconds);
  }
  function ride(seconds: number, eye: Vector3, look: Vector3, up: Vector3) {
    const a = phase(seconds);
    const c = Math.cos(sway(a)),
      s = Math.sin(sway(a));
    // Mount the lens on the front bracket, ahead of the illuminated rim.
    eye.set(
      center.x + radius * Math.cos(a) - 0.34 * c - 0.13 * s,
      center.y + radius * Math.sin(a) - 0.34 * s + 0.13 * c,
      center.z + 1.48,
    );
    // Look out over the midway as the gondola clears the loading platform.
    look.set(-8, 6 + 0.15 * eye.y, 19);
    up.set(-s, c, 0);
  }
  update(0);
  return { update, ride, duration };
}
