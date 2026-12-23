import { Vector3 } from "@fourjs/math";
import { VoxelConeTracer } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/voxel-irradiance-reference.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Identical world fields for the CPU light mapper and r187's fragment-shader cone gather. */
export function voxelFixture() {
  const n = 8,
    min = [-2, -2, -1],
    voxelSize = 0.5;
  function field(make) {
    const bytes = new Uint8Array(4 * n * n * n);
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          bytes.set(make(x, y, z), 4 * (x + n * (y + n * z)));
    return [
      {
        width: n,
        height: n,
        depth: n,
        data: Float32Array.from(bytes, (v) => v / 255),
      },
    ];
  }
  const opacity = field((x, y, z) => [
    105 + x * 4,
    100 + 3 * y,
    125 + 2 * z,
    255,
  ]);
  const radiance = field((x, y, z) => [
    50 + x * 12,
    35 + y * 15,
    50 + z * 8,
    205,
  ]);
  const tracer = new VoxelConeTracer({
    boundsMin: min,
    voxelSize,
    opacity,
    radiance,
  });
  const native = tracer.irradianceSampler(4, 5);
  return {
    tracer,
    native,
  };
}

/** Renders the production TSL cone kernel in isolation to check its signed mip blocks and AO. */
export async function compareVoxelCones(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  function field(width, height, depth, make) {
    const bytes = new Uint8Array(width * height * depth * 4);
    for (let i = 0; i < bytes.length / 4; i++)
      bytes.set(make(i % width), i * 4);
    // Opacity is spatially constant at both levels; the directional texture is already
    // the authored level-one six-block atlas. All three bindings need only one image.
    return {
      width,
      height,
      depth,
      data: Float32Array.from(bytes, (b) => b / 255),
    };
  }
  const op = () => [80, 110, 170, 255],
    rad = () => [115, 30, 40, 240];
  const opacity = field(4, 4, 4, op),
    coarse = field(2, 2, 2, op),
    radiance = field(4, 4, 4, rad);
  const directional = field(12, 2, 2, (x) => [
    25 + Math.floor(x / 2) * 24,
    135 - Math.floor(x / 2) * 15,
    35 + Math.floor(x / 2) * 8,
    220,
  ]);
  const volume = {
    boundsMin: [0, 0, 0],
    voxelSize: 1,
    opacity: [opacity, coarse],
    radiance: [radiance],
    directionalRadiance: [directional],
  };
  const native = new VoxelConeTracer(volume);
  let error = 0;
  const outputs = [];
  for (const [point, dir, angle, distance] of [
    [[-1, 2, 2], [1, 0, 0], 0, 10],
    [[-1, 2, 2], [1, 0, 0], 0.7, 10],
    [[5, 2, 2], [-1, 0, 0], 1, 10],
    [[2, -1, 2], [0, 1, 0], 1, 10],
    [[2, 5, 2], [0, -1, 0], 1, 10],
    [[2, 2, -1], [0, 0, 1], 1, 10],
    [[2, 2, 5], [0, 0, -1], 1, 10],
    [[0, 0, 0], [1, 0.5, 0.25], 0.75, 2.8],
    [[-1, 6, 0], [1, 0, 0], 0.4, 10],
  ]) {
    const d = new Vector3(...dir).normalize(),
      o = new Vector3(...point);
    const actual = native.trace(o, d, {
      tanHalfAngle: angle,
      maxDistance: distance,
      aoDistance: 2,
    });
    for (const coverage of [false, true]) {
      const pix = r187(coverage ? "coverage" : "color");
      const expected = coverage
        ? [actual.alpha, actual.ao, 0]
        : [actual.color.x, actual.color.y, actual.color.z];
      for (let k = 0; k < 3; k++)
        error = Math.max(
          error,
          Math.abs(pix[k] - Math.round(255 * expected[k])),
        );
    }
    outputs.push(actual.color.x);
  }
  return { error, outputs };
}
