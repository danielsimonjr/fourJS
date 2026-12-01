import { expect, it } from "vitest";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { createMtlLoader } from "../src/index.js";

it("matches r187 color conversion and opacity conventions for MTL producers", async () => {
  const text =
    "newmtl tinted\nKa 255 50 2\nKd 18 128 255\nKs 1 2 3\nKs 0 0 0\nKe 0.25 0.5 0.75\nTr 0.125\nnewmtl black\nKa 0 0 0\nKd 0 0 0\nKe 0 0 0\nd 0.625";
  for (const normalizeRGB of [false, true])
    for (const ignoreZeroRGBs of [false, true])
      for (const invertTrProperty of [false, true]) {
        const settings = { normalizeRGB, ignoreZeroRGBs, invertTrProperty };
        const ref = new MTLLoader()
          .setMaterialOptions(settings)
          .parse(text, "");
        const materials = await createMtlLoader(settings).load(
          new Response(text),
          "paint.mtl",
        );
        for (const [name, material] of materials) {
          const descriptor = ref.materialsInfo[name];
          for (const [key, field] of [
            ["ambient", "ka"],
            ["diffuse", "kd"],
            ["specular", "ks"],
            ["emissive", "ke"],
          ])
            expect(material[key]).toEqual(descriptor[field]);
          expect(material.opacity).toBe(ref.create(name).opacity);
        }
      }
});
