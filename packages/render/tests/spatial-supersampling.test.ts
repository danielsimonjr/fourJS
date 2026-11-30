import { PerspectiveCamera, Scene } from "@fourjs/scene";
import { PerspectiveCamera as ReferenceCamera, MathUtils } from "three";
import { expect, it } from "vitest";
import {
  SSAARenderPass,
  RenderTarget,
  type EffectRenderPass,
} from "../src/index.js";

it("composes unbiased subpixel offsets with a tiled projection and restores it after failure", () => {
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      near: 0.1,
      far: 100,
    }),
    ref = new ReferenceCamera(60, 2, 0.1, 100);
  const scene = new Scene(),
    pass = new SSAARenderPass(),
    target = new RenderTarget({ width: 12, height: 8 });
  camera.setViewOffset(32, 16, 4, 3, 8, 6);
  ref.fov = MathUtils.radToDeg(camera.fieldOfView);
  const before = camera.projectionMatrix.clone(),
    inverse = camera.inverseProjectionMatrix.clone(),
    view = { ...camera.view };
  const captures: RenderTarget[] = [],
    effects: EffectRenderPass[] = [];
  let fail = false;
  const renderer = {
    render(
      _scene: unknown,
      _views: unknown,
      _alpha: unknown,
      surface?: RenderTarget | null,
    ) {
      captures.push(surface!);
      if (fail) throw Error("failed capture");
      if (pass.sampleLevel === 1) {
        const sign = captures.length % 2 === 1 ? 1 : -1;
        ref.setViewOffset(32, 16, 4 + sign / 4, 3 + sign / 4, 8, 6);
        for (let i = 0; i < 16; i++)
          expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
            ref.projectionMatrix.elements[i],
            6,
          );
      }
    },
    renderEffect(effect: EffectRenderPass) {
      effects.push(effect);
    },
  };
  pass.sampleLevel = 1;
  pass.render(renderer, scene, camera, target);
  expect(captures).toHaveLength(2);
  expect(effects[1].effect).toMatchObject({
    uniforms: { weight: 0.5 + 0.25 / 32 },
  });
  pass.unbiased = false;
  pass.render(renderer, scene, camera, target);
  expect(captures).toHaveLength(4);
  expect(effects[3].effect).toMatchObject({ uniforms: { weight: 0.5 } });
  fail = true;
  expect(() => pass.render(renderer, scene, camera, target)).toThrow(
    "failed capture",
  );
  expect(camera.view).toEqual(view);
  expect(camera.projectionMatrix.elements).toEqual(before.elements);
  expect(camera.inverseProjectionMatrix.elements).toEqual(inverse.elements);
  fail = false;
  pass.sampleLevel = 0;
  target.resize(12, 4);
  pass.render(renderer, scene, camera, target);
  expect(captures[0].disposed).toBe(true);
  target.resize(4, 4);
  pass.render(renderer, scene, camera, target);
  const old = captures.at(-1)!;
  pass.render({ ...renderer }, scene, camera, target);
  expect(old.disposed).toBe(true);
  pass.sampleLevel = NaN;
  expect(() => pass.render(renderer, scene, camera, target)).toThrow(
    RangeError,
  );
  pass.dispose();
  expect(() => pass.render(renderer, scene, camera, target)).toThrow(/live/);
  target.dispose();
  expect(() =>
    new SSAARenderPass().render(renderer, scene, camera, target),
  ).toThrow(/live/);
});
