import { sphereGeometry, torusGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { EllipticalTrajectory } from "fourJS/motion";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { show } from "../study.js";

show(
  "Orbital planes",
  "Tilt three elliptical paths and follow each satellite at a different angular speed.",
  "Plane tilt",
  (scene) => {
    const sphere = sphereGeometry({ radius: 0.16 });
    scene.add(
      new Renderable(
        sphereGeometry({ radius: 0.33 }),
        new LitMaterial({ color: [1, 0.85, 0.4, 1] }),
      ),
    );
    const orbit = torusGeometry({
      radius: 2,
      tubeRadius: 0.03,
      tubularSegments: 100,
      radialSegments: 8,
    });
    const xAxis = new Vector3(1, 0, 0);
    const zAxis = new Vector3(0, 0, 1);
    const tracks = [
      new LitMaterial({ color: [0.25, 0.9, 1, 1] }),
      new LitMaterial({ color: [1, 0.45, 0.25, 1] }),
      new LitMaterial({ color: [0.8, 0.5, 1, 1] }),
    ].map((material, i) => {
      const path = new EllipticalTrajectory({
        center: new Vector3(),
        radiusX: 2,
        radiusY: 0.85,
        angularVelocity: 0.8 + i * 0.35,
        phase: i * 2,
      });
      const frame = new Group();
      frame.rotation.setFromAxisAngle(zAxis, (i * Math.PI) / 3);
      scene.add(frame);
      const plane = new Group();
      frame.add(plane);
      // The torus lies in XZ. Rotate its short axis into the trajectory's XY plane.
      const ring = new Renderable(orbit, material);
      ring.scale.z = 0.85 / 2;
      ring.rotation.setFromAxisAngle(xAxis, -Math.PI / 2);
      plane.add(ring);
      const moon = new Renderable(sphere, material);
      plane.add(moon);
      return { path, plane, moon };
    });
    return (seconds, value) => {
      for (const { path, plane, moon } of tracks) {
        plane.rotation.setFromAxisAngle(xAxis, value * 1.25);
        path.samplePosition(seconds, moon.position);
      }
    };
  },
);
