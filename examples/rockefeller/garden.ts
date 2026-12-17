import { BufferGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import type { Group } from "fourJS/scene";
import { Model } from "../model.js";
import { lights } from "./lights.js";

const tau = 2 * Math.PI;
const up = new Vector3(0, 1, 0);
/** Bend wire into the trumpeting angels that flank the Channel Gardens. */
export function garden(parent: Group) {
  const model = new Model();
  const brass = new LitMaterial({ color: [0.91, 0.62, 0.24, 1] });
  const lamp = new UnlitMaterial({ color: [1, 0.89, 0.65, 1] });
  const iron = new LitMaterial({ color: [0.16, 0.18, 0.22, 1] });
  const hedge = new LitMaterial({ color: [0.034, 0.119, 0.104, 1] });
  const positions: number[] = [],
    colors: number[] = [],
    bulbs: number[] = [];
  function wire(fn: (t: number) => Vector3, n: number, spacing: number) {
    let prev = fn(0);
    for (let i = 1; i <= n; i++) {
      const p = fn(i / n);
      const light = 0.66 + 0.34 * Math.cos((p.y + p.z) * 14);
      positions.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
      for (let j = 0; j < 2; j++)
        colors.push(light, light * 0.857, light * 0.62, 1);
      if (spacing && i % spacing === 0) bulbs.push(p.x, p.y, p.z);
      prev = p;
    }
  }
  for (const s of [-1, 1]) {
    const v = (x: number, y: number, z = 0) =>
      new Vector3(s * (6.28 - x), 5 + y, 41 + z);
    model.box(iron, v(0, 0.32), 2.9, 0.64, 18);
    model.box(hedge, v(0, 0.94), 2.51, 0.72, 17.8);
    for (let j = 0; j < 2; j++) {
      wire(
        (t) =>
          v(
            1.28,
            0.71 + 0.46 * Math.sin(25 * t) ** 2,
            -8.87 + t * 17.7 + 0.04 * j,
          ),
        123,
        1,
      );
    }
    model.cylinder(brass, v(0, 1.43), 0.94, 1.14, 0.34);
    // The robe flares below the waist. Every eighth seam carries a string of bulbs.
    for (let i = 0; i < 56; i++) {
      const a = (i * tau) / 56;
      wire(
        (t) => {
          const u = a + 1.44 * t + 0.2 * Math.sin(12 * t);
          const w =
            0.22 +
            0.75 * (1 - t) ** 3 +
            0.21 * Math.exp(-100 * (t - 0.84) ** 2) +
            0.06 * Math.sin(8 * a);
          return v(
            0.35 * t * t + w * Math.cos(u),
            1.6 + 3.44 * t,
            w * Math.sin(u),
          );
        },
        34,
        i % 8 === 0 ? 2 : 0,
      );
    }
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16;
      wire(
        (t) =>
          v(
            0.48 + 0.376 * Math.cos(a) * Math.sin(Math.PI * t),
            5.34 + 0.416 * Math.cos(Math.PI * t),
            0.364 * Math.sin(a) * Math.sin(t * Math.PI),
          ),
        20,
        i % 5 ? 0 : 3,
      );
    }
    wire(
      (t) =>
        v(
          0.36 + 0.55 * Math.cos(t * tau),
          5.84 - 0.16 * Math.cos(t * tau),
          0.56 * Math.sin(t * tau),
        ),
      64,
      3,
    );
    for (const side of [-1, 1]) {
      // Wings arch behind the shoulders. Lower ribs droop like separate feathers.
      for (let i = 0; i < 37; i++) {
        const f = i / 36;
        wire(
          (t) =>
            v(
              -0.15 - 1.84 * Math.sin(t * 1.79) - 0.78 * f * t,
              4.46 +
                2.08 * Math.sin(Math.PI * t) -
                2.04 * f * t -
                1.78 * t ** 5,
              side * (0.2 + 0.82 * t + 0.12 * Math.cos(i)),
            ),
          38,
          i % 9 === 0 ? 3 : 0,
        );
      }
      for (let i = 0; i < 11; i++) {
        const a = (tau * i) / 11;
        wire(
          (t) =>
            v(
              0.36 + (side === 1 ? 1.28 : 1.84) * t,
              4.52 +
                0.96 * t -
                0.61 * Math.sin(Math.PI * t) +
                0.123 * Math.cos(a),
              side * (0.35 * (1 - t) + 0.11 * Math.sin(a)),
            ),
          19,
          i % 5 ? 0 : 2,
        );
      }
    }
    const axis = v(1, 0).sub(v(0, 0)).normalize();
    const rotation = new Quaternion().setFromUnitVectors(up, axis);
    model.beam(brass, v(0.8, 5.37), v(3, 5.37), 0.048);
    for (let i = 0; i < 7; i++) {
      model.cylinder(
        brass,
        v(2.9 + i * 0.113, 5.37),
        0.06 + 0.46 * ((i + 1) / 7) ** 3,
        0.06 + 0.46 * (i / 7) ** 3,
        0.115,
        24,
        rotation,
      );
    }
    model.cylinder(lamp, v(3.648, 5.37), 0.46, 0.46, 0.012, 32, rotation);
    wire(
      (t) => v(3.68, 5.37 + 0.51 * Math.cos(t * tau), 0.51 * Math.sin(t * tau)),
      51,
      2,
    );
  }
  model.finish(parent);
  parent.add(
    new Renderable(
      new BufferGeometry({
        mode: "lines",
        positions: Float32Array.from(positions),
        colors: Float32Array.from(colors),
      }),
      new UnlitMaterial({ vertexColors: true }),
    ),
  );
  return lights(parent, Float32Array.from(bulbs), "street");
}
