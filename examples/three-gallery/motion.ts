import { EASINGS } from "fourJS/animation";
import { Vector3 } from "fourJS/math";
import { DampedSpringTrajectory, EllipticalTrajectory } from "fourJS/motion";
import * as THREE from "three";
import type { Study } from "./types.js";

const orbits: Study = {
  id: "orbits",
  title: "Orbital planes",
  description:
    "Tilt three elliptical paths and follow each satellite at a different angular speed.",
  control: "Plane tilt",
  create(scene) {
    const point = new Vector3();
    const sphere = new THREE.SphereGeometry(1, 32, 20);
    const core = new THREE.Mesh(
      sphere,
      new THREE.MeshBasicMaterial({ color: 0xffefb5 }),
    );
    core.scale.setScalar(0.32);
    scene.add(core);
    const tracks = [0x5adeff, 0xff9275, 0xc8a3ff].map((color, i) => {
      const path = new EllipticalTrajectory({
        center: new Vector3(),
        radiusX: 2,
        radiusY: 0.85,
        angularVelocity: 0.8 + i * 0.35,
        phase: i * 2,
      });
      const plane = new THREE.Group();
      plane.rotation.z = (i * Math.PI) / 3;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2, 0.018, 8, 128),
        new THREE.MeshBasicMaterial({ color }),
      );
      ring.scale.y = 0.85 / 2;
      const moon = new THREE.Mesh(
        sphere,
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.35,
        }),
      );
      moon.scale.setScalar(0.15);
      plane.add(ring, moon);
      scene.add(plane);
      return { path, plane, moon };
    });
    return (seconds, value) => {
      for (const { path, plane, moon } of tracks) {
        plane.rotation.x = value * 1.25;
        const { x, y, z } = path.samplePosition(seconds, point);
        moon.position.set(x, y, z);
      }
    };
  },
};

const ripple: Study = {
  id: "ripple",
  title: "Spring ripple",
  description:
    "Release concentric rows of columns from rest. Increase damping to suppress the rebound.",
  control: "Damping",
  create(scene) {
    const grid = new THREE.Group();
    grid.rotation.set(0.48, 0.62, 0);
    scene.add(grid);
    const tile = new THREE.BoxGeometry(0.225, 1, 0.225);
    const columns: { column: THREE.Mesh; delay: number }[] = [];
    for (let x = -6; x <= 6; x++) {
      for (let z = -6; z <= 6; z++) {
        const radius = Math.hypot(x, z);
        if (radius > 6.4) continue;
        const color = new THREE.Color().setHSL(
          0.46 + radius * 0.045,
          0.86,
          0.58,
        );
        const column = new THREE.Mesh(
          tile,
          new THREE.MeshStandardMaterial({ color }),
        );
        column.position.set(x * 0.27, 0, z * 0.27);
        grid.add(column);
        columns.push({ column, delay: radius * 0.17 });
      }
    }
    const point = new Vector3();
    let spring: DampedSpringTrajectory;
    let previous = -1;
    return (seconds, value) => {
      if (value !== previous) {
        spring = new DampedSpringTrajectory({
          from: new Vector3(0, 0.95, 0),
          to: new Vector3(),
          frequencyHz: 1.35,
          dampingRatio: 0.05 + value * 0.95,
        });
        previous = value;
      }
      for (const { column, delay } of columns) {
        const phase = (seconds + 3.6 - delay) % 3;
        // Ease the column up before releasing the spring.
        const height =
          phase < 0.4
            ? 0.95 * EASINGS["sine-in-out"](phase / 0.4)
            : spring.samplePosition(phase - 0.4, point).y *
              Math.min(1, (3 - phase) / 0.4);
        column.scale.y = 1 + height;
        column.position.y = height / 2;
      }
    };
  },
};

const twist: Study = {
  id: "twist",
  title: "Elastic tower",
  description:
    "Stagger a quarter turn across stacked plates. Blend smooth easing with elastic overshoot.",
  control: "Elasticity",
  create(scene) {
    const tower = new THREE.Group();
    tower.rotation.set(0.26, 0.5, -0.2);
    scene.add(tower);
    const plate = new THREE.BoxGeometry(1.95, 0.105, 1.95);
    const layers = Array.from({ length: 21 }, (_, i) => {
      const color = new THREE.Color().setHSL(0.91 + i * 0.011, 0.92, 0.62);
      const layer = new THREE.Mesh(
        plate,
        new THREE.MeshStandardMaterial({ color }),
      );
      layer.position.y = (i - 10) * 0.16;
      tower.add(layer);
      return layer;
    });
    return (seconds, value) => {
      layers.forEach((layer, i) => {
        const t = ((seconds + 2.4 - i * 0.07) % 2) / 2;
        const smooth = EASINGS["sine-in-out"](t);
        const elastic = EASINGS["elastic-out"](t);
        // Square plates look identical after each quarter turn.
        layer.rotation.y =
          ((smooth + value * (elastic - smooth)) * Math.PI) / 2;
      });
    };
  },
};

/** Demonstrate trajectories and easing through animated meshes. */
export const motion: Study[] = [orbits, ripple, twist];
