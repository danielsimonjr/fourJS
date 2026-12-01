import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  beginShaderDrawUpdates,
  buildRenderList,
  setShaderDrawHooks,
  shaderToneMapRgb,
  shaderToneMapping,
  updateShaderToneMappingExposure,
  type Renderer,
  type ShaderToneMappingOperator,
} from "../src/index.js";

it("preserves bypass inputs and compiles the six display curves with explicit exposure", () => {
  for (const mode of [
    "none",
    "linear",
    "reinhard",
    "cineon",
    "aces-filmic",
    "agx",
    "neutral",
  ] as const satisfies readonly ShaderToneMappingOperator[]) {
    const b = new NodeMaterialBuilder(),
      rgba = b.uniform("rgba", "vec4"),
      rgb = rgba.swizzle("xyz");
    if (mode === "none") {
      expect(shaderToneMapRgb(b, rgb, mode)).toBe(rgb);
      expect(shaderToneMapping(b, rgba, mode)).toBe(rgba);
    }
    b.output.color = shaderToneMapping(b, rgba, mode, 2);
    const material = b.build();
    expect(material.reflection.uniforms.map((slot) => slot.name)).toEqual([
      "rgba",
    ]);
    material.dispose();
  }
});

it("reads exposure from the renderer on each frame and ignores materials without a live exposure", () => {
  const renderer: Renderer = new NullRenderer(),
    scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  const geometry = planeGeometry();
  const materials = (["neutral", "none"] as const).map((mode) => {
    const b = new NodeMaterialBuilder();
    b.output.color = shaderToneMapping(
      b,
      b.constant([2, 0.3, 0.04, 0.7]),
      mode,
    );
    const material = b.build();
    scene.add(new Mesh(geometry, material));
    setShaderDrawHooks(material, { frame: updateShaderToneMappingExposure });
    return material;
  });
  try {
    const list = buildRenderList(scene, []);
    const run = () => {
      const frame = beginShaderDrawUpdates(renderer, scene)!;
      for (const item of list)
        if (item.kind === "node") frame.beforeDraw(item, view, 0);
      return materials[0].getUniform("fourToneMappingExposure")[0];
    };
    expect(run()).toBe(1);
    renderer.toneMappingExposure = 0;
    expect(run()).toBe(0);
    renderer.toneMappingExposure = 2.5;
    expect(run()).toBe(2.5);
  } finally {
    for (const m of materials) {
      setShaderDrawHooks(m, null);
      m.dispose();
    }
    geometry.dispose();
  }
});
