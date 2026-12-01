import { expect, it, vi } from "vitest";
import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, setSceneFog } from "@fourjs/render";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import { GL } from "@fourjs/render-webgl";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { createXRMultiview } from "../src/webxr-multiview.js";

function setup() {
  const recording = createRecordingGl();
  const extension = {
    MAX_VIEWS_OVR: 1,
    framebufferTextureMultiviewOVR: vi.fn(),
  };
  const gl = Object.assign(recording.gl, {
    getExtension: () => extension,
    FRAMEBUFFER_COMPLETE: GL.FRAMEBUFFER_COMPLETE,
  });
  const renderer = { render: vi.fn() };
  const scene = new Scene();
  const views = [0, 1].map((i) => ({
    id: String(i),
    x: 0,
    y: 0,
    width: 16,
    height: 16,
    camera: new PerspectiveCamera(),
  }));
  const colorTexture = {},
    depthStencilTexture = {};
  const images = [0, 1].map((imageIndex) => ({
    imageIndex,
    colorTexture,
    depthStencilTexture,
  }));
  const stereo = createXRMultiview(gl);
  const run = () => stereo.render(renderer, scene, views, images, {}, 16, 16);
  return { gl, stereo, renderer, views, images, scene, run, recording };
}

it("declines drivers without two simultaneous views", () => {
  expect(createXRMultiview({})).toBeUndefined();
  expect(
    createXRMultiview({
      getExtension: () => ({ MAX_VIEWS_OVR: 1 }),
      getParameter: () => 1,
    }),
  ).toBeUndefined();
});

it("reuses a native stereo shader across frames and restores framebuffer ownership", () => {
  const { run, stereo, recording, renderer } = setup();
  expect(run()).toBe(true);
  renderer.reversedDepthBuffer = true;
  expect(run()).toBe(true);
  expect(recording.countOf("createProgram")).toBe(1);
  expect(recording.countOf("bindFramebuffer")).toBe(4);
  expect(renderer.render).toHaveBeenCalledTimes(2);
  stereo.dispose();
  expect(recording.countOf("deleteProgram")).toBe(1);
});

it("leaves invalid or incomplete outputs to the ordinary eye renderer", () => {
  for (const [field, value] of [
    ["x", 1],
    ["y", 1],
    ["width", 8],
    ["height", 8],
    ["normalized", true],
    ["layerMask", 1],
    ["clearColor", [1, 0, 0, 1]],
    ["cullingFrustum", {}],
  ]) {
    const { views, run } = setup();
    views[1][field] = value;
    expect(run(), field).toBe(false);
  }
  for (const [eye, field, value] of [
    [0, "imageIndex", null],
    [0, "imageIndex", -1],
    [0, "imageIndex", 1.5],
    [1, "imageIndex", 2],
    [0, "depthStencilTexture", null],
    [1, "depthStencilTexture", {}],
    [1, "colorTexture", {}],
  ]) {
    const { images, run } = setup();
    images[eye][field] = value;
    expect(run(), field).toBe(false);
  }
  const { gl, run, renderer } = setup();
  gl.checkFramebufferStatus = () => 0;
  expect(run()).toBe(false);
  expect(renderer.render).not.toHaveBeenCalled();
  gl.checkFramebufferStatus = () => GL.FRAMEBUFFER_COMPLETE;
  gl.createShader = () => null;
  expect(run()).toBe(false);
  expect(run()).toBe(false);
});

it("keeps eye-dependent scene content on the ordinary rendering path", () => {
  const { scene, run, renderer, views, images } = setup();
  const mesh = new Mesh(
    boxGeometry(),
    new UnlitMaterial({ transparent: true }),
  );
  scene.add(mesh);
  expect(run()).toBe(false);
  mesh.material.transparent = false;
  setSceneFog(scene, { kind: "exp2", density: 0.1, color: [1, 1, 1] });
  expect(run()).toBe(false);
  setSceneFog(scene, null);
  renderer.batching = {};
  expect(run()).toBe(false);
  renderer.batching = null;
  renderer.contextLost = true;
  expect(run()).toBe(false);
  renderer.contextLost = false;
  images.pop();
  expect(run()).toBe(false);
  views.pop();
  expect(run()).toBe(false);
});
