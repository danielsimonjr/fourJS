import { LitMaterial, UnlitMaterial, type Material } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Group } from "fourJS/scene";
import { Model } from "../model.js";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const turn = Math.PI * 2;
const up = v(0, 1, 0);
const paint = (r: number, g: number, b: number) =>
  new LitMaterial({ color: [r, g, b, 1] });
const glow = (r: number, g: number, b: number) =>
  new UnlitMaterial({ color: [r, g, b, 1] });

/** Build shell terraces and return an absolute-time controller for the observatory. */
export function buildCitadel(parent: Group) {
  const ivory = paint(1, 0.88, 0.69);
  const bronze = paint(0.91, 0.44, 0.09);
  const glass = paint(0.015, 0.13, 0.21);
  const jade = paint(0.04, 0.62, 0.56);
  const rose = paint(1, 0.19, 0.38);
  const petals = glow(1, 0.52, 0.62);
  const amber = glow(1, 0.74, 0.28);
  const spark = glow(0.14, 0.95, 0.91);
  const city = new Model();

  // Each platform has its own skirt so it can follow the curvature of the shell.
  function terrace(x: number, y: number, z: number, radius: number) {
    city.cylinder(glass, v(x, y - 0.89, z), radius * 0.91, radius * 0.53, 1.72);
    city.cylinder(ivory, v(x, y - 0.27, z), radius, radius * 0.68, 0.42);
    city.cylinder(bronze, v(x, y - 0.095, z), radius * 1.025, radius, 0.09);
    city.cylinder(jade, v(x, y - 0.03, z), radius, radius, 0.06);
    for (let i = 0; i < 12; i++) {
      const a = (turn * i) / 12;
      city.ball(
        i % 3 === 0 ? spark : amber,
        v(x + radius * Math.cos(a), y - 0.075, z + radius * Math.sin(a)),
        0.052,
      );
    }
  }

  // The glass shafts sit inside the ivory ribs. Recessed windows stay visible between them.
  function spire(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    roof: Material,
    observatory = false,
  ) {
    const shaft = h * 0.66;
    const collar = y + shaft;
    city.cylinder(ivory, v(x, y + 0.19, z), r * 0.92, r * 1.2, 0.38);
    city.cylinder(glass, v(x, y + shaft / 2, z), r * 0.68, r, shaft);
    for (let i = 0; i < 8; i++) {
      const a = (i * turn) / 8;
      const radial = (angle: number, d: number, dy: number) =>
        v(x + Math.cos(angle) * d, y + dy, z + Math.sin(angle) * d);
      city.beam(
        ivory,
        radial(a, r, 0.12),
        radial(a, 0.68 * r, shaft),
        r * 0.105,
      );
      const floors = Math.floor(shaft / 0.35);
      for (let j = 1; j < floors; j++) {
        const f = j / floors;
        if (f * shaft < 0.42 || (i + j) % 5 === 0) continue;
        city.box(
          (i + j) % 3 ? spark : amber,
          radial(a + turn / 16, r * (1 - 0.32 * f), f * shaft),
          0.05,
          0.13,
          0.32 * r,
          new Quaternion().setFromAxisAngle(up, -a - turn / 16),
        );
      }
    }
    city.cylinder(bronze, v(x, collar - 0.12, z), r * 1.08, r * 0.74, 0.2);
    city.cylinder(amber, v(x, collar, z), r, r, 0.06);
    city.cylinder(ivory, v(x, collar + 0.1, z), r * 1.19, r, 0.14);
    if (observatory) {
      city.cylinder(jade, v(x, collar + 0.31, z), r * 0.48, r * 1.1, 0.32);
      city.cylinder(bronze, v(x, collar + 0.58, z), 0.075, r * 0.48, 0.3);
    } else {
      city.cylinder(
        roof,
        v(x, collar + 0.15 + h * 0.13, z),
        r * 0.16,
        r * 1.16,
        h * 0.26,
        8,
      );
      city.cylinder(
        bronze,
        v(x, y + h + 0.05, z),
        0.018,
        r * 0.18,
        h * 0.16,
        8,
      );
      city.ball(amber, v(x, y + h * 1.08 + 0.05, z), 0.067);
    }
  }

  function tree(x: number, y: number, z: number, size: number, pink: boolean) {
    const fork = v(x, y + size * 0.54, z);
    city.beam(bronze, v(x, y, z), fork, 0.065 * size);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4 + x;
      const d = size * (i === 0 ? 0 : 0.32);
      const tip = v(
        x + d * Math.cos(a),
        y + size * (1.26 - i * 0.12),
        z + d * Math.sin(a),
      );
      city.beam(bronze, fork, tip, 0.042 * size);
      city.ball(pink ? rose : jade, tip, size * 0.31);
      city.ball(
        pink ? petals : spark,
        v(tip.x + 0.06 * size, tip.y + 0.18 * size, tip.z),
        size * 0.185,
      );
    }
  }

  terrace(-3.2, 4.57, 0, 1.79);
  terrace(-6.25, 4.08, 0, 1.62);
  terrace(-7.88, 3.7, 0, 0.97);
  terrace(-0.12, 4.04, 0, 1.55);
  terrace(2.32, 3.54, 0, 1.36);
  spire(-3.2, 4.57, 0, 0.78, 5.35, jade, true);
  spire(-6.2, 4.08, -0.22, 0.53, 3.42, jade);
  spire(-7.8, 3.7, 0, 0.36, 1.96, rose);
  spire(-0.18, 4.04, -0.26, 0.58, 3.95, rose);
  spire(2.16, 3.54, 0.1, 0.48, 2.48, jade);

  for (const side of [-1, 1]) {
    for (const [x, y, r, h] of [
      [-6.84, 3.48, 0.74, 1.87],
      [-4.78, 3.96, 0.99, 2.31],
      [-2.14, 3.88, 1.04, 1.67],
      [0.47, 3.58, 0.95, 1.92],
      [2.53, 3.15, 0.68, 1.29],
    ]) {
      const z = side * 1.58;
      terrace(x, y, z, r);
      spire(x, y, z, r * 0.37, h, x < -4 ? rose : jade);
      tree(x - r * 0.65, y, z + 0.14 * side, r * 0.75, x > -4);
      tree(x + r * 0.59, y, z - 0.21 * side, r * 0.55, x < -4);
      // Root-like braces descend beneath the outer edge of each hanging garden.
      for (const sign of [-1, 1]) {
        const joint = v(x + sign * r * 0.68, y - 0.5, z + side * 0.56 * r);
        city.beam(
          bronze,
          v(x + sign * r * 0.62, y - 0.12, z + side * 0.74 * r),
          joint,
          0.071,
        );
        city.beam(
          ivory,
          joint,
          v(x + sign * r * 0.3, y - 1.55, z * 0.83),
          0.09,
        );
      }
    }
    tree(-3.49, 4.57, 1.19 * side, 0.89, true);
    tree(-5.24, 4.08, 0.58 * side, 0.83, false);
    tree(1.01, 4.04, 0.3 * side, 0.69, true);
    tree(3.05, 3.54, 0.63 * side, 0.68, false);
  }
  city.finish(parent);

  // Two interrupted meridians rotate independently around a floating energy core.
  const crown = new Group();
  parent.add(crown);
  const core = new Model();
  core.ball(spark, v(0, 0, 0), 0.32);
  core.finish(crown);
  function meridian(radius: number, material: Material) {
    const group = new Group();
    const ring = new Model();
    const point = (a: number) =>
      v(radius * Math.cos(a), radius * Math.sin(a), 0);
    for (let i = 0; i < 48; i++) {
      const angle = (i * turn) / 48;
      if (i % 12 < 10)
        ring.beam(material, point(angle), point(angle + turn / 48), 0.035);
      if (i % 12 === 0) ring.ball(amber, point(angle), 0.087);
    }
    ring.finish(group);
    crown.add(group);
    return group;
  }
  const outer = meridian(1, bronze);
  const inner = meridian(0.73, spark);
  const tilt = new Quaternion().setFromAxisAngle(v(1, 0, 0), 0.37);
  const spin = v(0, 0, 1);
  return (seconds: number, charge: number) => {
    crown.position.set(
      -3.2,
      9.37 + charge * 0.26 + 0.072 * Math.sin(seconds * 1.7),
      0,
    );
    const size = 0.75 + 0.4 * charge;
    crown.scale.set(size, size, size);
    outer.rotation
      .setFromAxisAngle(up, 0.42 * Math.sin(seconds) + charge * 0.74)
      .multiply(tilt);
    inner.rotation.setFromAxisAngle(spin, seconds * 0.87).multiply(tilt);
    spark.setColor(
      0.13 + 0.75 * charge,
      0.86 + 0.14 * charge,
      0.93 - 0.49 * charge,
    );
  };
}
