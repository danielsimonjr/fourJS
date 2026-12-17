import { WaterSurface } from "fourJS";
import { SeededRandom } from "fourJS/core";
import { planeGeometry, sphereGeometry, BufferGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { improvedNoise, Vector3 } from "fourJS/math";
import { Renderable, Texture } from "fourJS/render";
import type { Scene } from "fourJS/scene";
import { Model } from "../model.js";

const tau = Math.PI * 2;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Wrap the cloud field around the horizon so a full turn has no visible seam.
function panorama() {
  const width = 1536,
    height = 768;
  const sunset = new Uint8ClampedArray(width * height * 4);
  const night = new Uint8ClampedArray(sunset.length);
  const random = new SeededRandom(711);
  for (let j = 0; j < height; j++) {
    const altitude = (j / height - 0.5) * Math.PI;
    const y = Math.sin(altitude),
      r = Math.cos(altitude);
    for (let i = 0; i < width; i++) {
      const theta = (tau * i) / width;
      const x = Math.cos(theta) * r,
        z = Math.sin(theta) * r;
      const k = (j * width + i) * 4;
      const distance = Math.hypot(x + 0.108, y - 0.096, z + 0.989);
      const disk = clamp((0.066 - distance) * 490);
      const light = Math.exp(-4 * distance);
      const edge = Math.exp(-Math.max(0, y) * 6);
      const rose = Math.exp(-((y - 0.115) ** 2) * 53);
      const cloud =
        y < -0.08
          ? 0
          : clamp(
              (0.52 * improvedNoise(x * 6, y * 24, z * 6) +
                0.25 * improvedNoise(x * 14, y * 64, z * 14) +
                0.08 * improvedNoise(x * 40, y * 190, z * 40) -
                0.11) *
                4,
            ) * Math.exp(-y * y * 6);
      const star =
        random.nextRange(0, 1) > 0.997
          ? random.nextRange(70, 240) * clamp(y * 7)
          : 0;
      const dither = random.nextRange(-1.5, 1.5);
      sunset[k] =
        20 +
        112 * edge +
        89 * rose +
        132 * light +
        cloud * 64 +
        disk * 255 +
        dither;
      sunset[k + 1] =
        22 +
        56 * edge +
        26 * rose +
        81 * light +
        cloud * 32 +
        disk * 120 +
        dither;
      sunset[k + 2] =
        85 + 32 * edge + 38 * rose + cloud * 12 + disk * 26 + dither;
      night[k] = 5 + 45 * edge + cloud * 14 + star + disk * 200 + dither;
      night[k + 1] = 10 + 40 * edge + cloud * 18 + star + disk * 225 + dither;
      night[k + 2] = 38 + 92 * edge + cloud * 39 + star + disk * 255 + dither;
      sunset[k + 3] = night[k + 3] = 255;
    }
  }
  return [sunset, night].map(
    (bytes) =>
      new Texture({
        width,
        height,
        data: new Uint8Array(bytes.buffer),
        filter: "linear",
        wrapS: "repeat",
      }),
  );
}

function waves() {
  const n = 128,
    data = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 4;
      const x = (i * tau) / n,
        y = (j * tau) / n;
      const w = y * 9 + 2 * Math.sin(x * 2 + y * 3) + Math.sin(5 * x - 4 * y);
      data[k] = 128 + 8 * Math.sin(w) + 5 * Math.cos(9 * x + 8 * y);
      data[k + 1] =
        128 +
        16 * Math.cos(w) +
        12 * Math.sin(26 * y + x + 2 * Math.cos(3 * x + 7 * y));
      data[k + 2] = data[k + 3] = 255;
    }
  }
  return new Texture({
    width: n,
    height: n,
    data: new Uint8Array(data.buffer),
    role: "data",
    wrapS: "repeat",
    wrapT: "repeat",
    filter: "linear",
  });
}

function skyline(scene: Scene) {
  const random = new SeededRandom(812);
  const model = new Model();
  const shades = [0, 1, 2].map(
    (i) =>
      new UnlitMaterial({
        color: [0.12 + i * 0.026, 0.105 + i * 0.024, 0.25 + i * 0.037, 1],
      }),
  );
  const windowLight = new UnlitMaterial({ color: [1, 0.65, 0.29, 1] });
  for (let i = 0; i < 185; i++) {
    const a = (i * tau) / 185;
    const distance = 140 + random.nextRange(0, 22);
    const x = distance * Math.cos(a),
      z = distance * Math.sin(a);
    const height =
      4 +
      Math.pow(random.nextRange(0, 1), 2) * 22 * (0.5 + 0.5 * Math.cos(4 * a));
    const w = random.nextRange(3.2, 7);
    const wall = shades[i % 3];
    model.box(wall, new Vector3(x, height / 2 - 3, z), w, height, w);
    if (i % 4 === 0)
      model.box(wall, new Vector3(x, height - 2, z), w * 0.65, 3, w * 0.65);
    const face = Math.abs(x) > Math.abs(z);
    for (let y = 0; y < height - 4; y += 1.6) {
      if (random.nextRange(0, 1) < 0.32) continue;
      const offset = random.nextRange(-w * 0.27, w * 0.27);
      const center = new Vector3(
        x + (face ? -Math.sign(x) * (0.51 * w) : offset),
        y,
        z + (face ? offset : -Math.sign(z) * (0.51 * w)),
      );
      model.box(windowLight, center, face ? 0.1 : 1.05, 0.4, face ? 1.05 : 0.1);
    }
  }
  // A continuous silhouette hides the far edge of the water between buildings.
  for (let layer = 0; layer < 2; layer++) {
    const positions: number[] = [];
    const distance = 174 + layer * 32;
    for (let i = 0; i <= 480; i++) {
      const a = (tau * i) / 480;
      const x = Math.cos(a),
        z = Math.sin(a);
      const h =
        11 +
        6 * layer +
        8 * improvedNoise(7 * x, 7 * z, layer) +
        2 * improvedNoise(27 * x, 27 * z, layer);
      positions.push(
        distance * x,
        -3,
        distance * z,
        distance * x,
        h,
        distance * z,
      );
    }
    const indices = [];
    for (let i = 0; i < 960; i += 2)
      indices.push(i, i + 2, i + 1, i + 2, i + 3, i + 1);
    const geometry = new BufferGeometry({
      positions: new Float32Array(positions),
      indices: new Uint16Array(indices),
    });
    const ridge = new Renderable(
      geometry,
      new UnlitMaterial({
        color: layer ? [0.39, 0.21, 0.37, 1] : [0.24, 0.15, 0.31, 1],
        side: "double",
      }),
    );
    ridge.castShadow = false;
    scene.add(ridge);
  }
  // Close the gaps below the skyline with a low headland.
  for (let i = 0; i < 110; i++) {
    const a = (tau * i) / 110;
    model.box(
      shades[0],
      new Vector3(134 * Math.cos(a), -2, 134 * Math.sin(a)),
      11,
      2.4,
      11,
    );
  }
  model.finish(scene);
}

// Each spark has two samples of the same ballistic path. Time scrubbing is reversible.
function fireworks(scene: Scene) {
  const random = new SeededRandom(44);
  const flares = [
    [-34, 31, -42],
    [1, 29, -28],
    [46, 27, -47],
    [-52, 26, 33],
    [22, 33, 50],
  ];
  const colors = [
    [1, 0.36, 0.21],
    [1, 0.8, 0.27],
    [0.2, 0.85, 1],
    [1, 0.2, 0.5],
  ];
  const count = 140;
  const positions = new Float32Array(count * flares.length * 6);
  const rgba = new Float32Array(count * flares.length * 8);
  const paths = Array.from({ length: count }, (_, i) => {
    const phi = i * 2.39996,
      y = 1 - (2 * (i + 0.5)) / count;
    const radius = Math.sqrt(1 - y * y);
    return new Vector3(
      radius * Math.sin(phi),
      y,
      radius * Math.cos(phi),
    ).multiplyScalar(random.nextRange(7, 12));
  });
  const mesh = new BufferGeometry({ mode: "lines", positions, colors: rgba });
  const sparks = new Renderable(
    mesh,
    new UnlitMaterial({
      vertexColors: true,
      transparent: true,
      blendMode: "additive",
      depthWrite: false,
    }),
  );
  sparks.castShadow = false;
  sparks.frustumCulled = false;
  scene.add(sparks);
  return (seconds: number) => {
    for (let group = 0; group < flares.length; group++) {
      const [x, y, z] = flares[group];
      const time = seconds + group * 1.78 + 1.32;
      const t = time % 4.4;
      const color = colors[(group + Math.floor(time / 4.4)) % colors.length];
      const alpha = clamp((2.5 - t) * 1.3);
      for (let i = 0; i < count; i++) {
        const path = paths[i];
        for (let end = 0; end < 2; end++) {
          const age = Math.min(2.5, Math.max(0, t - (end ? 0 : 0.22)));
          const spread = 1.55 * (1 - Math.exp(-age));
          const j = 2 * (group * count + i) + end;
          positions[3 * j] = x + path.x * spread;
          positions[3 * j + 1] = y + path.y * spread - 2.8 * age * age;
          positions[3 * j + 2] = z + path.z * spread;
          rgba[4 * j] = color[0];
          rgba[4 * j + 1] = color[1];
          rgba[4 * j + 2] = color[2];
          rgba[4 * j + 3] = alpha * (end ? 1 : 0.07);
        }
      }
    }
    mesh.markDirty();
  };
}

/** Add the horizon, the animated reflections and a seeded firework display. */
export function buildBay(scene: Scene) {
  const maps = panorama();
  const skyMaterial = new UnlitMaterial({ side: "back", map: maps[0] });
  const sky = new Renderable(
    sphereGeometry({ radius: 370, widthSegments: 112, heightSegments: 64 }),
    skyMaterial,
  );
  sky.castShadow = false;
  const normals = waves();
  const water = new WaterSurface(planeGeometry({ width: 650, height: 650 }), {
    mode: "sunlit",
    normalMap: normals,
    width: 768,
    height: 480,
    captureFormat: "rgba8",
    sunColor: [0.82, 0.49, 0.29],
    sunDirection: [-0.11, 0.16, -0.98],
    color: [0.09, 0.28, 0.54],
    scale: 2.1,
    distortionScale: 3,
  });
  water.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  water.position.y = -2.6;
  water.castShadow = false;
  scene.add(sky, water);
  skyline(scene);
  const update = fireworks(scene);
  return {
    water,
    update,
    night(enabled: boolean) {
      skyMaterial.map = maps[enabled ? 1 : 0];
    },
    dispose() {
      water.dispose();
      normals.dispose();
      for (const texture of maps) texture.dispose();
    },
  };
}
