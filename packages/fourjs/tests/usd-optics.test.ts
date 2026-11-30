import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import {
  PerspectiveCamera,
  OrthographicCamera,
  DirectionalLight,
  SpotLight,
  PointLight,
} from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
it("matches OpenUSD off-axis projection coefficients, light emission and cone falloff", async () => {
  const file = await readFile(
    new URL("./fixtures/usd/optics.usda", import.meta.url),
  );
  const stage = instantiateUsd(
    await createUsdLoader().load(
      new Response(Uint8Array.from(file).buffer),
      "optics.usda",
    ),
  );
  const [lens, ortho] = stage.cameras as [
    PerspectiveCamera,
    OrthographicCamera,
  ];
  expect(lens).toBeInstanceOf(PerspectiveCamera);
  expect(lens.projectionMatrix.elements[0]).toBeCloseTo(8 / 3);
  expect(lens.projectionMatrix.elements[5]).toBe(4);
  expect(lens.projectionMatrix.elements[8]).toBeCloseTo(0.2);
  expect(lens.projectionMatrix.elements[9]).toBeCloseTo(-0.2);
  expect(lens.metadata.focusDistance).toBe(10);
  expect(lens.metadata.fStop).toBe(8);
  expect(ortho).toBeInstanceOf(OrthographicCamera);
  expect([ortho.left, ortho.right, ortho.bottom, ortho.top]).toEqual([
    -1.5, 2.5, -0.8, 1.2,
  ]);
  const [sun, spot, bulb] = stage.lights;
  expect(sun).toBeInstanceOf(DirectionalLight);
  expect(sun.intensity).toBe(4);
  expect(spot).toBeInstanceOf(SpotLight);
  expect((spot as SpotLight).innerConeAngle).toBeCloseTo((24 * Math.PI) / 180);
  expect(bulb).toBeInstanceOf(PointLight);
  expect(bulb.name).toBe("Bulb");
  expect(bulb.color[0]).toBeCloseTo(1.7710284, 5);
  stage.dispose();
});
it.each([
  "float focalLength=0",
  "float horizontalAperture=0",
  "float2 clippingRange=(5,5)",
  'float focalLength="bad"',
])("rejects invalid optical data %s", async (prop) => {
  const a = await createUsdLoader().load(
    new Response('#usda 1.0\ndef Camera "C" {' + prop + "}"),
    "bad.usda",
  );
  expect(() => instantiateUsd(a)).toThrow();
});
