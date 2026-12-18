import type { WebXRDepth } from "../src/webxr-depth.js";
import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { Group, Scene } from "@fourjs/scene";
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
  expect(session.requestReferenceSpace).not.toHaveBeenCalled();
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

it.each(["luminance-alpha", "unsigned-short", "float32"] as const)(
  "samples %s depth separately for each eye using the runtime UV transform and meter scale",
  async (format) => {
    const h = await harness();
    const session = Object.assign(h.session, {
      enabledFeatures: ["depth-sensing"],
      depthUsage: "cpu-optimized" as const,
      depthDataFormat: format,
      depthActive: true,
    });
    const matrix = new Float32Array(new Matrix4().elements);
    matrix[5] = -1;
    matrix[12] = 0.25;
    matrix[13] = 1;
    const a =
      format === "float32"
        ? new Float32Array([0, 2.5, 7.25, 8.5])
        : new Uint16Array([0, 257, 0x1234, 2048]);
    const b =
      format === "float32"
        ? new Float32Array([8, 9, 10, 11])
        : new Uint16Array([8, 9, 10, 11]);
    let old: WebXRDepth | null = null;
    let count = 0;
    const perEye: number[][] = [];
    const frame: WebXRFrame = {
      getViewerPose: () => ({ views: [h.left, h.right] }),
      getDepthInformation: (view) => ({
        data: (view === h.left ? a : b).buffer,
        width: 2,
        height: 2,
        rawValueToMeters: 0.01,
        normDepthBufferFromNormView: { matrix },
      }),
    };
    const p = await startWebXRPresentation({
      ...h,
      session,
      createLayer: () => h.layer,
      onFrame: (_time, _frame, views) => {
        expect(views.map((v) => v.eye)).toEqual(["left", "right"]);
        expect(views.map((v) => v.cameraIndex)).toEqual([0, 1]);
        if (count++) {
          expect(views.map((v) => v.depth)).toEqual([null, null]);
          return;
        }
        for (const view of views) {
          const d = view.depth;
          if (d?.usage !== "cpu-optimized") throw new Error("missing depth");
          expect(d.format).toBe(format);
          expect(d.width).toBe(2);
          expect(d.normDepthBufferFromNormView.elements[5]).toBe(-1);
          perEye.push([
            d.sampleMeters(0, 1),
            d.sampleMeters(0, 0),
            d.sampleMeters(1, 0.9),
            d.sampleMeters(0.75, 0.1),
          ]);
          expect(() => d.sampleMeters(-0.1, 0)).toThrow(RangeError);
          expect(() => d.sampleMeters(0.5, NaN)).toThrow(RangeError);
          old = d;
        }
      },
    });
    const tick = () => {
      const [id, callback] = [...session.callbacks][0];
      session.callbacks.delete(id);
      callback(1, frame);
    };
    tick();
    expect(perEye).toEqual(
      [a, b].map((data) =>
        [data[0], data[2], data[1], data[3]].map((v) => v * 0.01),
      ),
    );
    const expired = old as WebXRDepth | null;
    if (expired?.usage !== "cpu-optimized") throw new Error("no depth");
    expect(() => expired.sampleMeters(0.5, 0.5)).toThrow(
      "during its presentation frame",
    );
    expect(p.views.every((v) => v.depth === null)).toBe(true);
    session.depthActive = false;
    tick();
    await p.end();
    h.renderer.dispose();
  },
);

it("borrows WebGL depth textures and array slices per eye only for an active XR frame", async () => {
  const h = await harness(),
    textures = [{}, {}],
    matrix = new Float32Array(new Matrix4().elements);
  const session = Object.assign(h.session, {
    enabledFeatures: ["depth-sensing"],
    depthUsage: "gpu-optimized" as const,
    depthDataFormat: "unsigned-short" as const,
  });
  const getDepth = vi.fn((v: WebXRView) => ({
    width: 4,
    height: 3,
    rawValueToMeters: 0.001,
    normDepthBufferFromNormView: { matrix },
    texture: textures[v === h.left ? 0 : 1],
    textureType: v === h.left ? "texture" : "texture-array",
    imageIndex: v === h.left ? null : 1,
  }));
  const binding = vi.fn(
    class {
      getDepthInformation = getDepth;
    },
  );
  vi.stubGlobal("XRWebGLBinding", binding);
  let old: WebXRDepth | null = null;
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    onFrame: (_t, _f, views) => {
      for (const v of views) {
        const iEye = v.eye === "left" ? 0 : 1;
        const d = v.depth;
        if (d?.usage !== "gpu-optimized") throw new Error("missing texture");
        expect(d.texture).toBe(textures[iEye]);
        expect(d.imageIndex).toBe(iEye === 0 ? null : 1);
        expect(d.textureType).toBe(iEye === 0 ? "texture" : "texture-array");
        old = d;
      }
    },
  });
  session.frame([h.left, h.right]);
  session.frame([h.right]);
  expect(binding).toHaveBeenCalledOnce();
  expect(binding).toHaveBeenCalledWith(session, h.recorder.gl);
  expect(getDepth.mock.calls.map(([view]) => view.eye)).toEqual([
    "left",
    "right",
    "right",
  ]);
  const expired = old as WebXRDepth | null;
  if (expired?.usage !== "gpu-optimized") throw new Error("no texture");
  expect(() => expired.texture).toThrow("during its presentation frame");
  await p.end();
  h.renderer.dispose();
});

it("creates native anchors from environmental hits and rigid poses, and tracks them through reference-space reset and pose loss", async () => {
  const h = await harness(),
    referenceSpace = new EventTarget(),
    inputSpace = {};
  const hitAnchor = { anchorSpace: {}, delete: vi.fn() },
    poseAnchor = { anchorSpace: {}, delete: vi.fn() };
  const hitSource = { cancel: vi.fn() },
    hit = {
      getPose: () => ({
        transform: { matrix: new Float32Array(new Matrix4().elements) },
      }),
      createAnchor: vi.fn(() => Promise.resolve(hitAnchor)),
    };
  const session = Object.assign(h.session, {
    requestHitTestSource: vi.fn(() => Promise.resolve(hitSource)),
  });
  const rigid = vi.fn(
    class {
      constructor(
        readonly position: WebXRView["transform"]["position"],
        readonly orientation: WebXRView["transform"]["orientation"],
      ) {}
    },
  );
  vi.stubGlobal("XRRigidTransform", rigid);
  const p = await startWebXRPresentation({
    ...h,
    session,
    referenceSpace,
    createLayer: () => h.layer,
  });
  const handle = await p.requestHitTest({ space: referenceSpace });
  const tracked = new Set([hitAnchor, poseAnchor]);
  let hits = true,
    trackedPose = true,
    x = 4;
  const create = vi.fn(() => Promise.resolve(poseAnchor));
  const frame: WebXRFrame = {
    getViewerPose: () => null,
    trackedAnchors: tracked,
    createAnchor: create,
    getHitTestResults: () => (hits ? [hit] : []),
    getPose: (space, base) => {
      expect(base).toBe(referenceSpace);
      if (!trackedPose) return null;
      return {
        transform: {
          position: { x, y: space === hitAnchor.anchorSpace ? 1 : 2, z: 3 },
          orientation: { x: 0, y: 1, z: 0, w: 0 },
        },
      };
    },
  };
  const tick = () => {
    const [id, callback] = [...session.callbacks][0];
    session.callbacks.delete(id);
    callback(1, frame);
  };
  tick();
  const result = handle.results[0],
    a = await p.createAnchor({ hit: result });
  const original = {
    position: { x: 1, y: 2, z: 3 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  };
  const b = await p.createAnchor({ frame, pose: original, space: inputSpace });
  expect(hit.createAnchor).toHaveBeenCalledOnce();
  expect(rigid).toHaveBeenCalledWith(original.position, original.orientation);
  expect(create).toHaveBeenCalledWith(rigid.mock.instances[0], inputSpace);
  expect(a.node.visible).toBe(false);
  h.scene.add(a.node, b.node);
  const marker = new Group();
  a.node.add(marker);
  tick();
  expect(a.node.visible).toBe(true);
  expect(a.node.transform.position.toArray()).toEqual([4, 1, 3]);
  expect(b.node.transform.position.toArray()).toEqual([4, 2, 3]);
  expect(a.node.transform.rotation.toArray()).toEqual([0, 1, 0, 0]);
  hits = false;
  tracked.delete(hitAnchor);
  tick();
  expect(a.node.visible).toBe(false);
  expect(b.node.visible).toBe(true);
  await expect(p.createAnchor({ hit: result })).rejects.toThrow("current hit");
  referenceSpace.dispatchEvent(new Event("reset"));
  expect(b.node.visible).toBe(false);
  tracked.add(hitAnchor);
  x = -2;
  tick();
  expect(a.node.visible).toBe(true);
  expect(a.node.transform.position.x).toBe(-2);
  expect(marker.parent).toBe(a.node);
  trackedPose = false;
  tick();
  expect(a.node.visible).toBe(false);
  expect(b.node.visible).toBe(false);
  a.delete();
  a.delete();
  expect(a.active).toBe(false);
  expect(a.node.parent).toBeNull();
  expect(hitAnchor.delete).toHaveBeenCalledOnce();
  await session.end();
  expect(b.node.parent).toBeNull();
  expect(b.active).toBe(false);
  expect(poseAnchor.delete).toHaveBeenCalledOnce();
  await expect(p.createAnchor({ frame, pose: original })).rejects.toThrow(
    "ended",
  );
  h.renderer.dispose();
});

it("reports unsupported anchors and deletes a native anchor delivered after XR shutdown", async () => {
  const h = await harness(),
    anchor = { anchorSpace: {}, delete: vi.fn() };
  const p = await startWebXRPresentation({ ...h, createLayer: () => h.layer });
  const pose = eye("left").transform;
  const frame: WebXRFrame = { getViewerPose: () => null };
  await expect(p.createAnchor({ frame, pose })).rejects.toThrow(
    "does not support",
  );
  let resolve!: (v: typeof anchor) => void;
  frame.createAnchor = (transform, space) => {
    expect(transform).toBe(pose);
    expect(space).toBe(h.session.space);
    return new Promise((r) => {
      resolve = r;
    });
  };
  const request = p.createAnchor({ frame, pose });
  await p.end();
  resolve(anchor);
  await expect(request).rejects.toThrow("ended while creating");
  expect(anchor.delete).toHaveBeenCalledOnce();
});

it("rejects other sessions' frames, unsupported hit anchors and releases all nodes after a native delete fails", async () => {
  const h = await harness(),
    referenceSpace = new EventTarget(),
    removeListener = vi.spyOn(referenceSpace, "removeEventListener");
  const hit = {
    getPose: () => ({
      transform: { matrix: new Float32Array(new Matrix4().elements) },
    }),
  };
  const session = Object.assign(h.session, {
    requestHitTestSource: () => Promise.resolve({ cancel: vi.fn() }),
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    referenceSpace,
    createLayer: () => h.layer,
  });
  const request = await p.requestHitTest({ space: referenceSpace });
  const frame: WebXRFrame = {
    getViewerPose: () => null,
    getHitTestResults: () => [hit],
  };
  const [id, callback] = [...session.callbacks][0];
  session.callbacks.delete(id);
  callback(1, frame);
  await expect(p.createAnchor({ hit: request.results[0] })).rejects.toThrow(
    "does not support anchors",
  );
  const pose = eye("left").transform;
  await expect(
    p.createAnchor({ frame: { ...frame, session: {} }, pose }),
  ).rejects.toThrow("another session");
  const fail = {
      anchorSpace: {},
      delete: () => {
        throw new Error("native failure");
      },
    },
    ok = { anchorSpace: {}, delete: vi.fn() };
  frame.createAnchor = vi
    .fn()
    .mockResolvedValueOnce(fail)
    .mockResolvedValueOnce(ok);
  const a = await p.createAnchor({ frame, pose }),
    b = await p.createAnchor({ frame, pose });
  h.scene.add(a.node, b.node);
  await expect(p.end()).rejects.toThrow("delete all XR anchors");
  expect(a.node.parent).toBeNull();
  expect(b.node.parent).toBeNull();
  expect(ok.delete).toHaveBeenCalledOnce();
  expect(request.active).toBe(false);
  expect(removeListener).toHaveBeenCalledWith("reset", expect.any(Function));
  expect(session.end).toHaveBeenCalledOnce();
});

it("queries WebXR environmental and transient surfaces in the presentation reference space", async () => {
  const h = await harness(),
    viewer = {},
    offsetRay = {},
    first = { cancel: vi.fn() },
    second = { cancel: vi.fn() };
  const source = {
    targetRaySpace: {},
    handedness: "none",
    targetRayMode: "screen",
    profiles: ["touch"],
  };
  const session = Object.assign(h.session, {
    requestHitTestSource: vi.fn(() => Promise.resolve(first)),
    requestHitTestSourceForTransientInput: vi.fn(() => Promise.resolve(second)),
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    referenceSpace: h.session.space,
    createLayer: () => h.layer,
  });
  h.session.requestReferenceSpace.mockResolvedValue(viewer);
  const permanent = await p.requestHitTest({
      offsetRay,
      entityTypes: ["plane"],
    }),
    transient = await p.requestHitTest({
      profile: "generic-touchscreen",
      entityTypes: ["point", "mesh"],
    });
  expect(session.requestReferenceSpace).toHaveBeenCalledWith("viewer");
  expect(session.requestHitTestSource).toHaveBeenCalledWith({
    space: viewer,
    offsetRay,
    entityTypes: ["plane"],
  });
  expect(session.requestHitTestSourceForTransientInput).toHaveBeenCalledWith({
    profile: "generic-touchscreen",
    entityTypes: ["point", "mesh"],
  });
  let available = true,
    x = 2;
  const matrix = new Matrix4().makeRotationY(Math.PI / 2);
  const hit = {
    getPose: (space: object) => {
      expect(space).toBe(h.session.space);
      matrix.elements[12] = x;
      return { transform: { matrix: new Float32Array(matrix.elements) } };
    },
  };
  const frame: WebXRFrame = {
    getViewerPose: () => ({ views: [h.left] }),
    getHitTestResults: (handle) => {
      expect(handle).toBe(first);
      return available ? [{ getPose: () => null }, hit] : [];
    },
    getHitTestResultsForTransientInput: (handle) => {
      expect(handle).toBe(second);
      return available ? [{ inputSource: source, results: [hit, hit] }] : [];
    },
  };
  const tick = () => {
    const [id, fn] = [...session.callbacks][0];
    session.callbacks.delete(id);
    fn(12, frame);
  };
  tick();
  expect(permanent.results).toHaveLength(1);
  const record = permanent.results[0];
  expect(record.inputSource).toBeNull();
  expect(record.matrix.elements[12]).toBe(2);
  expect(record.matrix.elements[8]).toBeCloseTo(1);
  expect(transient.results.map((r) => r.inputSource)).toEqual([source, source]);
  const retained = record.matrix.clone();
  available = false;
  tick();
  expect(permanent.results).toHaveLength(0);
  expect(transient.results).toHaveLength(0);
  available = true;
  x = 4;
  tick();
  expect(permanent.results[0]).toBe(record);
  expect(record.matrix.elements[12]).toBe(4);
  expect(retained.elements[12]).toBe(2);
  permanent.cancel();
  permanent.cancel();
  tick();
  expect(permanent.active).toBe(false);
  expect(permanent.results).toHaveLength(0);
  expect(first.cancel).toHaveBeenCalledOnce();
  await h.session.end();
  expect(transient.active).toBe(false);
  expect(second.cancel).toHaveBeenCalledOnce();
  await expect(p.requestHitTest()).rejects.toThrow("ended");
  h.renderer.dispose();
});

it("cancels a native hit source delivered after presentation shutdown and reports unsupported sessions", async () => {
  const h = await harness();
  const session = h.session as WebXRSession;
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
  });
  await expect(p.requestHitTest()).rejects.toThrow(
    "does not provide hit testing",
  );
  await expect(p.requestHitTest({ profile: "touch" })).rejects.toThrow(
    "transient",
  );
  const handle = { cancel: vi.fn() };
  let resolve!: (value: typeof handle) => void;
  session.requestHitTestSource = (options) => {
    expect(options.space).toBe(h.session.space);
    return new Promise((r) => {
      resolve = r;
    });
  };
  const request = p.requestHitTest({ space: h.session.space });
  await p.end();
  resolve(handle);
  await expect(request).rejects.toThrow("ended");
  expect(handle.cancel).toHaveBeenCalledOnce();
});

it("retries a failed viewer-space acquisition and propagates native hit-test feature refusal", async () => {
  const h = await harness();
  const session = Object.assign(h.session, {
    requestHitTestSource: vi.fn(() => Promise.resolve({ cancel: vi.fn() })),
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    referenceSpace: h.session.space,
    createLayer: () => h.layer,
  });
  session.requestReferenceSpace.mockRejectedValueOnce(
    new Error("viewer unavailable"),
  );
  await expect(p.requestHitTest()).rejects.toThrow("viewer unavailable");
  session.requestHitTestSource.mockRejectedValueOnce(
    new Error("hit-test not granted"),
  );
  await expect(p.requestHitTest()).rejects.toThrow("not granted");
  const req = await p.requestHitTest();
  expect(session.requestReferenceSpace).toHaveBeenCalledTimes(2);
  expect(req.active).toBe(true);
  await p.end();
});

it("releases remaining hit sources and ends the XR session if a native cancel throws", async () => {
  const h = await harness();
  const failed = {
      cancel: () => {
        throw new Error("already gone");
      },
    },
    healthy = { cancel: vi.fn() };
  const session = Object.assign(h.session, {
    requestHitTestSource: vi
      .fn()
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(healthy),
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
  });
  const first = await p.requestHitTest({ space: session.space }),
    second = await p.requestHitTest({ space: session.space });
  await expect(p.end()).rejects.toThrow("cancel all");
  expect(first.active).toBe(false);
  expect(second.active).toBe(false);
  expect(healthy.cancel).toHaveBeenCalledOnce();
  expect(session.end).toHaveBeenCalledOnce();
});

it("tracks XR inputs independently and picks from the action frame, including after losing and regaining tracking", async () => {
  const h = await harness();
  const source = {
    handedness: "right",
    targetRayMode: "tracked-pointer",
    profiles: ["test-pad"],
    targetRaySpace: {},
    gripSpace: {},
  };
  const gaze = {
    handedness: "none",
    targetRayMode: "gaze",
    profiles: [],
    targetRaySpace: {},
  };
  const events = new EventTarget();
  const session = Object.assign(h.session, {
    inputSources: [source],
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  const names: string[] = [];
  const hits: number[] = [];
  const bounds = h.mesh.geometry.computeBounds();
  const candidates = [
    { node: h.mesh, boundsMin: bounds.min, boundsMax: bounds.max },
  ];
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    onInput: (e) => {
      names.push(e.type);
      if (e.type === "connected")
        h.scene.add(e.controller.grip, e.controller.targetRay);
      if (e.type === "select")
        hits.push(e.controller.pick(candidates)[0]?.distance ?? -1);
    },
  });
  const pad = p.controllers.get(source)!;
  expect(pad.source.profiles).toEqual(["test-pad"]);
  expect(pad.targetRay.visible).toBe(false);
  let z = 5;
  let tracking = true;
  const frame: WebXRFrame = {
    getViewerPose: () => null,
    getPose: (space, referenceSpace) => {
      expect(referenceSpace).toBe(h.session.space);
      if (!tracking) return null;
      return {
        transform: {
          position: { x: space === source.gripSpace ? 1 : 0, y: 0, z },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
      };
    },
  };
  const tick = () => {
    const [id, fn] = [...session.callbacks][0];
    session.callbacks.delete(id);
    fn(10, frame);
  };
  const send = (name: string, fields: object) =>
    events.dispatchEvent(Object.assign(new Event(name), fields));
  tick();
  expect(pad.targetRay.visible).toBe(true);
  expect(pad.grip.transform.position.x).toBe(1);
  expect(pad.pick(candidates)[0].distance).toBeCloseTo(5 - bounds.max.z);
  tracking = false;
  tick();
  expect(pad.targetRay.visible).toBe(false);
  expect(pad.grip.visible).toBe(false);
  expect(pad.pick(candidates)).toEqual([]);
  tracking = true;
  z = 2;
  send("inputsourceschange", { removed: [], added: [gaze, source] });
  expect(p.controllers.get(source)).toBe(pad);
  const gazeController = p.controllers.get(gaze)!;
  tick();
  expect(gazeController.grip.visible).toBe(false);
  z = 3;
  for (const type of [
    "selectstart",
    "select",
    "selectend",
    "squeezestart",
    "squeeze",
    "squeezeend",
  ])
    send(type, { frame, inputSource: source });
  expect(hits).toEqual([3 - bounds.max.z]);
  send("inputsourceschange", { removed: [gaze], added: [] });
  expect(gazeController.targetRay.parent).toBe(null);
  expect(gazeController.targetRay.visible).toBe(false);
  send("select", { frame, inputSource: gaze });
  events.dispatchEvent(new Event("end"));
  expect(p.active).toBe(false);
  expect(p.controllers.size).toBe(0);
  expect(pad.grip.parent).toBe(null);
  send("inputsourceschange", { added: [gaze], removed: [] });
  expect(names).toEqual([
    "connected",
    "connected",
    "selectstart",
    "select",
    "selectend",
    "squeezestart",
    "squeeze",
    "squeezeend",
    "disconnected",
    "disconnected",
  ]);
  h.renderer.dispose();
  h.mesh.geometry.dispose();
  h.mesh.material.dispose();
});

it("releases every controller and ends the runtime even when a disconnect callback throws", async () => {
  const h = await harness(),
    events = new EventTarget();
  const inputSources = [{}, {}].map((targetRaySpace) => ({
    targetRaySpace,
    handedness: "none",
    targetRayMode: "screen",
    profiles: [],
  }));
  const session = Object.assign(h.session, {
    inputSources,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    onInput: (event) => {
      if (event.type === "connected") h.scene.add(event.controller.targetRay);
      if (event.type === "disconnected")
        throw new Error("disconnect handler failed");
    },
  });
  const controllers = Array.from(p.controllers.values());
  await expect(p.end()).rejects.toThrow("disconnect handler failed");
  expect(session.end).toHaveBeenCalledOnce();
  expect(controllers.every((c) => !c.targetRay.parent)).toBe(true);
  expect(p.controllers.size).toBe(0);
});

it("updates all 25 hand joints and radii, applies pinch hysteresis, and invalidates lost poses", async () => {
  const h = await harness(),
    events = new EventTarget();
  const names = [
    "wrist",
    "thumb-metacarpal",
    "thumb-phalanx-proximal",
    "thumb-phalanx-distal",
    "thumb-tip",
  ];
  for (const finger of [
    "index-finger",
    "middle-finger",
    "ring-finger",
    "pinky-finger",
  ])
    for (const suffix of [
      "metacarpal",
      "phalanx-proximal",
      "phalanx-intermediate",
      "phalanx-distal",
      "tip",
    ])
      names.push(finger + "-" + suffix);
  const hand = new Map(names.map((name) => [name, { name }]));
  const source = {
    hand,
    targetRaySpace: {},
    handedness: "left",
    targetRayMode: "tracked-pointer",
    profiles: ["generic-hand"],
  };
  const session = Object.assign(h.session, {
    inputSources: [source],
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  const transitions: string[] = [];
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    onInput: (e) => {
      if (e.type === "connected") h.scene.add(e.controller.hand!);
      if (e.type === "pinchstart" || e.type === "pinchend")
        transitions.push(e.type + (e.frame ? "@frame" : "@disconnect"));
    },
  });
  const controller = p.controllers.get(source)!;
  const native = controller.hand!,
    wrist = native.joints.get("wrist")!,
    index = native.joints.get("index-finger-tip")!;
  expect(native.joints.size).toBe(25);
  expect(native.visible).toBe(false);
  expect(wrist.radius).toBe(null);
  let distance = 0.03,
    visible = true,
    indexTracked = true;
  const frame: WebXRFrame = {
    getViewerPose: () => null,
    getJointPose: (space, referenceSpace) => {
      expect(referenceSpace).toBe(h.session.space);
      const key = (space as { name: string }).name;
      if (!visible || (!indexTracked && key === "index-finger-tip"))
        return null;
      return {
        radius: key === "wrist" ? 0.012 : 0.007,
        transform: {
          position: {
            x: key === "index-finger-tip" ? distance : 0,
            y: 1.2,
            z: -0.4,
          },
          orientation: { x: 0, y: 1, z: 0, w: 0 },
        },
      };
    },
  };
  const tick = () => {
    const [id, fn] = [...session.callbacks][0];
    session.callbacks.delete(id);
    fn(100, frame);
  };
  tick();
  expect(native.visible).toBe(true);
  expect(wrist.radius).toBe(0.012);
  expect(wrist.transform.position.toArray()).toEqual([0, 1.2, -0.4]);
  expect(wrist.transform.rotation.toArray()).toEqual([0, 1, 0, 0]);
  expect(index.radius).toBe(0.007);
  distance = 0.015;
  tick();
  expect(native.pinching).toBe(true);
  distance = 0.025;
  tick();
  expect(native.pinching).toBe(true);
  distance = 0.026;
  tick();
  expect(native.pinching).toBe(false);
  distance = 0.01;
  tick();
  indexTracked = false;
  tick();
  expect(native.pinching).toBe(false);
  expect(index.visible).toBe(false);
  expect(index.radius).toBeNull();
  expect(wrist.visible).toBe(true);
  visible = false;
  tick();
  expect(native.visible).toBe(false);
  expect(wrist.radius).toBeNull();
  visible = true;
  indexTracked = true;
  tick();
  expect(native.joints.get("index-finger-tip")).toBe(index);
  expect(native.pinching).toBe(true);
  events.dispatchEvent(
    Object.assign(new Event("inputsourceschange"), {
      removed: [source],
      added: [],
    }),
  );
  expect(native.parent).toBeNull();
  expect(native.visible).toBe(false);
  expect(native.pinching).toBe(false);
  expect(index.radius).toBeNull();
  expect(transitions).toEqual([
    "pinchstart@frame",
    "pinchend@frame",
    "pinchstart@frame",
    "pinchend@frame",
    "pinchstart@frame",
    "pinchend@disconnect",
  ]);
  await p.end();
  h.renderer.dispose();
  h.mesh.geometry.dispose();
  h.mesh.material.dispose();
});

it("releases an allocated projection layer if the compositor rejects its layer stack", async () => {
  const h = await harness();
  const layer = { textureWidth: 64, textureHeight: 32, destroy: vi.fn() };
  h.session.updateRenderState.mockRejectedValueOnce(
    new Error("layers rejected"),
  );
  await expect(
    startWebXRPresentation({
      ...h,
      projectionLayer: {
        binding: {
          createProjectionLayer: () => layer,
          getViewSubImage: vi.fn(),
        },
      },
    }),
  ).rejects.toThrow("layers rejected");
  expect(layer.destroy).toHaveBeenCalledOnce();
  expect(h.session.end).toHaveBeenCalledOnce();
  expect(h.session.callbacks.size).toBe(0);
  h.renderer.dispose();
});

it("supports the browser projection binding and skips views on tracking loss", async () => {
  const h = await harness();
  const layer = { textureWidth: 64, textureHeight: 32, destroy: vi.fn() };
  const image = vi.fn(() => {
    throw new Error("device lost");
  });
  vi.stubGlobal(
    "XRWebGLBinding",
    class {
      createProjectionLayer() {
        return layer;
      }
      getViewSubImage = image;
    },
  );
  const p = await startWebXRPresentation({ ...h, projectionLayer: {} });
  expect(p.projectionLayer).toBe(layer);
  h.session.frame(null);
  expect(image).not.toHaveBeenCalled();
  expect(() => h.session.frame([h.left])).toThrow("device lost");
  expect(p.active).toBe(false);
  await p.end();
  expect(layer.destroy).toHaveBeenCalledOnce();
  h.renderer.dispose();
});

it.each(["texture", "texture-array"] as const)(
  "attaches %s sub-images, restores GL bindings and manages private depth storage",
  async (textureType) => {
    const h = await harness();
    const gl = h.recorder.gl;
    const depthBuffer = {},
      colorTexture = {},
      depthTexture = {};
    const attachArray = vi.fn(),
      allocateDepth = vi.fn();
    const depthAttachment = 0x8d00;
    Object.assign(gl, {
      DEPTH_ATTACHMENT: depthAttachment,
      DRAW_FRAMEBUFFER: 0x8ca9,
      FRAMEBUFFER_COMPLETE: 0x8cd5,
      checkFramebufferStatus: () => 0x8cd5,
      createRenderbuffer: () => depthBuffer,
      framebufferTextureLayer: attachArray,
      renderbufferStorage: allocateDepth,
    });
    const layer = { textureWidth: 128, textureHeight: 64, destroy: vi.fn() };
    let compositorDepth: object | null = null;
    const image = {
      colorTexture,
      viewport: { x: 0, y: 0, width: 64, height: 64 },
      imageIndex: 0,
      get depthStencilTexture() {
        return compositorDepth;
      },
    };
    const p = await startWebXRPresentation({
      ...h,
      projectionLayer: {
        textureType,
        scaleFactor: 0.5,
        binding: {
          createProjectionLayer: () => layer,
          getViewSubImage: () => image,
        },
      },
    });
    h.session.frame([h.left, h.right]);
    expect(allocateDepth).toHaveBeenCalledTimes(1);
    layer.textureWidth = 64;
    h.session.frame([h.left]);
    expect(allocateDepth).toHaveBeenCalledTimes(2);
    compositorDepth = depthTexture;
    h.session.frame([h.left]);
    if (textureType === "texture-array")
      expect(attachArray).toHaveBeenCalledWith(
        0x8ca9,
        depthAttachment,
        depthTexture,
        0,
        0,
      );
    else
      expect(h.recorder.callsOf("framebufferTexture2D").at(-1)?.args).toContain(
        depthTexture,
      );
    await p.end();
    expect(layer.destroy).toHaveBeenCalledOnce();
    expect(h.recorder.callsOf("deleteRenderbuffer").at(-1)?.args).toEqual([
      depthBuffer,
    ]);
    h.renderer.dispose();
  },
);

it("reports unavailable, incomplete or unallocated projection surfaces and tears down the session", async () => {
  for (const failure of [
    "binding",
    "allocation",
    "index",
    "depth",
    "incomplete",
  ]) {
    const h = await harness();
    const gl = h.recorder.gl;
    const layer = { textureWidth: 16, textureHeight: 16, destroy: vi.fn() };
    const image = {
      colorTexture: {},
      depthStencilTexture: null,
      imageIndex: failure === "index" ? null : 0,
      viewport: { x: 0, y: 0, width: 16, height: 16 },
      colorTextureWidth: 16,
      colorTextureHeight: 16,
    };
    if (failure === "allocation")
      Object.assign(gl, { createFramebuffer: () => null });
    if (failure === "depth")
      Object.assign(gl, { createRenderbuffer: () => null });
    if (failure === "incomplete")
      Object.assign(gl, { checkFramebufferStatus: () => -1 });
    const result = startWebXRPresentation({
      ...h,
      projectionLayer: {
        textureType: failure === "index" ? "texture-array" : "texture",
        binding:
          failure === "binding"
            ? undefined
            : {
                createProjectionLayer: () => layer,
                getViewSubImage: () => image,
              },
      },
    });
    if (failure === "binding" || failure === "allocation")
      await expect(result).rejects.toThrow(/projection/);
    else {
      const p = await result;
      expect(() => h.session.frame([h.left])).toThrow(/projection/);
      await p.end();
    }
    expect(h.session.end).toHaveBeenCalledOnce();
    if (failure !== "binding") expect(layer.destroy).toHaveBeenCalledOnce();
    h.renderer.dispose();
  }
});

it("creates each compositor shape in its requested space and eye layout, observes static redraw and owns only its layers", async () => {
  const h = await harness(),
    space = {},
    fallback = new Group(),
    under = {},
    over = {};
  const image = {
    colorTexture: {},
    depthStencilTexture: null,
    imageIndex: null,
    viewport: { x: 0, y: 0, width: 8, height: 8 },
  };
  const projection = { textureWidth: 8, textureHeight: 8, destroy: vi.fn() };
  const native = Array.from({ length: 4 }, () => ({
    needsRedraw: true,
    destroy: vi.fn(),
  }));
  const binding = {
    createProjectionLayer: () => projection,
    getViewSubImage: () => image,
    getSubImage: vi.fn(() => image),
    createQuadLayer: vi.fn(() => native[0]),
    createCylinderLayer: vi.fn(() => native[1]),
    createEquirectLayer: vi.fn(() => native[2]),
    createCubeLayer: vi.fn(() => native[3]),
  };
  const requests: import("../src/webxr-composition.js").WebXRShape[] = [
    {
      init: {
        kind: "quad",
        width: 3,
        height: 1,
        viewPixelWidth: 8,
        viewPixelHeight: 8,
        space,
      },
      placement: "underlay",
      draw: vi.fn(),
    },
    {
      init: {
        kind: "cylinder",
        radius: 2,
        centralAngle: 1.3,
        layout: "stereo-left-right",
        viewPixelWidth: 8,
        viewPixelHeight: 8,
      },
      draw: vi.fn(),
    },
    {
      init: {
        kind: "equirect",
        radius: 0,
        upperVerticalAngle: 1,
        isStatic: true,
        viewPixelWidth: 8,
        viewPixelHeight: 8,
      },
      draw: vi.fn(),
    },
    {
      init: {
        kind: "cube",
        orientation: {},
        viewPixelWidth: 8,
        viewPixelHeight: 8,
      },
      draw: vi.fn(),
      fallback,
    },
  ];
  const p = await startWebXRPresentation({
    ...h,
    projectionLayer: { binding, underlays: [under], overlays: [over] },
    compositionLayers: requests,
  });
  expect(h.session.updateRenderState).toHaveBeenCalledWith({
    layers: [
      under,
      native[0],
      projection,
      native[1],
      native[2],
      native[3],
      over,
    ],
  });
  expect(binding.createQuadLayer).toHaveBeenCalledWith({
    width: 3,
    height: 1,
    space,
    viewPixelWidth: 8,
    viewPixelHeight: 8,
  });
  expect(binding.createCylinderLayer).toHaveBeenCalledWith(
    expect.objectContaining({ space: h.session.space, radius: 2 }),
  );
  expect(p.compositionLayers.size).toBe(4);
  h.session.frame([]);
  native[2].needsRedraw = false;
  h.session.frame([]);
  expect(requests[0].draw).toHaveBeenCalledTimes(2);
  expect(requests[1].draw).toHaveBeenCalledTimes(4);
  expect(requests[1].draw).toHaveBeenCalledWith(
    image,
    "right",
    expect.anything(),
    native[1],
  );
  expect(requests[2].draw).toHaveBeenCalledOnce();
  expect(fallback.parent).toBeNull();
  await p.end();
  for (const layer of native) expect(layer.destroy).toHaveBeenCalledOnce();
  h.renderer.dispose();
});

it.each(["unsupported", "no binding", "denied", "stack rejected"] as const)(
  "displays scene content when native layers are unavailable (%s)",
  async (reason) => {
    const h = await harness(),
      fallback = new Group(),
      preexisting = new Group();
    h.scene.add(preexisting);
    const layer = { textureWidth: 16, textureHeight: 16, destroy: vi.fn() },
      shape = { needsRedraw: false, destroy: vi.fn() };
    const unsupported = Object.assign(new Error("unsupported"), {
      name: "NotSupportedError",
    });
    const binding = {
      createProjectionLayer: () => layer,
      getViewSubImage: vi.fn(),
      getSubImage: vi.fn(),
      createQuadLayer() {
        if (reason === "unsupported") throw unsupported;
        return shape;
      },
    };
    if (reason === "stack rejected")
      h.session.updateRenderState.mockRejectedValueOnce(unsupported);
    if (reason === "denied") Object.assign(h.session, { enabledFeatures: [] });
    const requests: import("../src/webxr-composition.js").WebXRShape[] = [
      {
        init: { kind: "quad", viewPixelWidth: 1, viewPixelHeight: 1 },
        fallback,
        draw: vi.fn(),
      },
      {
        init: { kind: "cube", viewPixelWidth: 1, viewPixelHeight: 1 },
        fallback: preexisting,
        draw: vi.fn(),
      },
    ];
    const p = await startWebXRPresentation({
      ...h,
      createLayer: () => h.layer,
      projectionLayer: reason === "no binding" ? undefined : { binding },
      compositionLayers: requests,
    });
    expect(fallback.parent).toBe(h.scene);
    expect(p.compositionLayers.size).toBe(0);
    expect(p.projectionLayer).toBe(reason === "unsupported" ? layer : null);
    if (reason === "stack rejected")
      expect(shape.destroy).toHaveBeenCalledOnce();
    await p.end();
    expect(fallback.parent).toBeNull();
    expect(preexisting.parent).toBe(h.scene);
    h.renderer.dispose();
  },
);

it("propagates invalid layer descriptors and disposes partial setup", async () => {
  const h = await harness(),
    native = { needsRedraw: true, destroy: vi.fn() };
  const config = {
    init: { kind: "quad" as const, viewPixelWidth: 1, viewPixelHeight: 1 },
    draw: vi.fn(),
  };
  const projection = { textureWidth: 1, textureHeight: 1, destroy: vi.fn() };
  await expect(
    startWebXRPresentation({
      ...h,
      compositionLayers: [
        config,
        { ...config, init: { ...config.init, kind: "cube" } },
      ],
      projectionLayer: {
        binding: {
          createProjectionLayer: () => projection,
          getViewSubImage: vi.fn(),
          getSubImage: vi.fn(),
          createQuadLayer: () => native,
          createCubeLayer() {
            throw new TypeError("invalid orientation");
          },
        },
      },
    }),
  ).rejects.toThrow("invalid orientation");
  expect(native.destroy).toHaveBeenCalledOnce();
  expect(projection.destroy).toHaveBeenCalledOnce();
  expect(h.session.end).toHaveBeenCalledOnce();
  h.renderer.dispose();
});

it("keeps video and texture layers in one stack, forwards shape and stereo options, and leaves video playback to the caller", async () => {
  const h = await harness(),
    video = {
      videoWidth: 1920,
      videoHeight: 1080,
      pause: vi.fn(),
      play: vi.fn(),
    },
    space = {};
  const projection = { textureWidth: 2, textureHeight: 2, destroy: vi.fn() };
  const quad = { needsRedraw: false, destroy: vi.fn() },
    cylinder = { needsRedraw: false, destroy: vi.fn() },
    panorama = { needsRedraw: false, destroy: vi.fn() },
    texture = { needsRedraw: true, destroy: vi.fn() };
  const images = vi.fn(),
    media = {
      createQuadLayer: vi.fn(() => quad),
      createCylinderLayer: vi.fn(() => cylinder),
      createEquirectLayer: vi.fn(() => panorama),
    };
  const host = vi.fn(
    class {
      constructor(session: WebXRSession) {
        expect(session).toBe(h.session);
        return media;
      }
    },
  );
  vi.stubGlobal("XRMediaBinding", host);
  const requests: import("../src/webxr-composition.js").WebXRLayerRequest[] = [
    {
      video,
      init: {
        kind: "equirect",
        layout: "stereo-top-bottom",
        invertStereo: true,
        radius: 0,
        upperVerticalAngle: 1.2,
      },
      placement: "underlay",
    },
    {
      init: { kind: "quad", viewPixelWidth: 64, viewPixelHeight: 32 },
      draw: vi.fn(),
    },
    { video, init: { kind: "quad", space, width: 1.2, layout: "mono" } },
    {
      video,
      init: {
        kind: "cylinder",
        radius: 2,
        layout: "stereo-left-right",
        aspectRatio: null,
      },
    },
  ];
  const p = await startWebXRPresentation({
    ...h,
    projectionLayer: {
      binding: {
        createProjectionLayer: () => projection,
        getViewSubImage: vi.fn(),
        createQuadLayer: () => texture,
        getSubImage: images,
      },
    },
    compositionLayers: requests,
  });
  expect(host).toHaveBeenCalledTimes(1);
  expect(media.createEquirectLayer).toHaveBeenCalledWith(video, {
    space: h.session.space,
    layout: "stereo-top-bottom",
    invertStereo: true,
    radius: 0,
    upperVerticalAngle: 1.2,
  });
  expect(media.createQuadLayer).toHaveBeenCalledWith(video, {
    space,
    width: 1.2,
    layout: "mono",
  });
  expect(media.createCylinderLayer).toHaveBeenCalledWith(video, {
    space: h.session.space,
    radius: 2,
    layout: "stereo-left-right",
    aspectRatio: null,
  });
  expect(h.session.updateRenderState).toHaveBeenCalledWith({
    layers: [panorama, projection, texture, quad, cylinder],
  });
  h.session.frame([]);
  h.session.frame([]);
  expect(images.mock.calls.map(([layer]) => layer)).toEqual([texture, texture]);
  expect(p.compositionLayers.get(requests[3])).toBe(cylinder);
  await p.end();
  for (const layer of [quad, cylinder, panorama, texture])
    expect(layer.destroy).toHaveBeenCalledOnce();
  expect(video.pause).not.toHaveBeenCalled();
  expect(video.play).not.toHaveBeenCalled();
  h.renderer.dispose();
});

it.each([
  "missing media binding",
  "unsupported shape",
  "unsupported session",
  "base layer",
] as const)("uses an authored video fallback with %s", async (reason) => {
  const h = await harness(),
    fallback = new Group(),
    video = { videoWidth: 64, videoHeight: 32 };
  const projection = { textureWidth: 2, textureHeight: 2, destroy: vi.fn() };
  const unsupported = Object.assign(new Error("media unavailable"), {
    name: "NotSupportedError",
  });
  if (reason === "unsupported session")
    vi.stubGlobal(
      "XRMediaBinding",
      class {
        constructor() {
          throw unsupported;
        }
      },
    );
  const p = await startWebXRPresentation({
    ...h,
    createLayer: () => h.layer,
    compositionLayers: [
      { video, init: { kind: "cylinder", layout: "stereo" }, fallback },
    ],
    projectionLayer:
      reason === "base layer"
        ? undefined
        : {
            binding: {
              createProjectionLayer: () => projection,
              getViewSubImage: vi.fn(),
            },
          },
    mediaBinding:
      reason === "unsupported shape"
        ? {
            createCylinderLayer() {
              throw unsupported;
            },
          }
        : undefined,
  });
  expect(fallback.parent).toBe(h.scene);
  expect(p.compositionLayers.size).toBe(0);
  h.session.frame([]);
  await p.end();
  expect(fallback.parent).toBeNull();
  h.renderer.dispose();
});

it("supports a supplied media binding without any WebGL shape factory", async () => {
  const h = await harness(),
    native = { destroy: vi.fn(), needsRedraw: false },
    create = vi.fn(() => native),
    video = { videoWidth: 64, videoHeight: 32 };
  const p = await startWebXRPresentation({
    ...h,
    projectionLayer: {
      binding: {
        createProjectionLayer: () => ({
          textureWidth: 2,
          textureHeight: 2,
          destroy: vi.fn(),
        }),
        getViewSubImage: vi.fn(),
      },
    },
    mediaBinding: { createQuadLayer: create },
    compositionLayers: [{ video, init: { kind: "quad", height: 2 } }],
  });
  expect(create).toHaveBeenCalledWith(video, {
    space: h.session.space,
    height: 2,
  });
  h.session.frame([]);
  await p.end();
  expect(native.destroy).toHaveBeenCalledOnce();
  h.renderer.dispose();
});

it("honors explicit depth refusal even when the host requests depth and the session exposes depth metadata", async () => {
  const h = await harness();
  const session = Object.assign(h.session, {
    enabledFeatures: [],
    depthUsage: "cpu-optimized" as const,
    depthDataFormat: "float32" as const,
    depthActive: true,
  });
  const getDepthInformation = vi.fn(() => null);
  const onFrame = vi.fn();
  const presentation = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
    depthSensing: true,
    onFrame,
  });
  try {
    const [id, callback] = [...session.callbacks][0];
    session.callbacks.delete(id);
    callback(1, {
      getViewerPose: () => ({ views: [h.right, h.left] }),
      getDepthInformation,
    });
    expect(getDepthInformation).not.toHaveBeenCalled();
    expect(onFrame).toHaveBeenCalledOnce();
    expect(onFrame.mock.calls[0][2]).toMatchObject([
      { eye: "right", depth: null },
      { eye: "left", depth: null },
    ]);
  } finally {
    await presentation.end();
    h.renderer.dispose();
  }
});

it("disconnects controllers even if the runtime rejects frame cancellation", async () => {
  const h = await harness();
  const source = {
    handedness: "right",
    targetRayMode: "tracked-pointer",
    profiles: [],
    targetRaySpace: {},
  };
  const events = new EventTarget();
  const session = Object.assign(h.session, {
    inputSources: [source],
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    cancelAnimationFrame() {
      throw new Error("frame gone");
    },
  });
  const p = await startWebXRPresentation({
    ...h,
    session,
    createLayer: () => h.layer,
  });
  expect(p.controllers.size).toBe(1);
  await expect(p.end()).rejects.toThrow("frame gone");
  expect(p.controllers.size).toBe(0);
  expect(session.end).toHaveBeenCalledOnce();
  expect(p.active).toBe(false);
});

it("ends sessions on failed event registration", async () => {
  const h = await harness();
  h.session.addEventListener = () => {
    throw new Error("session gone");
  };
  await expect(startWebXRPresentation(h)).rejects.toThrow("session gone");
  expect(h.session.end).toHaveBeenCalledOnce();
});
