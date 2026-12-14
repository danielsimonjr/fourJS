import { expect, it } from "vitest";
import { Vector2 } from "three";
import { BlurShaderUtils } from "three/addons/shaders/DepthLimitedBlurShader.js";
import { generateMagicSquareNoise } from "three/addons/shaders/GTAOShader.js";
import { generatePdSamplePointInitializer } from "three/addons/shaders/PoissonDenoiseShader.js";
import { sampleWeights } from "../../../tests/browser/fixtures/addon-scene-dof-expected.mjs";
import { noiseBytes } from "../../../tests/browser/fixtures/addon-scene-ao-expected.mjs";
import { POISSON_SAMPLE_VECTORS } from "../../../tests/browser/fixtures/addon-scene-ssao-expected.mjs";
import {
  rows,
  expected,
  names,
} from "../../../tests/browser/fixtures/addon-scene-helpers-expected.mjs";
import { GATES } from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";
it("pins the blur weights and offsets through the upstream configurator", () => {
  const material = {
    defines: {},
    uniforms: { sampleWeights: {}, sampleUvOffsets: {} },
  };
  BlurShaderUtils.configure(material, 3, 1.5, new Vector2(2, 1));
  expect(material.defines.KERNEL_RADIUS).toBe(3);
  expect(material.uniforms.sampleWeights.value).toEqual(sampleWeights(3, 1.5));
  expect(
    material.uniforms.sampleUvOffsets.value.map((v) => v.toArray()),
  ).toEqual([
    [0, 0],
    [2, 1],
    [4, 2],
    [6, 3],
  ]);
  expect(material.needsUpdate).toBe(true);
});
it("pins the scene comparison noise and sample vectors to the r187 helper exports", () => {
  const noise = generateMagicSquareNoise();
  expect(noise.image.data).toEqual(noiseBytes().data);
  noise.dispose();
  const code = generatePdSamplePointInitializer(16, 2, 1);
  const vectors = Array.from(code.matchAll(/vec3\(([^)]+)\)/g), (m) =>
    m[1].split(",").map(Number),
  );
  expect(vectors).toEqual(POISSON_SAMPLE_VECTORS);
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
