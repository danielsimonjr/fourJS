import { SeededRandom } from "fourJS/core";
import {
  loftGeometry,
  sphereGeometry,
  tubeGeometry,
  WaveDeformer,
  type BufferGeometry,
} from "fourJS/geometry";
import { LitMaterial, UnlitMaterial, type Material } from "fourJS/materials";
import { improvedNoise, Vector3 } from "fourJS/math";
import { Renderable, Texture } from "fourJS/render";
import { Group } from "fourJS/scene";

const tau = Math.PI * 2;
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

// X, spine height, half-height, half-width. Round the head, narrow the peduncle,
// then lift it out of the cloud bank. One continuous surface wraps the belly.
const stations = [
  [-15, 0.08, 0.018, 0.018],
  [-14.86, 0.08, 0.64, 0.92],
  [-14.23, 0.12, 1.34, 1.96],
  [-12.7, 0.2, 2.28, 2.99],
  [-10.3, 0.22, 3.02, 3.62],
  [-7, 0.15, 3.58, 3.94],
  [-4, 0.1, 3.72, 3.91],
  [0, 0.06, 3.46, 3.48],
  [3, 0.05, 3, 2.9],
  [6, 0.08, 2.34, 2],
  [9, 0.42, 1.54, 1.19],
  [12, 1.14, 0.92, 0.75],
  [15, 2.47, 0.54, 0.52],
  [16.25, 3.12, 0.43, 0.78],
  [17.45, 3.4, 0.21, 1.05],
  [18.1, 3.48, 0.015, 0.03],
];
function profile(t: number) {
  const k = Math.min(stations.length - 2, Math.floor(t));
  const u = t - k;
  return stations[k].map((b, i) => {
    const a = stations[Math.max(0, k - 1)][i],
      c = stations[k + 1][i],
      d = stations[Math.min(stations.length - 1, k + 2)][i];
    return (
      b +
      u *
        0.5 *
        (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
    );
  });
}
function surface(t: number, angle: number, lift = 0) {
  const [x, y, h, w] = profile(t);
  return v(x, y + Math.cos(angle) * (h + lift), Math.sin(angle) * (w + lift));
}
function torso() {
  const rows = 120,
    columns = 88;
  const geo = loftGeometry(
    Array.from({ length: rows + 1 }, (_, i) =>
      Array.from({ length: columns }, (_, j) =>
        surface(i / 8, (tau * j) / columns),
      ),
    ),
  );
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= columns; j++) {
      const k = i * (columns + 1) + j;
      geo.uvs![k * 2] = i / rows;
      geo.uvs![k * 2 + 1] = j / columns;
    }
  return geo;
}

// Bake an indigo coat, a band of teal photophores and pleated ivory throat
// into a seamless map. Both sides carry the same markings.
function skin() {
  const width = 1536,
    height = 768;
  const data = new Uint8ClampedArray(width * height * 4);
  const random = new SeededRandom(44);
  for (let j = 0; j < height; j++) {
    const a = (Math.min(j, height - 1 - j) * tau) / height;
    for (let i = 0; i < width; i++) {
      const t = i / width;
      const k = 4 * (j * width + i);
      const noise =
        improvedNoise(t * 15, a * 4, 3.7) +
        0.42 * improvedNoise(t * 49, a * 13, 8) +
        0.14 * improvedNoise(t * 110, a * 38, 0);
      const ridge =
        a -
        1.87 -
        0.11 * Math.cos(13 * t) -
        0.1 * Math.sin(20 * t) +
        noise * 0.07;
      const belly = clamp(18 * ridge + 0.6);
      const grooves =
        Math.max(
          0,
          Math.cos((a + 0.31 * Math.sin(t * 5.8) * (Math.PI - a)) * 48),
        ) ** 6;
      const blue = clamp(1.1 - 1.3 * Math.abs(ridge + 0.4) + noise * 0.66);
      const gold = clamp(1 - 95 * Math.abs(ridge + 0.048));
      const mottled = 13 * noise + random.nextRange(-4, 4);
      const pearl = 203 - 52 * grooves + 20 * noise;
      data[k] =
        (15 + blue * 11 + mottled) * (1 - belly) + belly * pearl + 201 * gold;
      data[k + 1] =
        (23 + blue * 107 + 2 * mottled) * (1 - belly) +
        belly * (pearl + 10) +
        95 * gold;
      data[k + 2] =
        (76 + blue * 98 + 2 * mottled) * (1 - belly) +
        belly * (pearl + 33) +
        6 * gold;
      data[k + 3] = 255;
    }
  }
  for (let n = 0; n < 3600; n++) {
    const x = random.nextRange(0, width),
      y = random.nextRange(0.06, 0.285) * height,
      r = random.nextRange(0.4, 2.6);
    for (let j = Math.floor(y - r); j <= y + r; j++)
      for (let i = Math.floor(x - r); i <= x + r; i++) {
        if (i < 0 || i >= width || Math.hypot(i - x, j - y) > r) continue;
        for (const h of [j, height - 1 - j])
          data.set([80, 246, 251, 255], 4 * (h * width + i));
      }
  }
  return new Texture({
    width,
    height,
    data: new Uint8Array(data.buffer),
    filter: "linear",
  });
}

function fin(tail: boolean, side: number) {
  const rows = 40,
    columns = 24;
  const sections = Array.from({ length: rows + 1 }, (_, i) => {
    const u = i / rows;
    const chord = tail
      ? 1.92 * (1 - u ** 2.6) + 0.035
      : 1.65 * (1 - u ** 1.5) + 0.035;
    const x = tail ? 16.55 + 3.8 * u * u : -0.3 + 8.7 * u ** 1.27;
    const y = tail
      ? 2.97 + 2.55 * u ** 1.64
      : -0.34 * Math.sin(u * Math.PI) + 0.48 * u ** 6;
    return Array.from({ length: columns }, (_, j) => {
      const a = (side * tau * j) / columns;
      const edge = chord * Math.cos(a);
      return v(
        x + edge,
        y + 0.23 * chord * Math.sin(a) + edge * (tail ? 0.24 : 0.025),
        side * u * (tail ? 6.7 : 9.2),
      );
    });
  });
  const geometry = loftGeometry(sections);
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= columns; j++) {
      const k = i * (columns + 1) + j;
      geometry.uvs![2 * k] = 0.34 + (0.41 * i) / rows;
      geometry.uvs![2 * k + 1] = 0.166 + 0.077 * Math.cos((tau * j) / columns);
    }
  const edge = sections.map((s) => s[columns / 2]);
  return { geometry, edge };
}

/** Build the whale from a lofted body, tapered paired flukes and articulated flippers. */
export function buildWhale(parent: Group) {
  const map = skin();
  const hide = new LitMaterial({ map, side: "double" });
  const blues = new LitMaterial({
    map,
    color: [0.83, 0.91, 1, 1],
    side: "double",
  });
  const onyx = new UnlitMaterial({ color: [0.015, 0.029, 0.096, 1] });
  const light = new UnlitMaterial({ color: [0.23, 1, 1, 1] });
  const amber = new UnlitMaterial({ color: [1, 0.72, 0.19, 1] });
  const pearl = new UnlitMaterial({ color: [0.91, 1, 1, 1] });
  const waves: WaveDeformer[] = [];
  const paddles: Group[] = [];
  function flex(geometry: BufferGeometry, material: Material) {
    parent.add(new Renderable(geometry, material));
    waves.push(
      new WaveDeformer(geometry, { startX: 3, fullX: 20, wavelength: 39 }),
    );
  }
  flex(torso(), hide);
  const ball = sphereGeometry({
    radius: 1,
    widthSegments: 28,
    heightSegments: 18,
  });
  function bead(
    material: Material,
    center: Vector3,
    x: number,
    y: number,
    z: number,
  ) {
    const part = new Renderable(ball, material);
    part.scale.set(x, y, z);
    part.position.copy(center);
    parent.add(part);
    return part;
  }
  for (const side of [-1, 1]) {
    const eye = surface(4.23, side * 1.62, 0.015);
    const socket = bead(onyx, eye, 0.66, 0.46, 0.2);
    socket.rotation.setFromAxisAngle(v(0, 1, 0), -0.21 * side);
    bead(
      amber,
      eye.clone().add(v(-0.055, 0.01, 0.161 * side)),
      0.343,
      0.331,
      0.107,
    );
    bead(
      onyx,
      eye.clone().add(v(-0.11, 0.022, 0.239 * side)),
      0.219,
      0.237,
      0.084,
    );
    bead(
      pearl,
      eye.clone().add(v(-0.18, 0.121, 0.311 * side)),
      0.078,
      0.078,
      0.032,
    );
    const lip = Array.from({ length: 43 }, (_, i) => {
      const f = i / 42;
      return surface(
        0.04 + 3.91 * f,
        side * (1.68 + 0.22 * Math.sin(f * 2.75)),
        0.026,
      );
    });
    parent.add(
      new Renderable(
        tubeGeometry({ path: lip, radius: 0.053, radialSegments: 6 }),
        onyx,
      ),
    );
    // Rows of luminous markings swim with the bending skin.
    for (let j = 0; j < 3; j++) {
      const line = Array.from({ length: 74 }, (_, i) => {
        const u = i / 73;
        return surface(
          4.5 + j * 0.18 + 9 * u,
          side *
            (1.46 -
              j * 0.124 +
              0.257 * Math.sin(u * 7.7 - j * 0.48) -
              0.37 * Math.sin(Math.PI * u)),
          0.026,
        );
      });
      flex(
        tubeGeometry({
          path: line,
          radius: j === 0 ? 0.042 : 0.019,
          radialSegments: 5,
        }),
        j === 1 ? amber : light,
      );
    }
    const tail = fin(true, side);
    flex(tail.geometry, blues);
    flex(
      tubeGeometry({ path: tail.edge, radius: 0.067, radialSegments: 6 }),
      light,
    );
    const wing = new Group(),
      paddle = fin(false, side);
    wing.position.set(-6.23, -0.97, side * 3.24);
    wing.add(
      new Renderable(paddle.geometry, blues),
      new Renderable(
        tubeGeometry({ path: paddle.edge, radius: 0.076, radialSegments: 6 }),
        light,
      ),
    );
    parent.add(wing);
    paddles.push(wing);
  }
  const axis = v(1, 0, 0);
  return {
    update(seconds: number, charge: number) {
      for (const wave of waves)
        wave.update(seconds * 1.83 + 1.16, 2.63 + charge * 1.55, 0.93);
      const pitch =
        -0.36 + 0.27 * Math.sin(seconds * 1.83 - 0.6) + charge * 0.47;
      paddles[0].rotation.setFromAxisAngle(axis, pitch);
      paddles[1].rotation.setFromAxisAngle(axis, -pitch);
      light.setColor(0.19 + charge * 0.81, 1, 1, 1);
    },
    dispose() {
      map.dispose();
    },
  };
}
