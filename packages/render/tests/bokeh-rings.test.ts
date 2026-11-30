import { expect, it } from "vitest";
import { OrthographicCamera } from "@fourjs/scene";
import { createBokehPass } from "../src/depth-of-field.js";
import { RenderTarget } from "../src/render-target.js";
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
