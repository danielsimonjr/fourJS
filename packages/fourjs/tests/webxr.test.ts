import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { Scene } from "@fourjs/scene";
import { Matrix4 } from "@fourjs/math";
import { afterEach, expect, it, vi } from "vitest";
import {
  createRecordingGl,
  RecordingCanvas,
} from "../../../tests/integration/helpers/recording-gl.js";
import {
  startWebXRPresentation,
  type WebXRSession,
  type WebXRFrame,
  type WebXRView,
  type WebXRLayer,
} from "../src/webxr.js";

class Session implements WebXRSession {
  readonly space = {};
  readonly renderState = { depthNear: 0.1, depthFar: 30 };
  readonly requestReferenceSpace = vi.fn(() => Promise.resolve(this.space));
  readonly updateRenderState = vi.fn();
  readonly listeners = new Set<() => void>();
  readonly callbacks = new Map<
    number,
    (time: number, frame: WebXRFrame) => void
  >();
  private handle = 0;
  requestAnimationFrame(
    callback: (time: number, frame: WebXRFrame) => void,
  ): number {
    this.callbacks.set(++this.handle, callback);
    return this.handle;
  }
  cancelAnimationFrame(handle: number): void {
    this.callbacks.delete(handle);
  }
  addEventListener(_event: "end", listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_event: "end", listener: () => void): void {
    this.listeners.delete(listener);
  }
  readonly end = vi.fn(() => {
    for (const listener of this.listeners) listener();
    return Promise.resolve();
  });
  frame(views: readonly WebXRView[] | null): void {
    const frame: WebXRFrame = {
      getViewerPose: (space) => {
        expect(space).toBe(this.space);
        return views === null ? null : { views };
      },
    };
    for (const [handle, callback] of [...this.callbacks]) {
      this.callbacks.delete(handle);
      callback(1000, frame);
    }
  }
}

function eye(which: "left" | "right"): WebXRView {
  const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 0.1, 30);
  projection.elements[8] = which === "left" ? 0.05 : -0.05;
  return {
    eye: which,
    projectionMatrix: new Float32Array(projection.elements),
    transform: {
      position: { x: which === "left" ? -0.03 : 0.03, y: 1.5, z: 2 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}

async function harness() {
  const session = new Session(),
    recorder = createRecordingGl();
  const compatible = vi.fn(async () => {});
  recorder.gl.makeXRCompatible = compatible;
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas: new RecordingCanvas(recorder.gl) });
  const scene = new Scene();
  const mesh = new Mesh(boxGeometry(), new UnlitMaterial());
  scene.add(mesh);
  const left = eye("left"),
    right = eye("right");
  const layer: WebXRLayer = {
    framebuffer: {},
    framebufferWidth: 800,
    framebufferHeight: 400,
    getViewport: (view) => ({
      x: view.eye === "left" ? 0 : 400,
      y: 0,
      width: 400,
      height: 400,
    }),
  };
  return {
    session,
    recorder,
    renderer,
    compatible,
    scene,
    mesh,
    layer,
    left,
    right,
  };
}
afterEach(() => vi.unstubAllGlobals());

it("draws both compositor views into the borrowed framebuffer, with independent asymmetric native cameras", async () => {
  const h = await harness();
  const host = vi.fn(
    class {
      constructor(session: WebXRSession, gl: object) {
        expect(session).toBe(h.session);
        expect(gl).toBe(h.recorder.gl);
        return h.layer;
      }
    },
  );
  vi.stubGlobal("XRWebGLLayer", host);
  const callback = vi.fn(() => h.mesh.transform.position.set(0, 1.5, -1));
  const presentation = await startWebXRPresentation({
    ...h,
    onFrame: callback,
  });
  expect(h.compatible).toHaveBeenCalledOnce();
  expect(h.session.requestReferenceSpace).toHaveBeenCalledWith("local");
  expect(h.session.updateRenderState).toHaveBeenCalledWith({
    baseLayer: h.layer,
  });
  expect(presentation.referenceSpace).toBe(h.session.space);
  await expect(startWebXRPresentation(h)).rejects.toThrow(/already/);
  h.recorder.reset();
  h.session.frame([h.left, h.right]);
  expect(callback).toHaveBeenCalledOnce();
  expect(h.recorder.callsOf("bindFramebuffer").map((c) => c.args[1])).toEqual([
    h.layer.framebuffer,
    null,
  ]);
  expect(h.recorder.callsOf("viewport").map((c) => c.args)).toEqual([
    [0, 0, 400, 400],
    [400, 0, 400, 400],
  ]);
  expect(h.recorder.countOf("drawElements")).toBe(2);
  const [a, b] = presentation.views;
  expect(a.camera.viewMatrix.elements[12]).toBeCloseTo(0.03);
  expect(b.camera.viewMatrix.elements[12]).toBeCloseTo(-0.03);
  expect(a.camera.projectionMatrix.elements[8]).toBeCloseTo(0.05);
  expect(b.camera.projectionMatrix.elements[8]).toBeCloseTo(-0.05);
  expect(
    new Matrix4()
      .copy(a.camera.inverseProjectionMatrix)
      .multiply(a.camera.projectionMatrix).elements[0],
  ).toBeCloseTo(1);
  h.session.frame(null);
  expect(presentation.views).toHaveLength(0);
  expect(callback).toHaveBeenCalledOnce();
  h.session.frame([h.left]);
  expect(presentation.views[0].camera).toBe(a.camera);
  expect(presentation.views).toHaveLength(1);
  await Promise.all([presentation.end(), presentation.end()]);
  expect(presentation.active).toBe(false);
  expect(h.session.end).toHaveBeenCalledOnce();
  expect(h.session.callbacks.size).toBe(0);
  expect(h.session.listeners.size).toBe(0);
  expect(h.recorder.countOf("deleteFramebuffer")).toBe(0);
});

it("honors an external end, an inline drawing buffer, and missing eye viewports", async () => {
  const h = await harness();
  const layer = {
    ...h.layer,
    framebuffer: null,
    getViewport: (eye: WebXRView) =>
      eye.eye === "right" ? null : h.layer.getViewport(eye),
  };
  const p = await startWebXRPresentation({
    ...h,
    referenceSpace: h.session.space,
    createLayer: () => layer,
  });
  h.recorder.reset();
  h.session.frame([h.left, h.right]);
  expect(h.session.requestReferenceSpace).not.toHaveBeenCalled();
  expect(p.views).toHaveLength(1);
  expect(h.recorder.countOf("bindFramebuffer")).toBe(0);
  await h.session.end();
  expect(p.active).toBe(false);
  expect(h.session.callbacks.size).toBe(0);
});

it("cleans up after a setup error and after a frame callback fails", async () => {
  const h = await harness();
  vi.stubGlobal("XRWebGLLayer", undefined);
  await expect(startWebXRPresentation(h)).rejects.toThrow(/XRWebGLLayer/);
  expect(h.session.end).toHaveBeenCalledOnce();
  expect(h.session.listeners.size).toBe(0);
  const session = new Session();
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    onFrame: () => {
      throw new Error("frame failure");
    },
  });
  expect(() => session.frame([h.left])).toThrow("frame failure");
  expect(p.active).toBe(false);
  expect(session.end).toHaveBeenCalledOnce();
});

it("exposes unsupported WebGL contexts and avoids scheduling on a session ended during setup", async () => {
  const h = await harness();
  delete h.recorder.gl.makeXRCompatible;
  await expect(startWebXRPresentation(h)).rejects.toThrow(/makeXRCompatible/);
  const session = new Session();
  h.recorder.gl.makeXRCompatible = async () => {
    await session.end();
  };
  await expect(startWebXRPresentation({ ...h, session })).rejects.toThrow(
    /ended during/,
  );
  expect(session.callbacks.size).toBe(0);
});

it("preserves the original failure when session shutdown also fails", async () => {
  const h = await harness();
  h.session.updateRenderState.mockRejectedValueOnce(
    new Error("layer rejected"),
  );
  h.session.end.mockRejectedValueOnce(new Error("already closing"));
  await expect(
    startWebXRPresentation({ ...h, createLayer: () => h.layer }),
  ).rejects.toThrow("layer rejected");
  expect(h.session.callbacks.size).toBe(0);
  expect(h.session.listeners.size).toBe(0);
});
