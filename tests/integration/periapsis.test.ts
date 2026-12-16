import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory } from "fourJS/motion";
import { Scene, resolveWorldTransform } from "fourJS/scene";
import {
  createDefaultComponentSerializers,
  decodeSceneDocument,
  instantiateScene,
} from "fourJS/serialization";
import { buildFleet } from "../../examples/periapsis/fleet.js";
import { buildBooms } from "../../examples/periapsis/booms.js";

describe("Periapsis", () => {
  it("takes the camera through the aperture and returns to the initial waypoint", () => {
    const file = new URL(
      "../../examples/periapsis/transfer.four.json",
      import.meta.url,
    );
    const route = instantiateScene(
      decodeSceneDocument(readFileSync(file, "utf8")),
      createDefaultComponentSerializers(),
    );
    const course = new CatmullRomTrajectory({
      points: route.children.map((node) => node.position),
      closed: true,
      duration: 18,
    });
    const position = new Vector3();
    course.samplePosition(5.25, position);
    expect(position.length()).toBeLessThan(0.1);
    course.samplePosition(18, position);
    expect(position.distanceTo(route.children[0].position)).toBeLessThan(0.001);
  });

  it.each([false, true])(
    "replays guidance and boost after a snapshot reset (Rapier %s)",
    async (rapier) => {
      const scene = new Scene();
      const fleet = await buildFleet(scene, rapier);
      try {
        function fly(pulse: boolean) {
          if (pulse) fleet.pulse();
          for (let i = 0; i < 30; i++) fleet.step(1 / 60, 0.65);
          return fleet.speed;
        }
        const origin = new Vector3();
        const down = new Vector3(0, -1, 0);
        function checkPicking() {
          for (const [i, craft] of fleet.craft.entries()) {
            origin.setFromMatrixPosition(resolveWorldTransform(craft));
            origin.y += 1;
            expect(fleet.pick(origin, down)).toBe(i);
          }
          expect(fleet.pick(origin.set(100, 1, 0), down)).toBe(-1);
        }
        checkPicking();
        const steady = fly(false);
        checkPicking();
        expect(steady).toBeGreaterThan(0);
        fleet.reset();
        const fast = fly(true);
        expect(fast).toBeGreaterThan(steady);
        fleet.reset();
        expect(fly(true)).toBeCloseTo(fast, 5);
      } finally {
        fleet.dispose();
      }
      expect(scene.children).toHaveLength(0);
    },
  );

  it("deflects both hinged sensors and restores their resting positions", async () => {
    const scene = new Scene();
    const booms = await buildBooms(scene);
    try {
      const arms = scene.children.filter(
        (n) => n.transformAuthority === "physics",
      );
      expect(arms).toHaveLength(2);
      const xs = arms.map((n) => n.position.x);
      booms.pulse();
      for (let i = 0; i < 12; i++) booms.step(1 / 60);
      for (const [i, arm] of arms.entries())
        expect(Math.abs(arm.position.x - xs[i])).toBeGreaterThan(0.01);
      booms.reset();
      for (const [i, arm] of arms.entries())
        expect(arm.position.x).toBeCloseTo(xs[i], 4);
    } finally {
      booms.dispose();
    }
    expect(scene.children).toHaveLength(0);
  });
});
