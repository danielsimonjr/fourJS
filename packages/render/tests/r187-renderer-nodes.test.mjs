import { expect, it } from "vitest";
import { PointLight } from "@fourjs/scene";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { lights, shaderToneMapRgb } from "../src/index.js";

it("matches r187 Lighting.createNode point light selection and order", () => {
  // r187 reports lights only for a nonempty list and keeps the input order.
  for (const values of [[], [3, 4, 2]]) {
    const native = lights(
      values.map((intensity) => new PointLight({ intensity })),
    );
    expect(native.hasLights).toBe(values.length > 0);
    expect(native.getLights().map((l) => l.intensity)).toEqual(values);
  }
});

it("reflects the r187 RGB and exposure inputs of every tone mapping mode", () => {
  for (const mode of [
    "linear",
    "reinhard",
    "cineon",
    "aces-filmic",
    "agx",
    "neutral",
  ]) {
    const b = new NodeMaterialBuilder();
    const mapped = shaderToneMapRgb(
      b,
      b.uniform("color", "vec3"),
      mode,
      b.uniform("exposure", "float"),
    );
    b.output.color = b.vec4(mapped, 1);
    const material = b.build();
    try {
      // Both r187 node libraries declare these inputs for all six functions.
      expect(material.reflection.uniforms).toEqual([
        { name: "color", type: "vec3" },
        { name: "exposure", type: "float" },
      ]);
    } finally {
      material.dispose();
    }
  }
});
