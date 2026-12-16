import { latheGeometry, torusGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Enamel vase",
  "Revolve a profile, then flute the porcelain with twelve twisting ridges. Gold rings mark the foot and lip.",
  "Fluting",
  (scene) => {
    const profile = [
      { x: 0, y: -1.72 },
      { x: 0.62, y: -1.72 },
    ];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      profile.push({
        x: 0.62 + 0.67 * Math.sin(Math.PI * t) ** 0.85 - 0.44 * t,
        y: -1.69 + 3.04 * t,
      });
    }
    profile.push(
      { x: 0.3, y: 1.55 },
      { x: 0.5, y: 1.7 },
      { x: 0.46, y: 1.7 },
      { x: 0.23, y: 1.55 },
      { x: 0, y: 1.26 },
    );
    const porcelain = latheGeometry({ points: profile, segments: 144 });
    const original = porcelain.positions.slice();
    const vase = new Renderable(
      porcelain,
      new LitMaterial({ color: [0.27, 0.82, 0.97, 1] }),
    );
    const gold = new LitMaterial({ color: [1, 0.71, 0.23, 1] });
    for (const [radius, y] of [
      [0.62, -1.71],
      [0.48, 1.7],
      [0.32, 1.56],
    ]) {
      const rim = new Renderable(
        torusGeometry({ radius, tubeRadius: 0.045, tubularSegments: 96 }),
        gold,
      );
      rim.position.y = y;
      vase.add(rim);
    }
    scene.add(vase);
    const up = new Vector3(0, 1, 0);
    let last = -1;
    return (seconds, value) => {
      vase.rotation.setFromAxisAngle(up, seconds * 0.48);
      if (last === value) return;
      last = value;
      const p = porcelain.positions;
      const normals = porcelain.normals!;
      for (let i = 0; i < p.length; i += 3) {
        const x = original[i],
          y = original[i + 1],
          z = original[i + 2];
        const a = Math.atan2(z, x),
          weight = Math.max(0, 1 - (y / 1.35) ** 2) ** 2;
        const phase = 12 * a + 3 * y;
        const amplitude = 0.18 * value * weight;
        const scale = 1 + amplitude * Math.cos(phase);
        p[i] = x * scale;
        p[i + 2] = z * scale;
        if (weight === 0) continue;
        const tangent = 12 * amplitude * Math.sin(phase);
        const length = Math.hypot(scale, tangent);
        normals[i] = (scale * Math.cos(a) - tangent * Math.sin(a)) / length;
        normals[i + 2] = (scale * Math.sin(a) + tangent * Math.cos(a)) / length;
      }
      porcelain.markDirty();
    };
  },
);
