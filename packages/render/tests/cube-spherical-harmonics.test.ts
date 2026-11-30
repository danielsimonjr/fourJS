import { SphericalHarmonics3, Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { createRadianceCube, projectCubeToSH, Texture } from "../src/index.js";

it("matches all RGB coefficients from Three.js r187 for an asymmetric HDR cube", () => {
  const data = Float32Array.from(
    { length: 24 * 4 * 4 },
    (_, i) => ((i * 17 + Math.floor(i / 7) * 3) % 67) / 8,
  );
  // LightProbeGenerator.fromCubeRenderTarget, WebGLCoordinateSystem, FloatType,
  // LinearSRGBColorSpace, using these six base-level face buffers in order.
  const reference = [
    14.033278989002, 14.800698954908, 14.634151371325, 2.159515147162,
    1.533627351688, -2.248875754158, 1.080767377679, -3.494799201304,
    -1.232066589549, -1.715519820108, 1.96068160621, 1.299311379813,
    -1.952028845985, -1.467590234009, 1.570122984698, 2.911802418483,
    0.403475122936, -3.112444274738, 2.915908895771, -1.125764869115,
    -0.608937221194, -0.310736983195, 0.014943139702, -0.069709179067,
    -0.402353342622, -1.982052334994, 1.007917497163,
  ];
  const raw = { width: 4, height: 4, data };
  const out = new SphericalHarmonics3();
  expect(projectCubeToSH(raw, out)).toBe(out);
  out.toArray([]).forEach((v, i) => expect(v).toBeCloseTo(reference[i], 10));
  const cube = createRadianceCube(raw);
  try {
    expect(projectCubeToSH(cube).equals(out)).toBe(true);
  } finally {
    cube.dispose();
  }
});

it("preserves constant environment energy and ignores alpha", () => {
  const data = Float32Array.from(
    { length: 24 },
    (_, i) => [4, 2, 0.25, 0][i % 4],
  );
  const field = projectCubeToSH({ width: 1, height: 1, data });
  for (const n of [new Vector3(1, 0, 0), new Vector3(-1, 2, -3).normalize()]) {
    const v = field.getIrradianceAt(n, new Vector3());
    [v.x, v.y, v.z].forEach((channel, i) =>
      expect(channel / Math.PI).toBeCloseTo([4, 2, 0.25][i], 4),
    );
  }
});

it("reads byte cube textures in their authored color space", () => {
  const bytes = new Uint8Array(24).fill(128);
  for (const [space, expected] of [
    ["linear", 128 / 255],
    ["srgb", 0.2158605001],
  ] as const) {
    const cube = new Texture({
      width: 1,
      height: 1,
      dimension: "cube",
      data: bytes,
      colorSpace: space,
    });
    try {
      const field = projectCubeToSH(cube);
      expect(field.getAt(new Vector3(0, 1, 0), new Vector3()).x).toBeCloseTo(
        expected,
        5,
      );
    } finally {
      cube.dispose();
    }
  }
});

it("rejects invalid faces and nonfinite radiance before modifying the destination", () => {
  const out = new SphericalHarmonics3();
  out.coefficients[7].set(1, 2, 3);
  const before = out.clone();
  expect(() =>
    projectCubeToSH({ width: 1, height: 2, data: new Float32Array(24) }, out),
  ).toThrow(/square/);
  expect(() =>
    projectCubeToSH({ width: 2, height: 2, data: new Float32Array(24) }, out),
  ).toThrow(/length/);
  const data = new Float32Array(24);
  data[22] = Infinity;
  expect(() => projectCubeToSH({ width: 1, height: 1, data }, out)).toThrow(
    /finite/,
  );
  expect(out.equals(before)).toBe(true);
});

it.each(["r8unorm", "rg8unorm"] as const)(
  "projects native %s cube channels without leaking neighboring texels",
  (format) => {
    const channels = format === "r8unorm" ? 1 : 2;
    const cube = new Texture({
      width: 1,
      height: 1,
      dimension: "cube",
      format,
      data: Uint8Array.from({ length: 6 * channels }, (_, i) =>
        i % channels === 0 ? 64 : 128,
      ),
    });
    const v = projectCubeToSH(cube).getIrradianceAt(
      new Vector3(0, 1, 0),
      new Vector3(),
    );
    expect(v.x / Math.PI).toBeCloseTo(64 / 255, 5);
    expect(v.y / Math.PI).toBeCloseTo(channels === 2 ? 128 / 255 : 0, 5);
    expect(v.z).toBe(0);
    cube.dispose();
  },
);
