import { SeededRandom } from "fourJS/core";
import { LitMaterial, UnlitMaterial, type Material } from "fourJS/materials";
import { Vector3, Quaternion } from "fourJS/math";
import type { Scene } from "fourJS/scene";
import { Model } from "../model.js";

const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
const paint = (r: number, g: number, b: number) =>
  new LitMaterial({ color: [r, g, b, 1] });
const lamp = (r: number, g: number, b: number) =>
  new UnlitMaterial({ color: [r, g, b, 1] });
const navy = paint(0.055, 0.093, 0.17),
  cream = paint(1, 0.85, 0.57),
  teal = paint(0.025, 0.58, 0.65),
  coral = paint(1, 0.105, 0.15),
  gold = paint(1, 0.52, 0.07);
const bulb = lamp(1, 0.82, 0.34),
  pink = lamp(1, 0.22, 0.27),
  ice = lamp(0.34, 1, 0.97);
const candy = [coral, teal, gold, paint(0.54, 0.16, 0.49)];

function kiosk(model: Model, x: number, z: number, color: Material) {
  const location = (dx: number, y: number, dz: number) => p(x + dx, y, z + dz);
  model.box(color, location(0, 1.3, 0), 4.3, 2.6, 2.7);
  model.box(navy, location(0, 1.85, 1.36), 3.8, 1.42, 0.09);
  model.box(cream, location(0, 1.05, 1.48), 4.65, 0.15, 0.56);
  model.box(gold, location(0, 0.22, 1.36), 4.3, 0.11, 0.08);
  for (let i = -4; i <= 4; i++) {
    const stripe = i % 2 ? cream : color;
    model.box(
      stripe,
      location(i * 0.54, 2.98, 0.08),
      0.54,
      0.21,
      3.96,
      new Quaternion().setFromAxisAngle(p(1, 0, 0), 0.19),
    );
    model.box(stripe, location(i * 0.54, 2.47, 2.02), 0.54, 0.32, 0.14);
    model.ball(bulb, location(i * 0.54, 2.44, 2.11), 0.078);
    model.cylinder(
      candy[(i + 4) % 4],
      location(i * 0.39, 1.31, 1.56),
      0.105,
      0.085,
      0.34,
      6,
    );
  }
  for (const s of [-1, 1]) {
    model.box(cream, location(s * 1.95, 1.8, 1.45), 0.12, 1.8, 0.12);
    model.cylinder(gold, location(s * 1.95, 3.53, 0), 0.045, 0.045, 1.28);
    model.box(color, location(s * 1.95 + 0.38, 3.98, 0), 0.74, 0.4, 0.06);
  }
}

function marquee(model: Model) {
  for (const side of [-1, 1]) {
    model.box(teal, p(side * 5.8, 2.4, 21), 0.58, 4.8, 0.58);
    model.box(gold, p(side * 5.8, 0.4, 21), 0.86, 0.8, 0.86);
    model.ball(bulb, p(side * 5.8, 5.78, 21), 0.23);
  }
  model.box(coral, p(0, 4.5, 21), 14.45, 2.2, 0.48);
  model.box(navy, p(0, 4.5, 21.26), 14.05, 1.83, 0.12);
  for (const side of [-1, 1])
    for (let i = -22; i <= 22; i++)
      model.ball(bulb, p(i * 0.31, 4.5 + side, 21.34), 0.078);
  const glyphs: Record<string, number[]> = {
    S: [15, 16, 16, 14, 1, 1, 30],
    T: [31, 4, 4, 4, 4, 4, 4],
    A: [14, 17, 17, 31, 17, 17, 17],
    R: [30, 17, 17, 30, 20, 18, 17],
    F: [31, 16, 16, 30, 16, 16, 16],
    L: [16, 16, 16, 16, 16, 16, 31],
  };
  for (const [i, ch] of "STARFALL".split("").entries())
    for (const [j, row] of glyphs[ch].entries())
      for (let bit = 0; bit < 5; bit++)
        if (row & (1 << bit))
          model.box(
            bulb,
            p(
              (i - 3.5) * 1.56 + (2 - bit) * 0.201,
              4.5 + (3 - j) * 0.205,
              21.35,
            ),
            0.193,
            0.193,
            0.06,
          );
}

function terrace(model: Model) {
  for (const side of [-1, 1]) {
    for (const [i, z] of [11, 15, 19, -10, -15, -19].entries()) {
      const x = side * 34;
      const fabric = candy[(i + side + 1) % 4];
      model.cylinder(cream, p(x, 1.3, z), 0.055, 0.055, 2.6);
      model.cylinder(fabric, p(x, 2.58, z), 0.13, 1.63, 0.65, 12);
      model.cylinder(cream, p(x, 2.25, z), 1.63, 1.63, 0.12, 12);
      model.ball(bulb, p(x, 2.97, z), 0.12);
      model.cylinder(cream, p(x, 0.78, z), 0.76, 0.76, 0.12);
      for (const s of [-1, 1]) {
        model.box(fabric, p(x + s * 1.12, 0.48, z), 0.48, 0.16, 1.6);
        for (const leg of [-1, 1])
          model.box(navy, p(x + s * 1.12, 0.2, z + leg * 0.56), 0.3, 0.4, 0.14);
      }
    }
  }
}

function visitors(model: Model) {
  const random = new SeededRandom(508);
  const skins = [
    paint(0.58, 0.27, 0.16),
    paint(0.95, 0.58, 0.33),
    paint(0.87, 0.42, 0.2),
  ];
  for (let i = 0; i < 126; i++) {
    const x = random.nextRange(-29, 31),
      z = i < 55 ? random.nextRange(5.8, 9.1) : random.nextRange(-17, 16);
    if (i >= 55 && x > -17 && x < 28 && z < 12) continue;
    if (x < -14 && z < 5 && z > -5) continue;
    const h = random.nextRange(0.83, 1.06);
    const shirt = i % 5 ? candy[i % 4] : cream;
    for (const s of [-1, 1])
      model.beam(
        navy,
        p(x + 0.11 * s, 0.02, z),
        p(x + 0.09 * s, h * 0.65, z),
        0.085,
        5,
      );
    model.cylinder(shirt, p(x, h * 0.88, z), 0.2, 0.18, 0.62 * h, 7);
    model.ball(skins[i % 3], p(x, h * 1.34, z), 0.18);
    model.ball(i % 4 ? navy : gold, p(x, h * 1.45, z), 0.165);
    if (i % 7 === 0) {
      model.beam(cream, p(x, h, z), p(x + 0.4, 2.5, z), 0.012);
      model.ball(candy[i % 4], p(x + 0.4, 2.63, z), 0.255);
    }
  }
}

/** Build the pier, its piles, ticket gate, market stalls and lamps. */
export function boardwalk(scene: Scene) {
  const model = new Model();
  const woods = [
    paint(0.54, 0.29, 0.17),
    paint(0.62, 0.36, 0.21),
    paint(0.57, 0.32, 0.2),
  ];
  model.box(navy, p(0, -0.45, 0), 76, 0.8, 44);
  for (let i = 0; i < 100; i++)
    model.box(woods[i % 3], p(0, -0.065, (i - 49.5) * 0.44), 76, 0.13, 0.432);
  for (const side of [-1, 1]) {
    for (let i = -9; i <= 9; i++) {
      const x = i * 4,
        z = side * 21.8;
      model.beam(navy, p(x, -3, z), p(x, 0.9, z), 0.22, 8);
      model.ball(bulb, p(x, 1.04, z), 0.152);
      if (i < 9) {
        model.beam(gold, p(x, 0.88, z), p(x + 4, 0.88, z), 0.057);
        model.beam(cream, p(x, 0.45, z), p(x + 4, 0.45, z), 0.043);
        model.beam(woods[0], p(x, -2.95, z), p(x + 4, -0.41, z), 0.13);
      }
    }
    model.box(teal, p(0, -0.38, 22 * side), 76, 0.56, 0.21);
    for (let i = -110; i <= 110; i++)
      model.ball(i % 5 ? bulb : pink, p(i * 0.34, -0.32, side * 22.15), 0.083);
    for (let i = -5; i <= 5; i++)
      model.beam(
        navy,
        p(side * 37, -3, i * 4),
        p(side * 37, 0.9, i * 4),
        0.22,
        8,
      );
  }
  marquee(model);
  terrace(model);
  for (const [i, x] of [-26, -20, 7, 13, 19, 25, 31].entries())
    kiosk(model, x, x < 0 ? -0.5 : 3.2, candy[i % 4]);
  for (let i = 0; i < 6; i++) kiosk(model, -8 + i * 6, -16, candy[(i + 1) % 4]);
  for (const z of [-19, 7.5]) {
    for (let i = 0; i <= 6; i++) {
      const x = i * 9 - 27;
      model.beam(navy, p(x, 0, z), p(x, 5.3, z), 0.073);
      model.ball(ice, p(x, 5.39, z), 0.18);
      if (i === 6) break;
      const point = (u: number) => p(x + u * 9, 5.25 - 4.5 * u * (1 - u), z);
      for (let j = 0; j < 16; j++) {
        const start = point(j / 16);
        model.beam(navy, start, point((j + 1) / 16), 0.024, 4);
        model.ball([bulb, pink, ice][j % 3], start, 0.104);
      }
    }
  }
  visitors(model);
  model.finish(scene);
}
