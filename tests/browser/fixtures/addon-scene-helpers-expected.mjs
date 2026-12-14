import { SIZE, sceneTexel, NEAR, FAR } from "./addon-scene-inputs-expected.mjs";

// Deliberately asymmetric data with nonzero varying alpha. The red channel
// doubles as a normalized depth ramp for the depth visualization helpers.
export function pattern() {
  const bytes = new Uint8Array(4 * SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      bytes.set(
        [
          (17 * x + 31 * y) % 256,
          (x * 7 + y * 3) % 256,
          (x * y) % 256,
          64 + ((47 * x + 19 * y) % 192),
        ],
        4 * (x + SIZE * y),
      );
  return bytes;
}
export const names = [
  "BokehDepthShader",
  "GTAODepthShader",
  "SSAODepthShader",
  "SSRDepthShader",
  "GTAOBlendShader",
  "SSAOBlurShader",
  "SSRBlurShader",
];
export const rows = names.flatMap((name) =>
  [0, 1].map((i) => ({
    name,
    near: [1, 2][i],
    far: [7, 9][i],
    intensity: [0.25, 0.75][i],
    stride: i + 1,
  })),
);
const bytes = pattern();
export function expected({ name, near, far, intensity, stride }, x, y) {
  const sample = (i, j) => {
    const clamp = (n) => Math.max(0, Math.min(n, SIZE - 1));
    const offset = 4 * (clamp(x + i * stride) + SIZE * clamp(y + j * stride));
    return Array.from(bytes.slice(offset, offset + 4), (c) => c / 255);
  };
  const gray = (v) => [v, v, v, 1];
  const center = sample(0, 0);
  if (name === "BokehDepthShader") {
    const z = (NEAR * FAR) / (FAR - (FAR - NEAR) * sceneTexel(x, y).depth);
    const t = Math.min(1, Math.max(0, (z - near) / (far - near)));
    return gray(1 - t * t * (3 - 2 * t));
  }
  if (name.endsWith("DepthShader")) {
    const z = (near * far) / (far - (far - near) * center[0]);
    return gray((far - z) / (far - near));
  }
  if (name === "GTAOBlendShader")
    return center.map((v, c) => (c === 3 ? v : 1 + intensity * (v - 1)));
  if (name === "SSAOBlurShader") {
    let total = 0;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) total += sample(i, j)[0];
    return gray(total / 25);
  }
  const taps = [
    center,
    sample(0, -1),
    sample(0, 1),
    sample(-1, 0),
    sample(1, 0),
  ];
  const sum = taps.reduce((a, v) => a + v[3], 0);
  return [
    ...[0, 1, 2].map((c) => taps.reduce((a, v) => a + v[c] * v[3], 0) / sum),
    sum / 5,
  ];
}
