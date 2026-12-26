import { expect, it } from "vitest";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  RenderTarget,
  TemporalAntialiasingPass,
  type EffectRenderPass,
} from "../src/index.js";

it("restores tiled perspective projection on failure, resumes successful samples, and releases only owned targets", () => {
  const camera = new PerspectiveCamera({ filmOffset: 0.4 }),
    scene = new Scene(),
    pass = new TemporalAntialiasingPass(),
    target = new RenderTarget({ width: 6, height: 4 });
  camera.setViewOffset(16, 10, 2, 4, 6, 4);
  const view = { ...camera.view },
    p = camera.projectionMatrix.clone(),
    inv = camera.inverseProjectionMatrix.clone();
  const captures: RenderTarget[] = [],
    effects: EffectRenderPass[] = [];
  let fail = true;
  const renderer = {
    render(
      _scene: unknown,
      _views: unknown,
      _interpolation: unknown,
      t?: RenderTarget | null,
    ) {
      captures.push(t!);
      if (fail && captures.length === 2) {
        expect(camera.projectionMatrix.elements).not.toEqual(p.elements);
        throw Error("capture failed");
      }
    },
    renderEffect(effect: EffectRenderPass) {
      effects.push(effect);
    },
  };
  const frame = (level = 0) =>
    pass.render(renderer, scene, camera, target, level);
  expect(() => frame()).toThrow("capture failed");
  expect(camera.view).toEqual(view);
  expect(camera.projectionMatrix.elements).toEqual(p.elements);
  expect(camera.inverseProjectionMatrix.elements).toEqual(inv.elements);
  expect(pass.sampleCount).toBe(0);
  fail = false;
  for (const level of [NaN, -1, 6])
    expect(() => frame(level)).toThrow(RangeError);
  frame(2);
  expect(pass.sampleCount).toBe(4);
  frame(5);
  expect(pass.sampleCount).toBe(32);
  const draws = captures.length;
  frame();
  expect(captures.length).toBe(draws);
  expect(effects.at(-1)?.effect.kind).toBe("copy");
  pass.accumulate = false;
  frame(1);
  expect(pass.sampleCount).toBe(0);
  pass.accumulate = true;
  pass.reset();
  frame();
  expect(pass.sampleCount).toBe(1);
  const original = captures[0];
  target.resize(6, 7);
  frame();
  expect(original.disposed).toBe(true);
  target.resize(4, 7);
  frame();
  const resized = captures.at(-1)!;
  pass.render({ ...renderer }, scene, camera, target);
  expect(resized.disposed).toBe(true);
  pass.dispose();
  pass.dispose();
  expect(target.disposed).toBe(false);
  expect(() => frame()).toThrow(/live/);
  target.dispose();
  expect(() =>
    new TemporalAntialiasingPass().render(renderer, scene, camera, target),
  ).toThrow(/live/);
});

it("samples the same camera tile in the spatial hold and temporal accumulation at level five", () => {
  const camera = new PerspectiveCamera();
  camera.setViewOffset(32, 16, 4, 3, 8, 6);
  const target = new RenderTarget({ width: 12, height: 8 });
  const pass = new TemporalAntialiasingPass();
  const samples: number[][] = [];
  try {
    pass.render(
      {
        render() {
          samples.push(Array.from(camera.projectionMatrix.elements));
        },
        renderEffect() {},
      },
      new Scene(),
      camera,
      target,
      5,
    );
    expect(samples).toHaveLength(64);
    expect(samples.slice(32)).toEqual(samples.slice(0, 32));
  } finally {
    pass.dispose();
    target.dispose();
  }
});
