import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { Model } from "../model.js";

const tau = Math.PI * 2;
const up = new Vector3(0, 1, 0);
const spin = new Vector3(0, 0, 1);

/** Unfold an orrery above the tower. Sparks trace magnetic arcs from the crown to the two rings. */
export function buildCorona(parent: Group) {
  const origin = new Group();
  origin.position.set(-3.2, 9.45, 0);
  parent.add(origin);
  const amber = new UnlitMaterial({ color: [1, 0.76, 0.31, 1] });
  const cyan = new UnlitMaterial({ color: [0.42, 1, 1, 1] });
  const rings = [0, 1].map((layer) => {
    const ring = new Group(),
      model = new Model();
    const radius = 4.9 + layer * 1.9;
    const ink = layer ? amber : cyan;
    const at = (a: number, d = 0, y = 0) =>
      new Vector3(Math.cos(a) * (radius + d), y, Math.sin(a) * (radius + d));
    for (let i = 0; i < 144; i++) {
      const a = (tau * i) / 144;
      if (i % 12 < 10) model.beam(ink, at(a), at(a + tau / 144), 0.019, 5);
      model.beam(ink, at(a, 0.08), at(a, i % 6 === 0 ? 0.35 : 0.167), 0.016, 4);
      if (i % 12 === 0) {
        model.beam(ink, at(a, 0, -0.24), at(a, 0, 0.24), 0.019, 4);
        model.ball(i % 24 ? cyan : amber, at(a), 0.092);
      }
    }
    model.finish(ring);
    origin.add(ring);
    return ring;
  });
  const tilts = [0.18, -0.12].map((angle) =>
    new Quaternion().setFromAxisAngle(spin, angle),
  );
  const count = 960;
  const positions = new Float32Array(count * 6),
    colors = new Float32Array(count * 8);
  const rng = new SeededRandom(71);
  const petals = Array.from({ length: count }, (_, i) => {
    const a = (i * tau) / 24;
    const range = rng.nextRange(4, 10);
    for (let e = 0; e <= 1; e++)
      colors.set(
        i % 3 ? [0.21, 0.95, 1, 0] : [1, 0.65, 0.18, 0],
        8 * i + e * 4,
      );
    return {
      x: Math.cos(a) * range,
      z: Math.sin(a) * range,
      delay: rng.nextFloat01(),
      height: rng.nextRange(2, 4.4),
    };
  });
  const geometry = new BufferGeometry({ mode: "lines", positions, colors });
  const light = new UnlitMaterial({
    vertexColors: true,
    depthWrite: false,
    transparent: true,
    blendMode: "additive",
  });
  const streams = new Renderable(geometry, light);
  streams.frustumCulled = false;
  origin.add(streams);
  return (seconds: number, charge: number) => {
    origin.visible = charge > 0.01;
    if (!origin.visible) return;
    origin.scale.setScalar(charge);
    origin.position.y = 9.4 + charge * 0.27;
    for (let i = 0; i < 2; i++) {
      const ring = rings[i];
      ring.rotation
        .setFromAxisAngle(up, seconds * (i ? -0.32 : 0.51))
        .multiply(tilts[i]);
      ring.position.y = 0.32 + i * 0.52;
    }
    streams.rotation.setFromAxisAngle(up, seconds * 0.11);
    for (let i = 0; i < count; i++) {
      const { x, z, delay, height } = petals[i];
      const age = (seconds * 0.34 + delay) % 1;
      for (let e = 0; e <= 1; e++) {
        const t = Math.max(0, age - (e ? 0 : 0.013));
        const index = i * 6 + e * 3;
        positions[index] = x * t * t;
        positions[index + 1] = height * Math.sin(Math.PI * t) - 3 * t * t;
        positions[index + 2] = z * t * t;
        colors[i * 8 + e * 4 + 3] = (e ? 0.87 : 0.08) * Math.sin(Math.PI * t);
      }
    }
    geometry.markDirty();
  };
}
