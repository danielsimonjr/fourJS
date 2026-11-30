import { expect, it } from "vitest";
import {
  createRgbHalftonePasses,
  RenderTarget,
  validateEffectRenderPass,
  type GraphEffect,
  type HalftoneShape,
  type HalftoneBlendMode,
  type RgbHalftoneOptions,
} from "../src/index.js";

const make = () => new RenderTarget({ width: 24, height: 16 });
function scene(): RgbHalftoneOptions {
  return { source: make(), scratch: [make(), make()] };
}

it("validates each screen shape and blending graph, retaining cached separation kernels", () => {
  const o = scene(),
    allShapes: HalftoneShape[] = [
      "dot",
      "ellipse",
      "line",
      "square",
      "diamond",
    ],
    allModes: HalftoneBlendMode[] = [
      "linear",
      "multiply",
      "add",
      "lighter",
      "darker",
    ];
  for (const [i, shape] of allShapes.entries()) {
    const passes = createRgbHalftonePasses({
      ...o,
      shape,
      blendMode: allModes[i],
      greyscale: i === 0,
    });
    expect(passes.map((p) => p.target)).toEqual([...o.scratch, null]);
    for (const p of passes) validateEffectRenderPass(p);
  }
  const regular = createRgbHalftonePasses(o),
    alt = createRgbHalftonePasses({
      ...o,
      target: o.scratch[0],
      blendMode: "multiply",
    });
  expect((regular[0].effect as GraphEffect).graph).toBe(
    (alt[0].effect as GraphEffect).graph,
  );
  expect((regular[1].effect as GraphEffect).textures!.previous).toBe(
    o.scratch[0].colorTexture,
  );
  expect((regular[2].effect as GraphEffect).textures!.previous).toBe(
    o.scratch[1].colorTexture,
  );
  o.source.resize(48, 32);
  for (const pass of regular)
    expect((pass.effect as GraphEffect).uniforms!.size).toEqual([48, 32]);
  expect(createRgbHalftonePasses({ ...o, disabled: true })[0].effect).toEqual({
    kind: "copy",
  });
});
it("reports feedback, incompatible scratch attachments and invalid screen controls", () => {
  const o = scene(),
    [a, b] = o.scratch;
  const bad: Partial<RgbHalftoneOptions>[] = [
    { target: o.source },
    { scratch: [o.source, b] },
    { scratch: [a, o.source] },
    { scratch: [a, a] },
    { target: b },
    { scratch: [a, new RenderTarget({ width: 27, height: 16 })] },
    { scratch: [a, new RenderTarget({ width: 24, height: 12 })] },
    {
      scratch: [
        a,
        new RenderTarget({ width: 24, height: 16, colorSpace: "srgb" }),
      ],
    },
    { radius: 0 },
    { radius: NaN },
    { rotations: [0, Infinity, 0] },
    { scatter: -1 },
    { scatter: 2 },
    { blending: -1 },
    { blending: 2 },
  ];
  for (const x of bad)
    expect(() => createRgbHalftonePasses({ ...o, ...x })).toThrow(RangeError);
});
