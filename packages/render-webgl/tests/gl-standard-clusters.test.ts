import { expect, it, vi } from "vitest";
import { createSceneLights } from "@fourjs/render";
import {
  PerspectiveCamera,
  PointLight,
  createFullscreenViewport,
} from "@fourjs/scene";
import { registerGlStandardLightClusters } from "../src/gl-standard-clusters.js";
import { glClusters } from "../src/gl-cluster-registry.js";
const loop = "for (int i = 0; i < punctualCount;";
import type { WebglContext } from "../src/gl-program.js";

it("binds and releases the bounded uniform block and clears previously active lists", () => {
  const api = {
    createBuffer: vi.fn(() => ({})),
    getParameter: () => 256,
    bufferData: vi.fn(),
    bindBuffer: vi.fn(),
    bindBufferBase: vi.fn(),
    getUniformBlockIndex: () => 3,
    uniformBlockBinding: vi.fn(),
    deleteBuffer: vi.fn(),
  };
  const gl = api as unknown as WebglContext,
    lights = createSceneLights(),
    view = createFullscreenViewport(new PerspectiveCamera());
  registerGlStandardLightClusters({ columns: 1, rows: 1, slices: 1 });
  const pipeline = glClusters!;
  expect(pipeline.shader(gl, loop)).toContain("clusterList(vWorldPosition)");
  pipeline.bind(gl, {});
  expect(api.uniformBlockBinding).toHaveBeenCalledWith({}, 3, 2);
  pipeline.upload(gl, lights, view);
  pipeline.upload(gl, lights, view);
  lights.clustered = [new PointLight()];
  pipeline.upload(gl, lights, view);
  lights.clustered = [];
  pipeline.upload(gl, lights, view);
  expect(api.bufferData).toHaveBeenCalledTimes(3);
  lights.clustered = Array.from({ length: 8 }, () => new PointLight());
  expect(() => pipeline.upload(gl, lights, view)).toThrow("uniform block");
  pipeline.release(gl, true);
  expect(api.deleteBuffer).not.toHaveBeenCalled();
  pipeline.upload(gl, createSceneLights(), view);
  pipeline.release(gl);
  pipeline.release(gl);
  expect(api.deleteBuffer).toHaveBeenCalledTimes(1);
  expect(() =>
    pipeline.shader(
      { ...api, createBuffer: () => null } as unknown as WebglContext,
      loop,
    ),
  ).toThrow("allocate");
});
