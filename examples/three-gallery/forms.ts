import {
  latheGeometry,
  torusGeometry,
  tubeGeometry,
  type BufferGeometry,
} from "fourJS/geometry";
import * as THREE from "three";
import type { Study } from "./types.js";

const turn = 2 * Math.PI;

// Three retains the typed arrays after fourJS releases its geometry handles.
function surface(source: BufferGeometry) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(source.positions, 3),
  );
  if (source.normals)
    geometry.setAttribute(
      "normal",
      new THREE.BufferAttribute(source.normals, 3),
    );
  if (source.indices)
    geometry.setIndex(new THREE.BufferAttribute(source.indices, 1));
  source.dispose();
  return geometry;
}

function glaze(color: THREE.ColorRepresentation) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.28,
    metalness: 0.25,
  });
}

/** Three ways to generate surfaces with fourJS and render them with Three.js. */
export const forms: Study[] = [
  {
    id: "gimbal",
    title: "Nested orbits",
    description:
      "Tilt concentric fourJS tori in sequence to open a rotating shell.",
    control: "Tilt",
    /** Build concentric rings and vary their relative tilt. */
    create(scene) {
      const rings = Array.from({ length: 12 }, (_, i) => {
        const geometry = surface(
          torusGeometry({
            radius: 0.28 + i * 0.16,
            tubeRadius: 0.055,
            tubularSegments: 96,
          }),
        );
        const color = new THREE.Color(0xffcc66).lerp(
          new THREE.Color(0xff326d),
          i / 11,
        );
        const ring = new THREE.Mesh(geometry, glaze(color));
        scene.add(ring);
        return ring;
      });
      return (seconds, value) => {
        rings.forEach((ring, i) => {
          ring.rotation.set(
            1.1 + value * 1.6 * Math.sin(seconds + i * 0.32),
            value * 1.6 * Math.cos(seconds + i * 0.32),
            0,
          );
        });
      };
    },
  },
  {
    id: "trefoil",
    title: "Trefoil knot",
    description:
      "Sweep a tube around a trefoil path. Stretch its depth to separate the crossings.",
    control: "Depth",
    /** Build a trefoil tube and scale the depth of its crossings. */
    create(scene) {
      const path = Array.from({ length: 361 }, (_, i) => {
        const angle = (turn * i) / 360;
        const radius = 1.38 + 0.55 * Math.cos(3 * angle);
        return {
          x: radius * Math.cos(2 * angle),
          y: radius * Math.sin(2 * angle),
          z: 0.55 * Math.sin(3 * angle),
        };
      });
      const knot = new THREE.Mesh(
        surface(tubeGeometry({ path, radius: 0.23, radialSegments: 32 })),
        glaze(0x43edd5),
      );
      scene.add(knot);
      return (seconds, value) => {
        knot.scale.z = 0.2 + value * 1.5;
        knot.rotation.set(0.32, seconds * 0.45, seconds * 0.22);
      };
    },
  },
  {
    id: "lathe",
    title: "Porcelain wave",
    description:
      "Revolve one rounded profile and stack copies along a moving wave.",
    control: "Wave amplitude",
    /** Arrange copies of a lathed surface along a traveling wave. */
    create(scene) {
      const points = Array.from({ length: 33 }, (_, i) => {
        const angle = (Math.PI * i) / 32;
        return { x: Math.sin(angle), y: -0.095 * Math.cos(angle) };
      });
      const geometry = surface(latheGeometry({ points, segments: 80 }));
      const stack = Array.from({ length: 15 }, (_, i) => {
        const color = new THREE.Color(0x6544ff).lerp(
          new THREE.Color(0xffdfef),
          i / 14,
        );
        const disc = new THREE.Mesh(geometry, glaze(color));
        disc.position.y = (i - 7) * 0.22;
        scene.add(disc);
        return disc;
      });
      return (seconds, value) => {
        stack.forEach((disc, i) => {
          const phase = seconds * 1.6 - i * 0.42;
          disc.position.x = value * 0.54 * Math.sin(phase);
          disc.scale.x = disc.scale.z = 0.91 + value * 0.38 * Math.cos(phase);
        });
      };
    },
  },
];
