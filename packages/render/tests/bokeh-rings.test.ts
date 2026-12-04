import { expect, it } from "vitest";
import { OrthographicCamera } from "@fourjs/scene";
import { createBokehPass } from "../src/depth-of-field.js";
import { validateEffectRenderPass } from "../src/effect-pass.js";
import { RenderTarget } from "../src/render-target.js";
import { Texture } from "../src/texture.js";
it("tracks target aspect and projection and validates the camera pass", () => {
  const source = new RenderTarget({ width: 12, height: 4, depthTexture: true }),
    plain = new RenderTarget({ width: 1, height: 1 }),
    camera = new OrthographicCamera();
  const o = { source, camera, focusDistance: 2 };
  try {
    const effect = createBokehPass(o).effect;
    if (effect.kind !== "graph") throw new Error();
    expect(effect.uniforms?.aspect).toBe(3);
    source.resize(4, 2);
    expect(effect.uniforms?.aspect).toBe(2);
    expect(effect.uniforms?.projection).toHaveLength(4);
    const fixed = createBokehPass({ ...o, aspect: 1 }).effect;
    if (fixed.kind !== "graph") throw new Error();
    expect(fixed.uniforms?.aspect).toBe(1);
    expect(fixed.graph).toBe(effect.graph);
    for (const x of [
      { source: plain },
      { target: source },
      { maxBlur: -1 },
      { aperture: NaN },
      { aspect: 0 },
      { aspect: Infinity },
    ])
      expect(() => createBokehPass({ ...o, ...x })).toThrow(RangeError);
  } finally {
    source.dispose();
    plain.dispose();
  }
});
it("samples an explicit red-channel depth texture instead of the attachment", () => {
  const source = new RenderTarget({ width: 4, height: 2, depthTexture: true }),
    copy = new RenderTarget({
      width: 4,
      height: 2,
      format: "rgba16float",
      depth: false,
    }),
    camera = new OrthographicCamera();
  try {
    const pass = createBokehPass({
      source,
      camera,
      focusDistance: 2,
      depthTexture: copy.colorTexture,
    });
    validateEffectRenderPass(pass);
    if (pass.effect.kind !== "graph") throw new Error();
    expect(pass.effect.sourceDepth).toBeUndefined();
    expect(pass.effect.textures?.sourceDepth).toBe(copy.colorTexture);
    // The explicit texture also stands in for a missing attachment.
    const plain = new RenderTarget({ width: 4, height: 2 });
    try {
      const standalone = createBokehPass({
        source: plain,
        camera,
        focusDistance: 2,
        depthTexture: copy.colorTexture,
      });
      validateEffectRenderPass(standalone);
    } finally {
      plain.dispose();
    }
    for (const depthTexture of [
      new Texture({ width: 1, height: 1, dimension: "cube" }),
      new Texture({ width: 1, height: 1, dimension: "3d", depth: 1 }),
    ]) {
      const rejected = createBokehPass({
        source,
        camera,
        focusDistance: 2,
        depthTexture,
      });
      expect(() => validateEffectRenderPass(rejected)).toThrow(RangeError);
    }
  } finally {
    source.dispose();
    copy.dispose();
  }
});
