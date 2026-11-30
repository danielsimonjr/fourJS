import { expect, it } from "vitest";
import {
  createVignetteEffect,
  createMirrorEffect,
  createKaleidoscopeEffect,
} from "../src/screen-symmetry.js";
it("shares shader graphs and retains independent parameters", () => {
  for (const [defaultEffect, other] of [
    [createMirrorEffect(), createMirrorEffect("bottom")],
    [createVignetteEffect(), createVignetteEffect(0, 2)],
    [createKaleidoscopeEffect(), createKaleidoscopeEffect(2.5, -1)],
  ]) {
    expect(defaultEffect.graph).toBe(other.graph);
    expect(defaultEffect.uniforms).not.toEqual(other.uniforms);
  }
  expect(createMirrorEffect().uniforms).toEqual({ direction: [1, 0] });
  expect(createVignetteEffect().uniforms).toEqual({ offset: 1, darkness: 1 });
});
it("rejects invalid coordinates and uniforms", () => {
  for (const effect of [
    () => createMirrorEffect("__proto__" as "left"),
    () => createVignetteEffect(Infinity),
    () => createVignetteEffect(1, NaN),
    () => createKaleidoscopeEffect(0),
    () => createKaleidoscopeEffect(Infinity),
    () => createKaleidoscopeEffect(6, NaN),
  ])
    expect(effect).toThrow(RangeError);
});
