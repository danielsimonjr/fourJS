import { SeededRandom } from "fourJS/core";
import {
  BufferGeometry,
  icosahedronGeometry,
  planeGeometry,
  ringGeometry,
  sphereGeometry,
} from "fourJS/geometry";
import {
  LitMaterial,
  NodeMaterialBuilder,
  UnlitMaterial,
} from "fourJS/materials";
import { improvedNoise, Matrix4, Quaternion, Vector3 } from "fourJS/math";
import { BatchedMesh, Renderable, Texture } from "fourJS/render";
import type { Scene } from "fourJS/scene";

const tau = Math.PI * 2;
const noise = improvedNoise;

// Sample periodic coordinates around the sphere to hide the longitude seam.
function atmosphere(sky: boolean) {
  const width = 1024,
    height = 512;
  const bytes = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const v = j / height;
    const latitude = (v - 0.5) * Math.PI;
    for (let i = 0; i < width; i++) {
      const a = (tau * i) / width;
      const x = Math.cos(a) * Math.cos(latitude),
        z = Math.sin(a) * Math.cos(latitude),
        y = Math.sin(latitude);
      const warp =
        noise(x * 3 + 7, y * 6, z * 3) + 0.28 * noise(x * 12, y * 18, z * 12);
      let mist = 0;
      for (let f = 4; f <= 128; f *= 2) {
        mist +=
          noise(
            x * f + 5,
            (y + (sky ? 0.17 : 0.042) * warp) * f * (sky ? 1 : 4),
            z * f + 4,
          ) / Math.sqrt(f);
      }
      const k = 4 * (i + j * width);
      if (sky) {
        const belt = Math.exp(
          -12 * (y - 0.52 * x + 0.12 * z + 0.25 * warp) ** 2,
        );
        const cloud = belt * Math.max(0.04, 0.52 + mist + warp) ** 2;
        bytes[k] = 3 + cloud * (20 + 19 * x);
        bytes[k + 1] = 6 + cloud * (33 - 14 * x);
        bytes[k + 2] = 15 + cloud * 56;
      } else {
        const storm = y + 0.038 * warp + 0.012 * mist;
        const bands =
          0.48 +
          0.24 * Math.sin(47 * storm + warp) +
          0.13 * Math.sin(158 * storm) +
          0.08 * Math.sin(400 * storm) +
          mist * 0.49;
        const sheen = Math.max(0, bands - 0.56) * 2;
        bytes[k] = 23 + 60 * bands + 150 * sheen;
        bytes[k + 1] = 39 + 126 * bands + 69 * sheen;
        bytes[k + 2] = 76 + 156 * bands;
      }
      bytes[k + 3] = 255;
    }
  }
  return new Texture({
    width,
    height,
    data: new Uint8Array(bytes.buffer),
    wrapS: "repeat",
    mipmaps: true,
    minFilter: "linear-mipmap-linear",
    filter: "linear",
  });
}

function gasGiant(map: Texture) {
  const b = new NodeMaterialBuilder();
  const normal = b
    .modelMatrix()
    .multiply(b.vec4(b.attribute("normal"), 0))
    .swizzle("xyz")
    .normalize();
  const world = b
    .modelMatrix()
    .multiply(b.vec4(b.attribute("position"), 1))
    .swizzle("xyz");
  const view = b.light("cameraPosition").subtract(world).normalize();
  const day = normal.dot([0.66, 0.69, -0.29]).smoothstep(-0.23, 0.78);
  const fresnel = b.constant(1).subtract(normal.dot(view).saturate()).pow(4);
  const rim = fresnel.multiply([0.28, 0.86, 1.5]).multiply(day.add(0.32));
  const cloud = b.texture(map).swizzle("xyz");
  b.output.color = b.vec4(
    cloud.multiply(day.multiply(0.89).add(0.065)).add(rim),
    1,
  );
  const globe = new Renderable(
    sphereGeometry({ radius: 12, widthSegments: 128, heightSegments: 80 }),
    b.build(),
  );
  globe.position.set(-18, -9, -18);
  return globe;
}

// A diffuse halo with a narrow optical streak around the star.
function flare() {
  const width = 512;
  const bytes = new Uint8ClampedArray(width * width * 4);
  for (let j = 0; j < width; j++)
    for (let i = 0; i < width; i++) {
      const x = i / 256 - 1,
        y = j / 256 - 1,
        d = Math.hypot(x, y);
      const glow =
        (Math.exp(-d * 5) * 0.54 +
          Math.exp(-d * 37) * 2.8 +
          Math.exp(-Math.abs(y) * 280) * 0.55) *
        (1 - Math.min(1, d));
      bytes.set([glow * 255, glow * 176, glow * 99, 255], (i + j * width) * 4);
    }
  const map = new Texture({
    width,
    height: width,
    data: new Uint8Array(bytes.buffer),
    filter: "linear",
  });
  return new Renderable(
    planeGeometry({ width: 24, height: 16 }),
    new UnlitMaterial({
      map,
      transparent: true,
      blendMode: "additive",
      depthWrite: false,
      side: "double",
    }),
  );
}

/** Build the environment and return the deterministic rotation and jump effects. */
export function buildSpace(scene: Scene) {
  const sky = new Renderable(
    sphereGeometry({ radius: 115, widthSegments: 64, heightSegments: 40 }),
    new UnlitMaterial({ side: "back", map: atmosphere(true) }),
  );
  const bands = atmosphere(false);
  const planet = gasGiant(bands);
  const star = flare();
  star.position.set(-22, 3.4, -17);
  const moon = new Renderable(
    sphereGeometry({ radius: 1.3, widthSegments: 64, heightSegments: 32 }),
    new LitMaterial({ map: basalt(), color: [1, 0.91, 0.77, 1] }),
  );
  moon.position.set(5.7, 1.6, -11);
  scene.add(sky, planet, star, moon);
  const random = new SeededRandom(145);
  const n = 18000,
    positions = new Float32Array(n * 3),
    colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const z = random.nextRange(-1, 1),
      a = random.nextFloat01() * tau,
      r = Math.sqrt(1 - z * z);
    positions.set([92 * r * Math.cos(a), 92 * r * Math.sin(a), 92 * z], i * 3);
    const light = 0.12 + 0.88 * random.nextFloat01() ** 3;
    colors.set(
      [light * random.nextRange(0.55, 1), 0.85 * light, light, 1],
      i * 4,
    );
  }
  const stars = new Renderable(
    new BufferGeometry({ positions, colors, mode: "points" }),
    new UnlitMaterial({ vertexColors: true }),
  );
  scene.add(stars);
  const belt = iceBelt();
  belt.position.copy(planet.position);
  belt.rotation.setFromEuler({ x: 1.14, y: 0, z: 0.31, order: "ZXY" });
  scene.add(belt);
  const drift = debris(random);
  scene.add(drift);
  const streaks = new Float32Array(850 * 6);
  for (let i = 0; i < streaks.length; i += 6) {
    const a = random.nextFloat01() * tau,
      r = random.nextRange(1.2, 8),
      z = random.nextRange(-15, 10);
    const x = r * Math.cos(a),
      y = r * Math.sin(a);
    streaks.set([x, y, z, x, y, z + random.nextRange(0.15, 2.5)], i);
  }
  const trails = new Renderable(
    new BufferGeometry({ positions: streaks, mode: "lines" }),
    new UnlitMaterial({
      transparent: true,
      depthWrite: false,
      blendMode: "additive",
    }),
  );
  scene.add(trails);
  const north = new Vector3(-0.31, 0.95, 0).normalize();
  return (seconds: number, warp: number) => {
    drift.rotation.setFromAxisAngle(north, seconds * 0.018);
    planet.rotation.setFromAxisAngle(north, seconds * 0.009);
    trails.visible = warp > 0.001;
    trails.position.set(0, 0, ((seconds * 12) % 6) - 3);
    trails.material.setColor(0.25, 0.72, 1, warp * 0.74);
  };
}

// A continuous, mip-filtered optical depth profile avoids subpixel ring gaps.
function iceBelt() {
  const geometry = ringGeometry({
    innerRadius: 13.7,
    outerRadius: 20,
    thetaSegments: 192,
  });
  for (let i = 0; i < geometry.positions.length / 3; i++) {
    const u =
      (Math.hypot(geometry.positions[3 * i], geometry.positions[3 * i + 1]) -
        13.7) /
      6.3;
    geometry.uvs!.set([u, 0.5], i * 2);
  }
  const data = new Uint8ClampedArray(1024 * 4);
  for (let i = 0; i < 1024; i++) {
    const u = i / 1024;
    const dust =
      0.28 +
      0.36 * Math.sin(14 * u) ** 2 +
      0.24 * noise(149 * u, 1, 0) +
      0.1 * Math.sin(580 * u);
    const alpha =
      (u > 0.59 && u < 0.65) || (u > 0.82 && u < 0.84)
        ? 0.04
        : dust * Math.min(1, u * 14, (1 - u) * 8);
    data.set([196, 202, 220, alpha * 165], i * 4);
  }
  const map = new Texture({
    width: 1024,
    height: 1,
    data: new Uint8Array(data.buffer),
    mipmaps: true,
    minFilter: "linear-mipmap-linear",
    filter: "linear",
  });
  return new Renderable(
    geometry,
    new UnlitMaterial({
      map,
      transparent: true,
      depthWrite: false,
      side: "double",
    }),
  );
}

function basalt() {
  const data = new Uint8ClampedArray(512 * 256 * 4);
  for (let i = 0; i < 512 * 256; i++) {
    const a = ((i % 512) * tau) / 512,
      b = (Math.floor(i / 512) / 256 - 0.5) * Math.PI;
    let gray = 126;
    for (let f = 3; f <= 192; f *= 2)
      gray +=
        (noise(
          Math.cos(a) * Math.cos(b) * f,
          Math.sin(a) * Math.cos(b) * f,
          Math.sin(b) * f,
        ) *
          143) /
        Math.sqrt(f);
    data.set([gray, gray, gray, 255], i * 4);
  }
  return new Texture({
    width: 512,
    height: 256,
    data: new Uint8Array(data.buffer),
    filter: "linear",
  });
}

// A single batch holds the distant rubble drifting beyond the flight corridor.
function debris(random: SeededRandom) {
  const batch = new BatchedMesh(
    new LitMaterial({ color: [0.38, 0.39, 0.5, 1] }),
    { sortMode: "none" },
  );
  const fragment = icosahedronGeometry({ radius: 1 });
  const id = batch.addGeometry(fragment);
  fragment.dispose();
  const pos = new Vector3(),
    q = new Quaternion(),
    scale = new Vector3(),
    matrix = new Matrix4();
  for (let i = 0; i < 310; i++) {
    const a = tau * random.nextFloat01(),
      r = random.nextRange(12, 27),
      s = 0.025 + random.nextFloat01() ** 4 * 0.4;
    pos.set(
      r * Math.cos(a),
      random.nextRange(-1.5, 1.5) + r * Math.sin(a) * 0.31,
      r * Math.sin(a),
    );
    q.setFromEuler({ x: i * 1.2, y: a, z: i * 0.2, order: "XYZ" });
    scale.set(s, s * 0.63, s * 1.46);
    batch.setMatrixAt(batch.addInstance(id), matrix.compose(pos, q, scale));
  }
  return batch;
}
