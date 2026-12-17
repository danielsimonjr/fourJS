import { SeededRandom } from "fourJS/core";
import { BufferGeometry, sphereGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Renderable, Texture } from "fourJS/render";
import type { Scene } from "fourJS/scene";

const tau = Math.PI * 2;
const width = 3072,
  height = width / 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

// A tileable scalar field distorts the edges of the cloud banks. Every
// horizontal frequency divides the full circumference of the dome.
function makeNoise(random: SeededRandom) {
  const values = Float32Array.from({ length: 256 * 256 }, () =>
    random.nextRange(-1, 1),
  );
  return (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    const u = smooth(x - i),
      v = smooth(y - j);
    const a = i & 255,
      b = (i + 1) & 255,
      c = (j & 255) << 8,
      d = ((j + 1) & 255) << 8;
    return (
      (values[a + c] * (1 - u) + values[b + c] * u) * (1 - v) +
      (values[a + d] * (1 - u) + values[b + d] * u) * v
    );
  };
}

// Paint overlapping circular caps into a height field before shading.
// Broad cloud towers support several scales of sunlit billows.
function bank(random: SeededRandom, level: number, size: number) {
  const top = new Float32Array(width).fill(level);
  function puff(x: number, y: number, r: number) {
    for (let k = -Math.floor(r); k <= r; k++) {
      const i = (x + k + width) % width;
      top[i] = Math.max(top[i], y + Math.sqrt(r * r - k * k) * 0.81);
    }
  }
  for (let i = 0; i < width; i += Math.ceil(size * 0.49)) {
    const r = size * random.nextRange(0.32, 1.13);
    const y =
      level +
      size *
        (0.21 * Math.cos((i * tau * 7) / width) +
          0.17 * Math.sin((i * tau * 17) / width));
    puff(i, y, r);
    for (let k = 0; k < 9; k++) {
      const a = random.nextRange(0.08, 3.06);
      puff(
        Math.round(i + r * Math.cos(a)),
        y + 0.78 * r * Math.sin(a),
        r * random.nextRange(0.17, 0.48),
      );
    }
  }
  return top;
}

function panorama() {
  const rng = new SeededRandom(871);
  const noise = makeNoise(rng);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const layers = [
    bank(rng, -68, 50),
    bank(rng, -102, 62),
    bank(rng, -153, 81),
    bank(rng, -207, 83),
    bank(rng, -283, 119),
    bank(rng, -385, 116),
  ];
  const craters = Array.from({ length: 53 }, () => ({
    x: rng.nextRange(-1, 1),
    y: rng.nextRange(-1, 1),
    r: rng.nextRange(0.02, 0.148),
  }));
  const moonX = width * (0.75 + 0.675 / tau);
  const moonY = height / 2 + (height * 0.185) / Math.PI;
  const sunlight = Float32Array.from(
    { length: width },
    (_, i) => 0.5 + 0.5 * Math.cos((tau * 2 * i) / width - 9.9),
  );
  for (let j = 0; j < height; j++) {
    const y = j - height / 2;
    const dusk = Math.exp(-((y + 49) ** 2) / 8600);
    const blush = Math.exp(-((y + 31) ** 2) / 2400);
    const haze = Math.exp(-((y + 57) ** 2) / 355);
    const deep = clamp((-y - 60) / 290);
    const twilight = Math.exp(-((y - 23) ** 2) / 34000);
    for (let i = 0; i < width; i++) {
      const k = 4 * (j * width + i);
      const x = i / width;
      const light = sunlight[i];
      let r =
        12 + twilight * 43 + dusk * (97 + 53 * light) + blush * 60 + haze * 49;
      let g =
        15 + twilight * 34 + dusk * (50 + 23 * light) + blush * 34 + haze * 103;
      let b = 48 + twilight * 69 + dusk * 52 + blush * 3 + haze * 10;
      if (y > 0 && rng.nextFloat01() < 0.0026) {
        const s = rng.nextRange(29, 235) * clamp(y / 86);
        r += s;
        g += s;
        b += s;
      }
      const dx = ((i - moonX) * 0.978) / 42,
        dy = (j - moonY) / 42;
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) {
        const distance = Math.sqrt(dx * dx + dy * dy);
        const halo =
          40 * Math.exp(-distance * distance * 0.56) +
          85 * Math.exp(-Math.abs(distance - 1) * 9);
        r += halo;
        g += halo * 0.69;
        b += halo * 0.57;
        if (distance < 1.02) {
          const mask = clamp((1.01 - distance) * 52);
          const sunlit = clamp(
            ((dx - 0.44) ** 2 + (dy - 0.31) ** 2 - 1.018) * 26,
          );
          let albedo = noise(dx * 6, dy * 6) * 11 + noise(dx * 15, dy * 15) * 6;
          for (const c of craters) {
            const d = ((dx - c.x) ** 2 + (dy - c.y) ** 2) / (c.r * c.r);
            if (d < 1.3) albedo += d < 0.8 ? -20 : 7;
          }
          const lit = sunlit + ((0.35 + 0.65 * sunlit) * albedo) / 190;
          const edge = 65 * Math.pow(distance, 23);
          r += mask * (74 + 190 * lit + edge - r);
          g += mask * (76 + 173 * lit + edge - g);
          b += mask * (141 + 63 * lit + edge - b);
        }
      }
      if (y > -475 && y < 136) {
        const billow = noise(x * 64, y / 30);
        const detail =
          noise(x * 256, y / 9) * 0.57 +
          noise(x * 512, y / 5) * 0.29 +
          noise(x * 1024, y / 2) * 0.14;
        const mist = noise(x * 16, y / 12 + billow * 0.65) + 0.34 * detail;
        const cirrus =
          clamp((mist - 0.28) * 1.7) *
          clamp((135 - y) / 80) *
          clamp((y + 50) / 75);
        r += cirrus * 122;
        g += cirrus * 46;
        b += cirrus * 35;
        const shade = 17 * billow + 12 * detail;
        const rough = y + billow * 5 + detail * 5.5;
        const column =
          (Math.round(i + billow * 6 + detail * 3) + width) % width;
        for (let n = 0; n < layers.length; n++) {
          const below = layers[n][column] - rough;
          if (below < -4) continue;
          const opacity = clamp((below + 4) * 0.18) * 0.94;
          const glow = Math.exp(-Math.max(below, 0) / (11 + n * 3.3));
          const rim = Math.exp(-Math.abs(below) * 0.54);
          const warm = clamp(0.72 + 0.29 * light - 0.175 * n + 0.24 * mist);
          r +=
            opacity *
            (122 - 71 * deep + shade + glow * (4 + 161 * warm) + rim * 43 - r);
          g +=
            opacity *
            (88 - 20 * deep + shade + glow * (116 - 45 * warm) + rim * 52 - g);
          b +=
            opacity *
            (161 - 35 * deep + shade + glow * (78 - 57 * warm) + rim * 24 - b);
        }
      }
      if (y < -335) {
        const fade = clamp((-335 - y) / 104);
        r += fade * (34 - r);
        g += fade * (49 - g);
        b += fade * (102 - b);
      }
      const grain = rng.nextRange(-1.55, 1.55);
      pixels[k] = r + grain;
      pixels[k + 1] = g + grain;
      pixels[k + 2] = b + grain;
      pixels[k + 3] = 255;
    }
  }
  // Scatter a few bright stars with soft diffraction spikes.
  for (let n = 0; n < 165; n++) {
    const x = Math.floor(rng.nextRange(5, width - 5));
    const y = Math.floor(rng.nextRange(height / 2 + 34, height - 5));
    if ((x - moonX) ** 2 + (y - moonY) ** 2 < 65 * 65) continue;
    for (let j = -4; j <= 4; j++) {
      for (let i = -4; i <= 4; i++) {
        const k = 4 * ((y + j) * width + x + i);
        const shine = 205 / (1 + 1.28 * (i * i + j * j) + 12 * Math.abs(i * j));
        pixels[k] += shine;
        pixels[k + 1] += shine;
        pixels[k + 2] += shine;
      }
    }
  }
  return new Texture({
    width,
    height,
    data: new Uint8Array(pixels.buffer),
    filter: "linear",
    wrapS: "repeat",
  });
}

// Each curtain folds back on itself in longitude. Additive blending lets
// overlapping folds build up a brighter edge as the solar wind changes.
function curtain(layer: number) {
  const columns = 1024,
    rows = 9;
  const positions = new Float32Array((columns + 1) * rows * 3);
  const colors = new Float32Array((columns + 1) * rows * 4);
  const indices = new Uint16Array(columns * (rows - 1) * 6);
  let offset = 0;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const k = i * rows + j;
      indices.set([k, k + 1, k + rows, k + 1, k + rows + 1, k + rows], offset);
      offset += 6;
    }
  }
  const geometry = new BufferGeometry({ positions, colors, indices });
  const node = new Renderable(
    geometry,
    new UnlitMaterial({
      vertexColors: true,
      side: "double",
      transparent: true,
      blendMode: "additive",
      depthWrite: false,
    }),
  );
  node.castShadow = false;
  node.frustumCulled = false;
  function update(seconds: number, charge: number) {
    const t = seconds * (0.17 + 0.04 * layer) + 2.1 * layer;
    for (let i = 0; i <= columns; i++) {
      const a = (tau * i) / columns;
      const fold = Math.sin(7 * a + t + Math.sin(5 * a - t * 0.3));
      const bend = Math.sin(3 * a + 0.68 * t);
      const theta = a + fold * 0.09 + 0.046 * Math.sin(15 * a - t * 0.8);
      const x = Math.sin(theta),
        z = -Math.cos(theta);
      const floor =
        0.103 +
        0.127 * layer +
        0.088 * bend +
        0.046 * fold +
        0.022 * Math.sin(14 * a + 0.57 * t);
      const length = 0.164 + 0.085 * Math.cos(6 * a + t) + 0.069 * charge;
      const ray =
        0.76 + 0.14 * Math.sin(129 * a + t) + 0.1 * Math.cos(281 * a - 0.8 * t);
      const strength =
        ray * (0.56 + 0.38 * Math.sin(4 * a - t)) * (0.67 + charge * 0.95);
      const tint = 0.5 + 0.5 * Math.sin(5 * a - t);
      const radius = 239 + layer * 13 + 23 * fold;
      for (let j = 0; j < rows; j++) {
        const v = j / (rows - 1);
        const h = floor + length * (v - 0.15);
        const p = i * rows + j;
        positions[p * 3] = radius * x;
        positions[p * 3 + 1] = radius * h;
        positions[p * 3 + 2] = radius * z;
        colors[p * 4] = 0.04 + v * 0.53;
        colors[p * 4 + 1] = (0.99 - 0.61 * tint) * (1 - v);
        colors[p * 4 + 2] = 0.61 + 0.33 * tint;
        colors[p * 4 + 3] = j === 0 ? 0 : strength * (1 - v) ** 2;
      }
    }
    geometry.markDirty();
  }
  return { node, update };
}

/** Surround the city with a seeded sunset and charge-responsive aurora. */
export function buildSky(scene: Scene) {
  const map = panorama();
  const dome = new Renderable(
    sphereGeometry({ radius: 360, widthSegments: 144, heightSegments: 72 }),
    new UnlitMaterial({ map, side: "back" }),
  );
  dome.castShadow = false;
  const lights = [curtain(0), curtain(1)];
  const nodes = [dome, ...lights.map((light) => light.node)];
  scene.add(...nodes);
  function update(seconds: number, charge: number) {
    for (const light of lights) light.update(seconds, charge);
  }
  update(0, 0);
  return {
    update,
    dispose() {
      scene.remove(...nodes);
      for (const node of nodes) {
        node.geometry.dispose();
        node.material.dispose();
      }
      map.dispose();
    },
  };
}
