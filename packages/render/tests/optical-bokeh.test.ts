import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  createBokehDepthPass,
  createOpticalBokehPass,
  type OpticalBokehOptions,
} from "../src/optical-bokeh.js";
import { validateEffectRenderPass } from "../src/effect-pass.js";
import { RenderTarget } from "../src/render-target.js";
it("builds manual, autofocus, physical and maximum-size aperture variants within native graph limits", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    camera = new PerspectiveCamera(),
    o = { source, camera };
  try {
    for (const custom of [
      {},
      { focusPoint: null, manualFocusFalloff: true },
      {
        rings: 4,
        samples: 4,
        depthBlur: true,
        vignetting: true,
        showFocus: true,
        pentagon: true,
      },
      {
        rings: 4,
        samples: 4,
        depthBlur: true,
        vignetting: true,
        showFocus: true,
      },
    ]) {
      const pass = createOpticalBokehPass({ ...o, ...custom });
      validateEffectRenderPass(pass);
      const effect = pass.effect;
      if (effect.kind !== "graph") throw new Error();
      expect(effect.graph.nodes.length).toBeLessThanOrEqual(1024);
      expect(effect.uniforms?.texel).toEqual([1 / 16, 1 / 8]);
      expect(effect.uniforms?.projection).toHaveLength(4);
      const repeated = createOpticalBokehPass({ ...o, ...custom }).effect;
      if (repeated.kind !== "graph") throw new Error();
      expect(repeated.graph).toBe(effect.graph);
    }
    for (let rings = 1; rings <= 8; rings++) {
      const samples = Math.floor(80 / (rings * (rings + 1)));
      for (const pentagon of [false, true])
        validateEffectRenderPass(
          createOpticalBokehPass({
            ...o,
            rings,
            samples,
            pentagon,
            depthBlur: true,
            vignetting: true,
            showFocus: true,
          }),
        );
    }
    for (const [near, far] of [
      [1, 1000],
      [2, 5],
    ])
      validateEffectRenderPass(createBokehDepthPass(source, camera, near, far));
  } finally {
    source.dispose();
  }
});
it("rejects unsupported buffers, sample counts, and invalid optical settings", () => {
  const source = new RenderTarget({ width: 1, height: 1, depthTexture: true }),
    plain = new RenderTarget({ width: 1, height: 1 }),
    camera = new PerspectiveCamera();
  try {
    for (const o of [
      { source: plain },
      { target: source },
      { rings: 0 },
      { rings: 1.1 },
      { samples: 0 },
      { samples: 1.5 },
      { rings: 5, samples: 4 },
      { fStop: 0 },
      { focalLength: Infinity },
      { maxBlur: -1 },
      { fringe: Infinity },
      { focusPoint: [NaN, 0] },
    ] satisfies Partial<OpticalBokehOptions>[])
      expect(() => createOpticalBokehPass({ source, camera, ...o })).toThrow(
        RangeError,
      );
    for (const [n, f] of [
      [2, 1],
      [NaN, 2],
      [1, Infinity],
    ])
      expect(() => createBokehDepthPass(source, camera, n, f)).toThrow(
        RangeError,
      );
    expect(() => createBokehDepthPass(plain, camera)).toThrow(RangeError);
    expect(() => createBokehDepthPass(source, camera, 1, 2, source)).toThrow(
      RangeError,
    );
  } finally {
    source.dispose();
    plain.dispose();
  }
});
