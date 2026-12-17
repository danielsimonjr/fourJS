import { SeededRandom } from "fourJS/core";
import { BufferGeometry, planeGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import type { Group } from "fourJS/scene";
import { Model } from "../model.js";
import { lights } from "./lights.js";
import { paint } from "./texture.js";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const tau = 2 * Math.PI;

/** Silver and gold holiday flags around the terrace. Fold shading follows the travelling creases. */
function flags(parent: Group, model: Model) {
  const metal = new LitMaterial({ color: [0.58, 0.5, 0.42, 1] });
  const finial = new UnlitMaterial({ color: [1, 0.84, 0.44, 1] });
  const poles: Vector3[] = [];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) poles.push(v(sign * (8.3 + i * 3.35), 5, 3.35));
    for (let i = 0; i < 7; i++) poles.push(v(sign * 22.52, 5, 6.1 + i * 3.63));
  }
  for (const p of poles) {
    model.cylinder(metal, v(p.x, 8.94, p.z), 0.043, 0.073, 7.88, 8);
    model.cylinder(metal, v(p.x, 5.25, p.z), 0.16, 0.23, 0.5);
    model.ball(finial, v(p.x, 12.94, p.z), 0.098);
  }
  const nx = 22,
    ny = 8,
    count = poles.length * (nx + 1) * (ny + 1);
  const positions = new Float32Array(count * 3),
    colors = new Float32Array(count * 4);
  const indices: number[] = [];
  const geometry = new BufferGeometry({ positions, colors });
  const silk = new Renderable(
    geometry,
    new UnlitMaterial({ vertexColors: true, side: "double" }),
  );
  silk.frustumCulled = false;
  parent.add(silk);
  function update(seconds: number) {
    let i = 0;
    for (const [j, p] of poles.entries()) {
      for (let row = 0; row <= ny; row++) {
        const t = row / ny;
        for (let col = 0; col <= nx; col++, i++) {
          const u = col / nx;
          const a = u * 8.9 + t * 1.2 + Math.sin(j * 5) - seconds * 2.38;
          positions[i * 3] = p.x + u * (2.15 + 0.15 * Math.cos(a));
          positions[i * 3 + 1] =
            12.76 - 1.32 * t - u * (0.53 + 0.18 * Math.sin(a + t * 4));
          positions[i * 3 + 2] =
            p.z + u * (0.42 + 0.41 * Math.sin(a) + 0.08 * Math.sin(a * 2.65));
          const l =
            (0.67 + 0.18 * Math.cos(a) + 0.14 * Math.cos(2.65 * a)) *
            (1 - 0.23 * t);
          colors[i * 4] = l;
          colors[i * 4 + 1] = j % 2 ? 0.72 * l : l;
          colors[i * 4 + 2] = j % 2 ? 0.31 * l : l * 1.12;
          colors[i * 4 + 3] = 1;
        }
      }
    }
    geometry.markDirty();
  }
  update(0);
  for (let p = 0; p < poles.length; p++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = p * (nx + 1) * (ny + 1) + y * (nx + 1) + x;
        indices.push(i, i + 1, i + nx + 2, i, i + nx + 2, i + nx + 1);
      }
  geometry.indices = Uint16Array.from(indices);
  return update;
}

/** Dress the balustrades with evergreen swags and string warm bulbs on the winter branches. */
export function terrace(parent: Group) {
  const rng = new SeededRandom(194);
  const rand = (a: number, b: number) => rng.nextRange(a, b);
  const model = new Model();
  const wave = flags(parent, model);
  const iron = new LitMaterial({ color: [0.045, 0.058, 0.076, 1] });
  const gold = new LitMaterial({ color: [0.65, 0.38, 0.095, 1] });
  const globe = new UnlitMaterial({ color: [1, 0.89, 0.57, 1] });
  const fir = new LitMaterial({ color: [0.035, 0.145, 0.121, 1] });
  const red = new LitMaterial({ color: [0.76, 0.043, 0.021, 1] });
  const dark = new LitMaterial({ color: [0.055, 0.095, 0.092, 1] });
  const wood: number[] = [],
    bulbs: number[] = [];
  const dot = (p: Vector3) => bulbs.push(p.x, p.y, p.z);
  function strand(a: Vector3, b: Vector3, depth: number) {
    wood.push(a.x, a.y, a.z, b.x, b.y, b.z);
    if (depth === 4) model.beam(iron, a, b, 0.1);
    const n = depth + 2;
    for (let j = 0; j < n; j++) dot(a.clone().lerp(b, j / n));
    if (depth === 0) return;
    for (const sign of [-1, 1]) {
      const l = rand(0.11, 0.42) * depth;
      const c = b.clone().sub(a).scale(0.48).add(b);
      c.x += sign * l;
      c.z += rand(-1, 1) * l;
      c.y += rand(-0.02, 0.8);
      strand(b, c, depth - 1);
    }
  }
  function lamp(x: number, z: number) {
    model.cylinder(iron, v(x, 6.72, z), 0.062, 0.105, 3.44, 8);
    model.cylinder(iron, v(x, 5.42, z), 0.16, 0.24, 0.84);
    for (const y of [5.8, 8.33, 8.52])
      model.cylinder(gold, v(x, y, z), 0.135, 0.168, 0.066);
    model.cylinder(iron, v(x, 8.62, z), 0.29, 0.14, 0.18);
    model.cylinder(globe, v(x, 9, z), 0.29, 0.25, 0.65, 8);
    model.cylinder(iron, v(x, 9.44, z), 0.036, 0.39, 0.23);
    model.ball(gold, v(x, 9.62, z), 0.076);
    for (let i = 0; i < 6; i++) {
      const angle = (tau * i) / 6;
      model.beam(
        iron,
        v(x + 0.26 * Math.cos(angle), 8.69, z + 0.26 * Math.sin(angle)),
        v(x + 0.31 * Math.cos(angle), 9.33, z + 0.31 * Math.sin(angle)),
        0.019,
      );
    }
  }
  function garland(start: Vector3, step: Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const at = (u: number) => {
        const point = start.clone().addScaledVector(step, i + u);
        point.y -= 0.48 * Math.sin(u * Math.PI);
        return point;
      };
      model.ball(red, at(0), 0.21);
      for (let k = 0; k < 16; k++) {
        const a = at(k / 16),
          b = at((k + 1) / 16);
        model.beam(fir, a, b, 0.126, 5);
        if (k % 4 === 1) model.ball(k % 8 === 1 ? red : gold, b, 0.146);
        for (let n = 0; n < 6; n++) {
          const p = a.clone().lerp(b, n / 6);
          p.x += rand(-0.15, 0.15);
          p.y += rand(-0.15, 0.15);
          p.z += rand(-0.15, 0.15);
          dot(p);
        }
      }
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = sign * (9 + i * 4.7);
      const z = rand(-9, -4);
      model.cylinder(dark, v(x, 5.43, z), 1.22, 0.94, 0.86);
      strand(v(x, 5.85, z), v(x + rand(-0.2, 0.2), rand(7.3, 8.9), z), 4);
    }
    for (let i = 0; i < 4; i++) {
      const z = 7.5 + 6.6 * i,
        x = sign * 26.5;
      model.cylinder(dark, v(x, 5.35, z), 1.26, 0.94, 0.7);
      strand(v(x, 5.7, z), v(x, 7.99, z), 4);
    }
    for (let i = 0; i < 3; i++) {
      lamp(sign * (6.48 + 6.83 * i), 5.19);
      lamp(sign * 21.87, 8.45 + 8.3 * i);
    }
    garland(v(5.6 * sign, 5.96, 5.62), v(2.65 * sign, 0, 0), 6);
    garland(v(21.39 * sign, 5.98, 5.5), v(0, 0, 3.06), 8);
  }
  model.finish(parent);
  parent.add(
    new Renderable(
      new BufferGeometry({ mode: "lines", positions: new Float32Array(wood) }),
      new UnlitMaterial({ color: [0.16, 0.12, 0.1, 1] }),
    ),
  );
  const strings = lights(parent, Float32Array.from(bulbs), "street");
  const stones = paint(2048, 1024, (ctx) => {
    const s = 52;
    for (let j = 0; j < 21; j++)
      for (let i = -1; i < 40; i++) {
        const x = s * (i + 0.5 * (j % 2)),
          y = j * s;
        const k = rand(-9, 9);
        ctx.fillStyle =
          "rgb(" + (62 + k) + "," + (66 + k) + "," + (86 + k) + ")";
        ctx.fillRect(x, y, s - 1, s - 1);
      }
    for (let i = 0; i < 39000; i++) {
      ctx.fillStyle = i % 2 ? "rgba(198,193,190,.14)" : "rgba(13,19,27,.21)";
      ctx.fillRect(rand(0, 2048), rand(0, 1024), rand(1, 12), rand(1, 3));
    }
    for (const sign of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = 1024 + sign * (169 + 149 * i);
        const glow = ctx.createRadialGradient(x, 586, 0, x, 586, 153);
        glow.addColorStop(0, "rgba(250,180,95,0.54)");
        glow.addColorStop(1, "rgba(198,129,56,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(x - 153, 433, 306, 306);
        const shadow = ctx.createRadialGradient(x, 633, 0, x, 633, 65);
        shadow.addColorStop(0, "#0f1420");
        shadow.addColorStop(1, "#0f142000");
        ctx.fillStyle = shadow;
        ctx.fillRect(x - 65, 568, 130, 130);
      }
  });
  const tile = new UnlitMaterial({ map: stones });
  const garden = new Renderable(planeGeometry({ width: 90, height: 35 }), tile);
  garden.position.set(0, 5.012, 47.5);
  garden.rotation.setFromAxisAngle(v(1, 0, 0), -Math.PI / 2);
  parent.add(garden);
  const ground = new Renderable(planeGeometry({ width: 90, height: 26 }), tile);
  ground.position.set(0, 5.008, -7.5);
  ground.rotation.setFromAxisAngle(v(1, 0, 0), -Math.PI / 2);
  parent.add(ground);
  return (time: number) => {
    strings.update(time);
    wave(time);
  };
}
