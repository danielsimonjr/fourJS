import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  TemporalAntialiasingPass,
  SSAARenderPass,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { OrthographicCamera, Scene } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/temporal-aa-page.json" with { type: "json" };

const recorded = recordedPage(recording);

export async function probeTemporalAA(backend: "webgl" | "webgpu") {
  const r187 = recorded.inOrder(backend);
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const t = new RenderTarget({ width: 8, height: 8 }),
    pass = new TemporalAntialiasingPass(),
    s = new Scene();
  // The right edge is at x=4.33 pixels. At column four the r187 pattern covers
  // a subset of the jittered views. Compare with the upstream GPU rasterizer.
  const edge = 4.33;
  const g = new BufferGeometry({
    positions: new Float32Array([
      0,
      -2,
      0,
      edge,
      -2,
      0,
      edge,
      10,
      0,
      0,
      -2,
      0,
      edge,
      10,
      0,
      0,
      10,
      0,
    ]),
  });
  const m = new UnlitMaterial({ color: [1, 1, 1, 1] }),
    c = new OrthographicCamera({
      left: 0,
      right: 8,
      top: 8,
      bottom: 0,
      near: 0.1,
      far: 10,
    });
  c.position.z = 2;
  s.add(c, new Mesh(g, m));
  const frame = async (level: number) => {
    pass.render(r, s, c, t, level);
    const bytes = new Uint8Array(await r.readPixels(t));
    return [3, 4, 5].map((x) => bytes[4 * (8 * 4 + x)]);
  };
  try {
    const first = await frame(0),
      end = await frame(5),
      held = await frame(0);
    pass.reset();
    const reset = await frame(0);
    const refFirst = r187("first"),
      refEnd = r187("end");
    const history = [];
    for (const [accumulate, level] of [
      [false, 2],
      [true, 2],
      [true, 2],
      [false, 3],
      [true, 3],
      [true, 4],
      [true, 5],
    ] as const) {
      pass.accumulate = accumulate;
      history.push({
        actual: await frame(level),
        expected: r187("history"),
        count: pass.sampleCount,
      });
    }
    const spatial = new SSAARenderPass();
    const spatialFrames = [];
    try {
      for (const [level, unbiased, tiled] of [
        [0, true, false],
        [1, false, false],
        [2, false, false],
        [3, true, false],
        [4, false, false],
        [4, true, false],
        [5, true, true],
      ] as const) {
        spatial.sampleLevel = level;
        spatial.unbiased = unbiased;
        if (tiled) {
          c.setViewOffset(16, 8, 3.75, 0, 8, 8);
        }
        spatial.render(r, s, c, t);
        const actual = new Uint8Array(await r.readPixels(t)),
          // Half floats rounded to 8-bit steps, not clamped to one byte.
          oracle = r187("spatial");
        let max = 0;
        for (let i = 0; i < actual.length; i++)
          max = Math.max(max, Math.abs(actual[i] - oracle[i]));
        spatialFrames.push({
          level,
          unbiased,
          tiled,
          max,
          edge: actual[4 * (8 * 4 + 4)],
        });
      }
    } finally {
      spatial.dispose();
    }
    return {
      spatialFrames,
      history,
      first,
      end,
      held,
      reset,
      refFirst,
      refEnd,
    };
  } finally {
    pass.dispose();
    g.dispose();
    m.dispose();
    t.dispose();
    r.dispose();
  }
}
