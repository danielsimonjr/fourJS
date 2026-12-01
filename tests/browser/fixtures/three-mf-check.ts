import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  implicitNs,
  implicitResource,
} from "../../../packages/assets/tests/three-mf-implicit-fixture.js";
import { zip } from "../../../packages/assets/tests/model-zip.js";
import { build } from "vite";

export function registerThreeMfRendering(backend: "webgl" | "webgpu"): void {
  let code = "";
  test.beforeAll(async () => {
    const bundle = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(new URL("./three-mf-page.ts", import.meta.url)),
          formats: ["es"],
          fileName: "three-mf",
        },
      },
    });
    for (const result of Array.isArray(bundle) ? bundle : [bundle])
      if ("output" in result)
        for (const entry of result.output)
          if (entry.type === "chunk") code += entry.code;
  });
  test(
    "renders the 3MF Consortium vertex-color pyramid through " + backend,
    async ({ page }) => {
      const file = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/pyramid_vertexcolor.3mf",
          import.meta.url,
        ),
      ).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfProbe === "function",
      );
      const result = await page.evaluate(
        ([archive, api]) => window.fourThreeMfProbe!(archive, api),
        [file, backend] as const,
      );
      expect(result.nativeCorners).toHaveLength(12);
      expect(result.referenceCorners).toHaveLength(12);
      result.nativeCorners.forEach((corner, i) =>
        corner.forEach((value, j) =>
          expect(value).toBeCloseTo(result.referenceCorners[i][j], 6),
        ),
      );
      expect(result.drawn).toBeGreaterThan(550);
      expect(Math.min(...result.dominant)).toBeGreaterThan(12);
    },
  );
  test(
    "renders authored 3MF metallic display properties through " + backend,
    async ({ page }) => {
      const model = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/metallic-display.model",
          import.meta.url,
        ),
      );
      const file = zip([
        [
          "_rels/.rels",
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
        ],
        ["3D/3dmodel.model", model],
      ]).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfMetallic === "function",
      );
      const result = await page.evaluate(
        ([archive, api]) => window.fourThreeMfMetallic(archive, api),
        [file, backend] as const,
      );
      expect(result.native).toEqual(result.oracle);
      expect(result.native).toEqual([
        [0, 0.8],
        [1, 0.25],
      ]);
      const metal = result.ambient[0] < result.ambient[1] ? 0 : 1;
      expect(result.ambient[metal]).toBeLessThan(5);
      expect(result.ambient[1 - metal]).toBeGreaterThan(180);
      expect(result.polished[metal]).toBeGreaterThan(result.rough[metal] + 20);
      expect(result.polished[1 - metal]).toBe(result.rough[1 - metal]);
    },
  );
  if (backend === "webgl")
    test("matches r187 printable placements across multiple 3MF package parts", async ({
      page,
    }) => {
      const child = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/metallic-display.model",
          import.meta.url,
        ),
      );
      const root =
        '<model unit="meter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"><resources><object id="7"><components><component objectid="1" p:path="/3D/parts/body.model" transform="1 0 0 0 1 0 0 0 1 2 3 4"/></components></object></resources><build><item objectid="7" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></build></model>';
      const rel = (name: string) =>
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="' +
        name +
        '" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      const file = zip([
        ["_rels/.rels", rel("/3D/root.model")],
        ["3D/root.model", root],
        ["3D/_rels/root.model.rels", rel("/3D/parts/body.model")],
        ["3D/parts/body.model", child],
      ]).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfParts === "function",
      );
      const result = await page.evaluate(
        (archive) => window.fourThreeMfParts(archive),
        file,
      );
      expect(result.native).toEqual([[7, 3, 4]]);
      // r187 creates one drawable per base material in this two-material mesh.
      expect(result.placements).toEqual([result.native[0], result.native[0]]);
    });
  if (backend === "webgl")
    test("applies namespace mesh hooks once per shared 3MF resource against r187", async ({
      page,
    }) => {
      const ns = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
      const model = `<model xmlns="${ns}" xmlns:custom="urn:sample:mesh-height" unit="meter" requiredextensions="custom"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles><custom:lift value="2"/></mesh></object></resources><build><item objectid="1"/><item objectid="1"/></build></model>`;
      const rels =
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/a.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      const src = zip([
        ["_rels/.rels", rels],
        ["3D/a.model", model],
      ]).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfExtensions === "function",
      );
      const result = await page.evaluate(
        (data) => window.fourThreeMfExtensions(data),
        src,
      );
      expect(result.referenceCalls).toEqual(["custom"]);
      expect(result.nativeCalls).toEqual(result.referenceCalls);
      expect(result.upstream).toEqual([
        [0, 0, 2, 1, 0, 2, 0, 1, 2],
        [0, 0, 2, 1, 0, 2, 0, 1, 2],
      ]);
      expect(result.native).toEqual(result.upstream);
    });
  if (backend === "webgl")
    test("matches all r187 beam lattice surface vertices and the generated triangle count", async ({
      page,
    }) => {
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfLattice === "function",
      );
      const rels =
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/a.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      for (const [cap, mode, expected] of [
        ["butt", "none", 64],
        ["sphere", "all", 272],
        ["hemisphere", "mixed", 272],
      ] as const) {
        const ball =
          mode === "none"
            ? ""
            : '<j:balls><j:ball vindex="0" r=".5"/></j:balls>';
        const xml = `<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:b="http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02" xmlns:j="http://schemas.microsoft.com/3dmanufacturing/beamlattice/balls/2020/07" unit="meter" requiredextensions="b j"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="2"/><vertex x="0" y=".01" z="0"/></vertices><triangles/><b:beamlattice radius=".3" minlength=".1" cap="${cap}" j:ballmode="${mode}" j:ballradius=".4"><b:beams><b:beam v1="0" v2="1" r1=".25" r2=".5"/><b:beam v1="0" v2="2"/><b:beam v1="0" v2="3"/></b:beams>${ball}</b:beamlattice></mesh></object></resources><build><item objectid="1"/></build></model>`;
        const file = zip([
          ["_rels/.rels", rels],
          ["3D/a.model", xml],
        ]).toString("base64");
        const result = await page.evaluate(
          (data) => window.fourThreeMfLattice(data),
          file,
        );
        expect(result.reference.triangles).toBe(expected);
        expect(result.native).toEqual(result.reference);
      }
    });
  if (backend === "webgl")
    test("matches embedded 3MF texture pixels and sampler modes with r187", async ({
      page,
    }) => {
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAGElEQVR4nAXBAQEAAAjDIG7/zhNE0k3CAz7tBf5/xlWuAAAAAElFTkSuQmCC",
        "base64",
      );
      const jpg = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/ultrahdr/patches.jpg",
          import.meta.url,
        ),
      );
      const start =
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/a.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      const images =
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/Textures/p.png" Id="t1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture"/></Relationships>';
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfTextures === "function",
      );
      for (const [wrapU, wrapV, filter, imageType, imageData] of [
        ["mirror", "clamp", "nearest", "png", png],
        ["none", "wrap", "linear", "png", png],
        ["wrap", "mirror", "auto", "jpeg", jpg],
      ] as const) {
        const imagePath = "3D/Textures/p." + imageType;
        const model = `<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" unit="meter"><resources><m:texture2d id="2" path="/${imagePath}" contenttype="image/${imageType}" tilestyleu="${wrapU}" tilestylev="${wrapV}" filter="${filter}"/><m:texture2dgroup id="3" texid="2"><m:tex2coord u="0" v="0"/><m:tex2coord u="1" v="0"/><m:tex2coord u="0" v="1"/></m:texture2dgroup><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2" pid="3" p1="0" p2="1" p3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
        const archive = zip([
          ["_rels/.rels", start],
          ["3D/a.model", model],
          [
            "3D/_rels/a.model.rels",
            images.replace("3D/Textures/p.png", imagePath),
          ],
          [imagePath, imageData],
        ]).toString("base64");
        const { native, reference } = await page.evaluate(
          (data) => window.fourThreeMfTextures(data),
          archive,
        );
        expect(reference).toHaveLength(1);
        if (imageType === "jpeg")
          expect(reference[0].pixels).toHaveLength(32 * 16 * 4);
        else
          expect(reference[0].pixels).toEqual([
            0, 0, 255, 255, 255, 255, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255,
          ]);
        expect(native).toEqual(reference);
      }
    });
  if (backend === "webgl")
    test("retains every r187 implicit-function operation and typed port while loading the fallback mesh", async ({
      page,
    }) => {
      const rels =
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/a.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      const model = `<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:i="${implicitNs}" requiredextensions="i"><resources>${implicitResource()}<object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfImplicit === "function",
      );
      const data = zip([
        ["_rels/.rels", rels],
        ["3D/a.model", model],
      ]).toString("base64");
      const { reference, native, meshCount } = await page.evaluate(
        (d) => window.fourThreeMfImplicit(d),
        data,
      );
      expect(meshCount).toBe(1);
      expect(reference).toHaveProperty(
        "7.operations.difference.in.B.ref",
        "inputs.radius",
      );
      expect(native).toEqual(reference);
    });
}
