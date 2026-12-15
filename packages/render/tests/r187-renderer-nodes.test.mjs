import { expect, it } from "vitest";
import {
  Lighting,
  PointLight as RefLight,
  BasicNodeLibrary,
  StandardNodeLibrary,
  ReinhardToneMapping,
  ACESFilmicToneMapping,
  LinearToneMapping,
  CineonToneMapping,
  AgXToneMapping,
  NeutralToneMapping,
} from "three/webgpu";
import { vec3, float } from "three/tsl";
import { PointLight } from "@fourjs/scene";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { lights, shaderToneMapRgb } from "../src/index.js";

it("matches Lighting.createNode point light selection and order", () => {
  const lighting = new Lighting();
  for (const values of [[], [3, 4, 2]]) {
    const ref = lighting.createNode(
      values.map((intensity) => new RefLight(0xffffff, intensity)),
    );
    const native = lights(
      values.map((intensity) => new PointLight({ intensity })),
    );
    expect(native.hasLights).toBe(ref.hasLights);
    expect(native.getLights().map((l) => l.intensity)).toEqual(
      ref.getLights().map((l) => l.intensity),
    );
    ref.dispose();
  }
  lighting.dispose();
});

it.each([BasicNodeLibrary, StandardNodeLibrary])(
  "reflects the RGB and exposure inputs selected by %s",
  (Library) => {
    const lib = new Library();
    for (const [key, mode] of [
      [LinearToneMapping, "linear"],
      [ReinhardToneMapping, "reinhard"],
      [CineonToneMapping, "cineon"],
      [ACESFilmicToneMapping, "aces-filmic"],
      [AgXToneMapping, "agx"],
      [NeutralToneMapping, "neutral"],
    ]) {
      const fn = lib.getToneMappingFunction(key);
      const ref = fn(vec3(1), float(2));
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
        expect(material.reflection.uniforms).toEqual(
          ref.shaderNode.layout.inputs,
        );
      } finally {
        material.dispose();
      }
    }
  },
);
