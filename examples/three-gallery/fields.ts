import { SeededRandom } from "fourJS/core";
import { Vector3 } from "fourJS/math";
import * as THREE from "three";
import type { Study } from "./types.js";

const tau = Math.PI * 2;

const galaxy: Study = {
  id: "pinwheel",
  title: "Pinwheel",
  description:
    "A fourJS random seed fixes the star positions. Twist four spiral arms without changing the star sample.",
  control: "Twist",
  create(scene) {
    const count = 18000;
    const random = new SeededRandom(73);
    const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const core = new THREE.Color(0xffbd70);
    const rim = new THREE.Color(0x499cff);
    const star = new THREE.Color();
    const samples = Array.from({ length: count }, (_, i) => {
      const r = random.nextFloat01();
      const spread = random.nextRange(-1, 1) ** 3;
      const angle = ((i % 4) * tau) / 4 + spread * (1.5 - r);
      positions.setZ(i, random.nextRange(-0.16, 0.16) * (1 - r));
      star.copy(core).lerp(rim, r).multiplyScalar(random.nextRange(0.15, 1));
      colors.setXYZ(i, star.r, star.g, star.b);
      return { r, angle };
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", positions);
    geometry.setAttribute("color", colors);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.3);
    const stars = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.025,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    scene.add(stars);
    let previous = -1;
    return (seconds, value) => {
      stars.rotation.set(-0.6, 0, 0.12 * seconds);
      if (previous === value) return;
      previous = value;
      samples.forEach(({ r, angle }, i) => {
        const a = angle + r * value * tau;
        positions.setXY(i, 2.25 * r * Math.cos(a), 2.25 * r * Math.sin(a));
      });
      positions.needsUpdate = true;
    };
  },
};

const ripple: Study = {
  id: "grid",
  title: "Ripple grid",
  description:
    "Each column samples a traveling wave. Its distance from the center sets the phase and color.",
  control: "Frequency",
  create(scene) {
    const side = 25;
    const grid = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.103, 1, 0.103),
      new THREE.MeshStandardMaterial(),
      side * side,
    );
    const color = new THREE.Color();
    const cells = Array.from({ length: grid.count }, (_, i) => {
      const point = new Vector3(
        (i % side) - 12,
        0,
        Math.floor(i / side) - 12,
      ).scale(0.12);
      const radius = point.length();
      grid.setColorAt(i, color.setHSL(0.46 + 0.13 * radius, 0.87, 0.58));
      return { point, radius };
    });
    grid.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.3);
    scene.add(grid);
    const matrix = new THREE.Matrix4();
    return (seconds, value) => {
      grid.rotation.set(0.47, seconds * 0.16 + 0.65, 0);
      cells.forEach(({ point, radius }, i) => {
        const height =
          0.57 + 0.48 * Math.cos(radius * (3 + 10 * value) - seconds * 3);
        matrix
          .makeScale(1, height, 1)
          .setPosition(point.x, height / 2 - 0.5, point.z);
        grid.setMatrixAt(i, matrix);
      });
      grid.instanceMatrix.needsUpdate = true;
    };
  },
};

const shell: Study = {
  id: "shell",
  title: "Crystal shell",
  description:
    "Interpolate between a Fibonacci sphere and a cube with fourJS vectors. Each crystal shares one octahedron geometry.",
  control: "Cube blend",
  create(scene) {
    const crystals = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.068),
      new THREE.MeshStandardMaterial({ roughness: 0.35 }),
      1200,
    );
    const color = new THREE.Color();
    const samples = Array.from({ length: crystals.count }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / crystals.count;
      const radius = Math.sqrt(1 - y * y);
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const direction = new Vector3(
        radius * Math.cos(angle),
        y,
        radius * Math.sin(angle),
      );
      const extent = Math.max(
        Math.abs(direction.x),
        Math.abs(y),
        Math.abs(direction.z),
      );
      crystals.setColorAt(i, color.setHSL(0.93 + y * 0.14, 0.95, 0.64));
      return {
        sphere: direction.clone().scale(1.8),
        cube: direction.scale(1.27 / extent),
      };
    });
    crystals.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.3);
    scene.add(crystals);
    const position = new Vector3();
    const matrix = new THREE.Matrix4();
    let previous = -1;
    return (seconds, value) => {
      crystals.rotation.set(0.25, seconds * 0.35, 0.17);
      if (previous === value) return;
      previous = value;
      samples.forEach(({ sphere, cube }, i) => {
        position.copy(sphere).lerp(cube, value);
        crystals.setMatrixAt(
          i,
          matrix.makeTranslation(position.x, position.y, position.z),
        );
      });
      crystals.instanceMatrix.needsUpdate = true;
    };
  },
};

/** Explore seeded points and repeated shapes with shared geometry. */
export const fields: Study[] = [galaxy, ripple, shell];
