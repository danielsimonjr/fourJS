import { describe, expect, it } from "vitest";
import { Vector3 } from "fourJS/math";
import { Scene } from "fourJS/scene";
import { LitMaterial } from "fourJS/materials";
import { Renderable } from "fourJS/render";
import { Model } from "../../examples/starfall-pier/model.js";

import {
  buildCoaster,
  coasterFrame,
  coasterDuration,
  coasterSpeed,
} from "../../examples/starfall-pier/coaster.js";
import { buildMidway } from "../../examples/starfall-pier/midway.js";
describe("Starfall Pier", () => {
  it("uses a continuous banked route and conserves mechanical energy", () => {
    const first = coasterFrame(0);
    const energy = coasterSpeed(0) ** 2 / 2 + 9.81 * first.position.y;
    const dt = coasterDuration / 1000;
    let error = 0;
    for (let i = 0; i < 1000; i++) {
      const { position, forward, up } = coasterFrame(i * dt);
      const velocity = coasterSpeed(i * dt);
      const measured =
        position.distanceTo(coasterFrame((i + 1) * dt).position) / dt;
      error = Math.max(error, Math.abs(measured - velocity));
      expect(velocity ** 2 / 2 + 9.81 * position.y).toBeCloseTo(energy, 4);
      expect(up.dot(forward)).toBeCloseTo(0, 5);
      expect(position.y).toBeGreaterThan(2);
      expect(Math.abs(position.x)).toBeLessThan(36);
      expect(Math.abs(position.z)).toBeLessThan(20);
    }
    expect(error).toBeLessThan(0.55);
    expect(
      coasterFrame(coasterDuration).position.distanceTo(first.position),
    ).toBeLessThan(0.001);
  });
  it("keeps both seats attached across a complete lap and returns to the starting pose", () => {
    const scene = new Scene();
    const wheel = buildMidway(scene);
    const coaster = buildCoaster(scene);
    const eye = new Vector3(),
      look = new Vector3(),
      up = new Vector3();
    for (const ride of [wheel, coaster]) {
      ride.ride(0, eye, look, up);
      const start = eye.clone();
      for (let i = 1; i <= 360; i++) {
        const t = (i * ride.duration) / 360;
        ride.update(t);
        ride.ride(t, eye, look, up);
        expect(eye.distanceTo(look)).toBeGreaterThan(1);
        expect(up.length()).toBeCloseTo(1, 5);
        expect(eye.y).toBeGreaterThan(1);
        if (ride === wheel) expect(up.y).toBeGreaterThan(0.99);
        else
          expect(eye.distanceTo(coasterFrame(t).position)).toBeCloseTo(
            1.426,
            2,
          );
      }
      expect(eye.distanceTo(start)).toBeLessThan(0.001);
    }
  });
  it("batches a mixed assembly by finish and preserves the span of a sloping beam", () => {
    const scene = new Scene(),
      model = new Model(),
      material = new LitMaterial();
    model.beam(material, new Vector3(-2, 0, 0), new Vector3(3, 4, 0), 0.1);
    model.ball(material, new Vector3(), 0.4);
    model.box(material, new Vector3(), 1, 1, 1);
    model.finish(scene);
    expect(scene.children.length).toBe(1);
    const item = scene.children[0];
    if (!(item instanceof Renderable)) throw Error("Missing geometry");
    const x = item.geometry.positions.filter((_, index) => index % 3 === 0);
    expect(Math.min(...x)).toBeLessThan(-2);
    expect(Math.max(...x)).toBeGreaterThan(3);
    expect(item.geometry.normals?.every(Number.isFinite)).toBe(true);
  });
});
