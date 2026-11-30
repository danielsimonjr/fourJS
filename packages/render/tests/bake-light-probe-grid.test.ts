import { LightProbeGrid, Scene } from "@fourjs/scene";
import { describe, it, expect, vi } from "vitest";
import {
  bakeLightProbeGrid,
  NullRenderer,
  type RenderTarget,
} from "../src/index.js";

function capture(read: (target: RenderTarget) => Promise<ArrayBuffer>) {
  const renderer = new NullRenderer();
  Object.defineProperty(renderer, "capabilities", {
    value: { ...renderer.capabilities, backend: "webgl2", maxTextureSize: 128 },
  });
  return Object.assign(renderer, { render: vi.fn(), readPixels: read });
}
describe("light probe baking", () => {
  it("captures HDR direct light and reuses the completed previous pass on each bounce", async () => {
    const g = new LightProbeGrid(2, 1, 1),
      scene = new Scene();
    const visibility: boolean[] = [],
      previous: number[] = [];
    const renderer = capture((target) => {
      expect(target.format).toBe("rgba16float");
      const color = g.visible ? 4 : 2;
      visibility.push(g.visible);
      previous.push(g.coefficients[0]);
      return Promise.resolve(
        new Float32Array(target.width * target.height * 4).fill(color).buffer,
      );
    });
    await bakeLightProbeGrid(renderer, scene, g, {
      bounces: 1,
      cubemapSize: 2,
    });
    expect(visibility).toEqual([false, false, true, true]);
    expect(previous.slice(0, 2)).toEqual([0, 0]);
    expect(previous[2]).toBeCloseTo(2 * Math.sqrt(4 * Math.PI), 4);
    expect(previous[3]).toBe(previous[2]);
    expect(g.coefficients[27]).toBeCloseTo(4 * Math.sqrt(4 * Math.PI), 4);
  });
  it("validates ranges, preserves unselected cells and keeps the last completed pass after readback failure", async () => {
    const g = new LightProbeGrid(2, 1, 1),
      scene = new Scene(),
      renderer = capture((target) =>
        Promise.resolve(
          new Float32Array(target.width * target.height * 4).fill(1).buffer,
        ),
      );
    g.coefficients.fill(3);
    await bakeLightProbeGrid(renderer, scene, g, { start: 2, count: 0 });
    for (const options of [
      { start: 0.5 },
      { count: 0.5 },
      { start: -1 },
      { count: -1 },
      { count: 3 },
      { bounces: 0.5 },
      { bounces: -1 },
      { start: 1, bounces: 1 },
    ])
      await expect(
        bakeLightProbeGrid(renderer, scene, g, options),
      ).rejects.toThrow(RangeError);
    await bakeLightProbeGrid(renderer, scene, g, { start: 1 });
    expect(g.coefficients[0]).toBe(3);
    expect(g.coefficients[27]).toBeCloseTo(Math.sqrt(4 * Math.PI), 4);
    const before = g.coefficients.slice();
    let calls = 0;
    const broken = capture((target) => {
      if (++calls === 2) return Promise.reject(new Error("readback failed"));
      return Promise.resolve(
        new Float32Array(target.width * target.height * 4).buffer,
      );
    });
    const pending = bakeLightProbeGrid(broken, scene, g);
    expect(g.visible).toBe(true);
    await expect(bakeLightProbeGrid(broken, scene, g)).rejects.toThrow(
      /in progress/,
    );
    await expect(pending).rejects.toThrow(/readback failed/);
    expect(g.coefficients).toEqual(before);
    await bakeLightProbeGrid(renderer, scene, g);
  });
});
