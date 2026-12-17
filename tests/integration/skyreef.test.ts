import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory } from "fourJS/motion";
import { Group, Scene } from "fourJS/scene";
import { Renderable } from "fourJS/render";
import {
  createDefaultComponentSerializers,
  decodeSceneDocument,
  instantiateScene,
} from "fourJS/serialization";
import { buildFlock } from "../../examples/skyreef/flock.js";
import { buildPendants } from "../../examples/skyreef/pendants.js";
import { buildWhale } from "../../examples/skyreef/whale.js";

describe("Skyreef", () => {
  it("loads a closed route from the voyage asset and passes the citadel", () => {
    const file = new URL(
      "../../examples/skyreef/voyage.four.json",
      import.meta.url,
    );
    const nodes = instantiateScene(
      decodeSceneDocument(readFileSync(file, "utf8")),
      createDefaultComponentSerializers(),
    );
    const path = new CatmullRomTrajectory({
      points: nodes.children.map((node) => node.position),
      closed: true,
      duration: 36,
    });
    const start = path.samplePosition(0);
    expect(path.samplePosition(36).distanceTo(start)).toBeLessThan(0.001);
    // The centripetal spline assigns time by knot spacing, not by waypoint index.
    const sample = new Vector3();
    let next = 1;
    for (let step = 1; step < 3600 && next < nodes.children.length; step++) {
      path.samplePosition(step / 100, sample);
      if (sample.distanceTo(nodes.children[next].position) < 0.03) next++;
    }
    expect(next).toBe(12);
  });
  it("flexes the tail at full charge without shifting the city or head", () => {
    const root = new Group();
    const whale = buildWhale(root);
    const mesh = root.children[0];
    if (!(mesh instanceof Renderable)) throw Error("Missing body");
    const rest = mesh.geometry.positions.slice();
    whale.update(2, 1);
    const pose = mesh.geometry.positions;
    let bend = 0,
      anchor = 0;
    for (let i = 0; i < pose.length; i += 3) {
      const offset = Math.hypot(
        pose[i + 1] - rest[i + 1],
        pose[i + 2] - rest[i + 2],
      );
      if (pose[i] <= 3) anchor = Math.max(anchor, offset);
      else bend = Math.max(bend, offset);
    }
    expect(anchor).toBe(0);
    expect(bend).toBeGreaterThan(2);
    expect(mesh.geometry.normals?.every(Number.isFinite)).toBe(true);
    whale.dispose();
  });
  it.each([false, true])(
    "tracks all seven manta colliders after an aurora surge (Rapier %s)",
    async (rapier) => {
      const scene = new Scene();
      const flock = await buildFlock(scene, rapier);
      try {
        const start = flock.rays[0].position.clone();
        for (let i = 1; i <= 120; i++) flock.step(1 / 60, i / 60, 1);
        flock.update(2, 1);
        expect(flock.rays.length).toBe(7);
        expect(flock.rays[0].position.distanceTo(start)).toBeGreaterThan(3);
        for (const [i, ray] of flock.rays.entries()) {
          const origin = ray.position.clone();
          origin.z += 1;
          expect(flock.pick(origin, new Vector3(0, 0, -1))).toBe(i);
        }
      } finally {
        flock.dispose();
      }
      expect(scene.children.length).toBe(0);
    },
  );
  it("swings five suspended lanterns and detaches them on disposal", async () => {
    const root = new Group();
    const lamps = await buildPendants(root);
    const bodies = root.children[0].children.filter(
      (n) => n.transformAuthority === "physics",
    );
    expect(bodies.length).toBe(5);
    const start = bodies.map((b) => b.position.clone());
    for (let i = 1; i <= 60; i++) lamps.step(1 / 60, i / 60, 1);
    for (const [i, body] of bodies.entries()) {
      expect(body.position.distanceTo(start[i])).toBeGreaterThan(0.1);
      expect(body.position.y).toBeLessThan(-2.75);
    }
    lamps.dispose();
    expect(root.children).toHaveLength(0);
  });
});
