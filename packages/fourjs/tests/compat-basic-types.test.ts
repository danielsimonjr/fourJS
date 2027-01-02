import { expect, it } from "vitest";
import {
  Color,
  MeshBasicMaterial,
  DoubleSide,
  type MeshBasicMaterialParameters,
} from "../src/compat/basic.js";

import { DepthLimitedBlurShader } from "../src/compat/addons/shaders/DepthLimitedBlurShader.js";
import { GTAOShader } from "../src/compat/addons/shaders/GTAOShader.js";
import {
  PoissonDenoiseShader,
  generatePdSamplePointInitializer,
} from "../src/compat/addons/shaders/PoissonDenoiseShader.js";
import { WaterRefractionShader } from "../src/compat/addons/shaders/WaterRefractionShader.js";

it("allows TypeScript callers to edit compatibility shader parameters", () => {
  const { time } = WaterRefractionShader.uniforms;
  const { cameraFar } = GTAOShader.uniforms;
  const originalSamples = PoissonDenoiseShader.defines.SAMPLES;
  const originalRadius = DepthLimitedBlurShader.defines.KERNEL_RADIUS;
  const literalName: "PoissonDenoiseShader" = PoissonDenoiseShader.name;
  const closedIR: true = PoissonDenoiseShader.rfc0012ClosedIR;
  const initializer: string = generatePdSamplePointInitializer(16, 2, 1);
  const originalTime = time.value;
  const originalFar = cameraFar.value;
  try {
    time.value = 1;
    cameraFar.value = 1_000;
    PoissonDenoiseShader.defines.SAMPLES = 32;
    DepthLimitedBlurShader.defines.KERNEL_RADIUS = 3;
    expect([
      time.value,
      cameraFar.value,
      PoissonDenoiseShader.defines.SAMPLES,
      DepthLimitedBlurShader.defines.KERNEL_RADIUS,
    ]).toEqual([1, 1_000, 32, 3]);
    expect([literalName, closedIR, typeof initializer]).toEqual([
      "PoissonDenoiseShader",
      true,
      "string",
    ]);
  } finally {
    time.value = originalTime;
    cameraFar.value = originalFar;
    PoissonDenoiseShader.defines.SAMPLES = originalSamples;
    DepthLimitedBlurShader.defines.KERNEL_RADIUS = originalRadius;
  }
});

it("applies typed unlit options and keeps live color channels across updates", () => {
  const options: MeshBasicMaterialParameters = {
    color: 0x0080ff,
    side: DoubleSide,
    opacity: 0.7,
    transparent: true,
  };
  const material = new MeshBasicMaterial(options);
  const live: Color = material.color;
  material.setValues({ color: new Color(0x336699) });
  expect(material.color).toBe(live);
  expect(live.getHex()).toBe(0x336699);
  expect(material.side).toBe(DoubleSide);
  expect(material.native.opacity).toBeCloseTo(0.7);
  material.dispose();
});
