import { expect, it } from "vitest";
import { sampleWeights } from "../../../tests/browser/fixtures/addon-scene-dof-expected.mjs";
import { noiseBytes } from "../../../tests/browser/fixtures/addon-scene-ao-expected.mjs";
import { POISSON_SAMPLE_VECTORS } from "../../../tests/browser/fixtures/addon-scene-ssao-expected.mjs";
import {
  rows,
  expected,
  names,
} from "../../../tests/browser/fixtures/addon-scene-helpers-expected.mjs";
import { GATES } from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

import { Vector2 } from "../src/compat/math.js";
import { BlurShaderUtils } from "../src/compat/addons/shaders/DepthLimitedBlurShader.js";
import {
  GTAOShader,
  generateMagicSquareNoise,
} from "../src/compat/addons/shaders/GTAOShader.js";
import {
  PoissonDenoiseShader,
  generatePdSamplePointInitializer,
} from "../src/compat/addons/shaders/PoissonDenoiseShader.js";

const reference = recorded(import.meta.url);

it("pins the blur weights to the r187 configurator", () => {
  expect(sampleWeights(3, 1.5)).toEqual(
    reference("BlurShaderUtils.configure weights"),
  );
});
it("pins the scene comparison noise and sample vectors to the r187 helper exports", () => {
  expect(noiseBytes().data).toEqual(reference("generateMagicSquareNoise"));
  expect(POISSON_SAMPLE_VECTORS).toEqual(
    reference("generatePdSamplePointInitializer"),
  );
});
it("matches the exported blur taps to the r187 recording, with center-first offsets", () => {
  const offsets = [0, 0.5, 1, 1.5].map((x) => new Vector2(x, 0));
  const weights = reference("BlurShaderUtils.configure weights");
  expect(BlurShaderUtils.createSampleWeights(3, 1.5)).toEqual(weights);
  expect(BlurShaderUtils.createSampleOffsets(3, new Vector2(0.5, 0))).toEqual(
    offsets,
  );
  const material = {
    defines: {},
    uniforms: { sampleUvOffsets: { value: [] }, sampleWeights: { value: [] } },
    needsUpdate: false,
  };
  BlurShaderUtils.configure(material, 3, 1.5, new Vector2(0.5, 0));
  expect(material).toEqual({
    defines: { KERNEL_RADIUS: 3 },
    uniforms: {
      sampleUvOffsets: { value: offsets },
      sampleWeights: { value: weights },
    },
    needsUpdate: true,
  });
});

it("matches every byte of the exported GTAO noise texture to r187", () => {
  const texture = generateMagicSquareNoise(5);
  expect(texture.image.width).toBe(5);
  expect(texture.image.height).toBe(5);
  expect(texture.image.data).toEqual(reference("generateMagicSquareNoise"));
});

it("exposes the r187 Poisson initializer and matches its vectors", () => {
  const initializer = generatePdSamplePointInitializer(16, 2, 1);
  expect(typeof initializer).toBe("string");
  expect(initializer).toMatch(/^vec3\[SAMPLES\]\(vec3\(/);
  const readVectors = (source) =>
    Array.from(source.matchAll(/vec3\(([^)]+)\)/g), (match) =>
      match[1].split(",").map(Number),
    );
  expect(readVectors(initializer)).toEqual(
    reference("generatePdSamplePointInitializer"),
  );
  expect(
    readVectors(generatePdSamplePointInitializer(3, 1, 2)).map((v) => v[2]),
  ).toEqual([0, 0.25, 1]);
  expect(readVectors(generatePdSamplePointInitializer(1, 1, 1))).toEqual([
    [1, 0, 0],
  ]);
  expect(PoissonDenoiseShader.defines.SAMPLE_VECTORS).toBe(initializer);
});

it("maps GTAO clip enablement and mutable uniforms to the closed IR parameters", () => {
  expect(GTAOShader.defines.SCENE_CLIP_BOX).toBe(0);
  expect(GTAOShader.uniforms.sceneBoxMin.value.toArray()).toEqual([-1, -1, -1]);
  expect(GTAOShader.uniforms.sceneBoxMax.value.toArray()).toEqual([1, 1, 1]);
  expect(GTAOShader.getClipBoxUniforms()).toBeUndefined();
  try {
    GTAOShader.defines.SCENE_CLIP_BOX = 1;
    GTAOShader.uniforms.sceneBoxMin.value.set(-3, -2, -1);
    GTAOShader.uniforms.sceneBoxMax.value.set(1, 2, 3);
    GTAOShader.uniforms.cameraWorldMatrix.value.makeTranslation(2, 3, 4);
    expect(GTAOShader.getClipBoxUniforms()).toEqual({
      boxMin: [-3, -2, -1],
      boxMax: [1, 2, 3],
      viewToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1],
    });
  } finally {
    GTAOShader.defines.SCENE_CLIP_BOX = 0;
    GTAOShader.uniforms.sceneBoxMin.value.set(-1, -1, -1);
    GTAOShader.uniforms.sceneBoxMax.value.set(1, 1, 1);
    GTAOShader.uniforms.cameraWorldMatrix.value.identity();
  }
});

it("rejects invalid blur and Poisson work counts before entering their loops", () => {
  for (const count of [NaN, 1.5, Infinity, Number.MAX_SAFE_INTEGER]) {
    expect(() => BlurShaderUtils.createSampleWeights(count, 1)).toThrow(
      RangeError,
    );
    expect(() =>
      BlurShaderUtils.createSampleOffsets(count, new Vector2()),
    ).toThrow(RangeError);
    expect(() => generatePdSamplePointInitializer(count, 2, 1)).toThrow(
      RangeError,
    );
    expect(() => generatePdSamplePointInitializer(count, 2)).toThrow(
      RangeError,
    );
  }
});

for (const name of names)
  it(name + " changes the predicted bytes", () => {
    const pair = rows
      .filter((row) => row.name === name)
      .map((row) =>
        GATES.flatMap(({ bx, by }) =>
          expected(row, bx, by).map((v) => Math.round(255 * v)),
        ),
      );
    expect(pair).toHaveLength(2);
    expect(pair[0]).not.toEqual(pair[1]);
  });
