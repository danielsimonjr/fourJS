import { afterEach, expect, it, vi } from "vitest";
import { startWebXRPresentation } from "../src/webxr.js";
import {
  createRecordingGl,
  RecordingCanvas,
} from "../../../tests/integration/helpers/recording-gl.js";
import {
  WebXRController,
  Group,
  Matrix4,
  Mesh,
  BoxGeometry,
  PerspectiveCamera,
  Raycaster,
  Scene,
  WebGLRenderer,
} from "../src/compat/three.js";
import { WebXRController as UniversalController } from "../src/compat/webgpu.js";

afterEach(() => vi.unstubAllGlobals());

function pose(x, y = 1.5, z = 2) {
  return {
    transform: {
      position: { x, y, z },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}
function controller() {
  return {
    targetRayMode: "tracked-pointer",
    handedness: "left",
    profiles: [],
    targetRaySpace: {},
    gripSpace: {},
  };
}
function trackedHand() {
  const hand = new Map(
    ["thumb-tip", "index-finger-tip"].map((jointName) => [
      jointName,
      { jointName },
    ]),
  );
  return { ...controller(), hand };
}

it("offers all seven controller methods, paired native groups and usable locomotion rays", () => {
  expect(UniversalController).toBe(WebXRController);
  const controls = new WebXRController(),
    pad = controller(),
    rig = new Group();
  const ray = controls.getTargetRaySpace(),
    grip = controls.getGripSpace(),
    hand = controls.getHandSpace();
  rig.position.x = 10;
  rig.add(ray, grip, hand);
  const connected = [],
    moving = [],
    primary = [];
  for (const group of [ray, grip, hand]) {
    expect(group).toBeInstanceOf(Group);
    expect(group.visible).toBe(false);
    expect(group.matrixAutoUpdate).toBe(false);
    group.addEventListener("connected", (e) =>
      connected.push([e.target, e.data]),
    );
    group.addEventListener("select", (e) => primary.push([e.target, e.data]));
  }
  ray.native.on("xrinteraction", (event) => moving.push(event));
  expect(controls.connect(pad).connect(pad)).toBe(controls);
  expect(connected).toEqual([
    [ray, pad],
    [grip, pad],
    [hand, pad],
  ]);
  const space = {},
    session = { visibilityState: "visible" };
  const sample = {
    ...pose(2),
    linearVelocity: { x: 1, y: 2, z: 3 },
    angularVelocity: { x: 4, y: 5, z: 6 },
  };
  let target = null;
  const frame = {
    session,
    getPose: vi.fn((key, base) => {
      expect(base).toBe(space);
      return key === pad.gripSpace ? sample : target;
    }),
  };
  controls.update(pad, frame, space);
  expect(ray.visible && grip.visible).toBe(true);
  expect(ray.matrix.elements[12]).toBe(2);
  expect(ray.hasLinearVelocity && grip.hasAngularVelocity).toBe(true);
  expect(ray.linearVelocity.toArray()).toEqual([1, 2, 3]);
  expect(grip.angularVelocity.toArray()).toEqual([4, 5, 6]);
  const caster = new Raycaster().setFromXRController(ray);
  expect(caster.ray.origin.toArray()).toEqual([12, 1.5, 2]);
  expect(caster.ray.direction.toArray()).toEqual([0, 0, -1]);
  target = {
    transform: { matrix: new Matrix4().makeTranslation(4, 5, 6).elements },
  };
  controls.update(pad, frame, space);
  expect(ray.position.toArray()).toEqual([4, 5, 6]);
  expect(grip.position.x).toBe(2);
  expect(ray.hasLinearVelocity || ray.hasAngularVelocity).toBe(false);
  const event = { type: "select", data: pad };
  expect(controls.dispatchEvent(event)).toBe(controls);
  expect(event.target).toBeNull();
  expect(primary).toEqual([
    [ray, pad],
    [grip, pad],
    [hand, pad],
  ]);
  for (const state of ["visible-blurred", "hidden"]) {
    session.visibilityState = state;
    controls.update(pad, frame, space);
    expect(ray.visible || grip.visible).toBe(false);
  }
  expect(frame.getPose).toHaveBeenCalledTimes(4);
  session.visibilityState = "visible";
  controls.update(null, frame, space);
  controls.disconnect(pad).disconnect(pad);
  expect(moving).toEqual(["move", "move", "select", "disconnected"]);
});

it("tracks joint radii, pinch thresholds, missing poses and input replacements", () => {
  const source = trackedHand(),
    replacement = controller(),
    controls = new WebXRController();
  const hand = controls.getHandSpace(),
    events = [];
  for (const type of ["pinchstart", "pinchend"])
    hand.addEventListener(type, (event) =>
      events.push([event.type, event.handedness]),
    );
  controls.connect(source);
  const thumb = hand.joints["thumb-tip"],
    index = hand.joints["index-finger-tip"];
  expect(thumb.parent).toBe(hand);
  const space = {};
  function update(distance) {
    controls.update(
      source,
      {
        getJointPose: (joint, ref) => {
          expect(ref).toBe(space);
          return distance == null
            ? null
            : {
                ...pose(joint.jointName === "thumb-tip" ? 0 : distance),
                radius: 0.004,
              };
        },
      },
      space,
    );
  }
  for (const [distance, pinching] of [
    [0.03, false],
    [0.014, true],
    [0.021, true],
    [0.026, false],
  ]) {
    update(distance);
    expect(hand.visible && thumb.visible && index.visible).toBe(true);
    expect(hand.inputState.pinching).toBe(pinching);
    expect(index.matrixWorld.elements[12]).toBeCloseTo(distance);
    expect(index.jointRadius).toBe(0.004);
  }
  update(null);
  expect(thumb.jointRadius).toBeNull();
  expect(hand.visible).toBe(false);
  update(0.009);
  controls.connect(replacement);
  expect(thumb.visible || hand.inputState.pinching).toBe(false);
  expect(events).toEqual([
    ["pinchstart", "left"],
    ["pinchend", "left"],
    ["pinchstart", "left"],
    ["pinchend", "left"],
  ]);
  controls.connect(source);
  expect(hand.joints["thumb-tip"]).toBe(thumb);
  expect(hand.children).toHaveLength(2);
});

class Session extends EventTarget {
  space = {};
  environmentBlendMode = "opaque";
  renderState = { depthNear: 0.1, depthFar: 30 };
  callbacks = new Map();
  next = 0;
  inputSources = [];
  requestReferenceSpace = vi.fn(async () => this.space);
  updateRenderState = vi.fn();
  requestAnimationFrame(fn) {
    this.callbacks.set(++this.next, fn);
    return this.next;
  }
  cancelAnimationFrame(id) {
    this.callbacks.delete(id);
  }
  end = vi.fn(async () => this.dispatchEvent(new Event("end")));
  emit(type, params) {
    this.dispatchEvent(Object.assign(new Event(type), params));
  }
  frame(frame) {
    for (const [id, fn] of [...this.callbacks]) {
      this.callbacks.delete(id);
      fn(100, frame);
    }
  }
}
function view(eye, x) {
  const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 0.1, 30);
  projection.elements[8] = eye === "left" ? 0.05 : -0.05;
  return {
    ...pose(x),
    eye,
    projectionMatrix: new Float32Array(projection.elements),
  };
}
function harness() {
  const session = new Session(),
    recorder = createRecordingGl();
  recorder.gl.makeXRCompatible = vi.fn(async () => {});
  const renderer = new WebGLRenderer({
    canvas: new RecordingCanvas(recorder.gl),
    antialias: true,
  });
  const layer = {
    framebuffer: {},
    framebufferWidth: 800,
    framebufferHeight: 400,
    fixedFoveation: 0,
    getViewport: (eye) =>
      eye.eye === "none"
        ? null
        : { x: eye.eye === "left" ? 0 : 400, y: 0, width: 400, height: 400 },
  };
  const host = vi.fn(
    class {
      constructor() {
        return layer;
      }
    },
  );
  vi.stubGlobal("XRWebGLLayer", host);
  const views = [view("left", -0.03), view("right", 0.03)];
  const frame = {
    session,
    getViewerPose: vi.fn(() => ({ views })),
    getPose: vi.fn(() => pose(0)),
  };
  const { xr } = renderer;
  xr.enabled = true;
  return { session, renderer, xr, layer, recorder, frame, views, host };
}

it("hands a single animation loop to the compositor, draws both eyes into its framebuffer and resumes desktop rendering", async () => {
  const { session, renderer, xr, layer, recorder, frame, views, host } =
    harness();
  const request = vi.fn(() => 23),
    cancel = vi.fn();
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const rig = new Group(),
    scene = new Scene(),
    camera = new PerspectiveCamera(70, 1, 0.1, 40);
  const original = camera.projectionMatrix.clone();
  const box = new Mesh(new BoxGeometry());
  box.position.set(4, 1.5, 0);
  const ray = xr.getController(0),
    grip = xr.getControllerGrip(0),
    hand = xr.getHand(0);
  rig.position.x = 4;
  rig.add(ray, grip, hand, camera);
  scene.add(rig, box);
  const source = controller();
  session.inputSources.push(source);
  const events = [];
  for (const type of ["sessionstart", "sessionend"])
    xr.addEventListener(type, (e) => events.push(e.type));
  for (const type of ["connected", "disconnected"])
    ray.addEventListener(type, (e) => events.push(e.type));
  const callback = vi.fn((time, active) => {
    expect(time).toBe(100);
    expect(active).toBe(frame);
    expect(xr.getFrame()).toBe(frame);
    renderer.render(scene, camera);
  });
  renderer.setViewport(1, 2, 8, 8);
  renderer.setScissor(2, 2, 4, 4);
  renderer.setScissorTest(true);
  renderer.setAnimationLoop(callback);
  xr.setFramebufferScaleFactor(0.8);
  xr.setFoveation(0.45);
  xr.setReferenceSpaceType("local");
  await xr.setSession(session);
  expect(xr.getSession()).toBe(session);
  expect(xr.getBaseLayer()).toBe(layer);
  expect(xr.isPresenting).toBe(true);
  expect(xr.getEnvironmentBlendMode()).toBe("opaque");
  expect(xr.getReferenceSpace()).toBe(session.space);
  expect(xr.getFoveation()).toBe(0.45);
  expect(recorder.gl.makeXRCompatible).toHaveBeenCalledOnce();
  expect(host).toHaveBeenCalledWith(
    session,
    recorder.gl,
    expect.objectContaining({ antialias: true, framebufferScaleFactor: 0.8 }),
  );
  expect(session.requestReferenceSpace).toHaveBeenCalledWith("local");
  expect(session.updateRenderState).toHaveBeenCalledWith({ baseLayer: layer });
  expect(cancel).toHaveBeenCalledWith(23);
  expect(events).toEqual(["connected", "sessionstart"]);
  const offset = {};
  xr.setReferenceSpace(offset);
  recorder.reset();
  renderer.render(scene, camera);
  expect(recorder.countOf("drawElements")).toBe(0);
  session.frame(frame);
  expect(frame.getViewerPose).toHaveBeenCalledWith(offset);
  expect(frame.getPose).toHaveBeenCalledWith(source.targetRaySpace, offset);
  expect(xr.getFrame()).toBeNull();
  expect(session.updateRenderState).toHaveBeenCalledWith({
    depthNear: 0.1,
    depthFar: 40,
  });
  const [left, right] = xr.getCamera().cameras;
  expect(left.projectionMatrix.elements[8]).toBeCloseTo(0.05);
  expect(right.projectionMatrix.elements[8]).toBeCloseTo(-0.05);
  expect(left.matrixWorld.elements[12]).toBeCloseTo(3.97);
  expect(right.matrixWorld.elements[12]).toBeCloseTo(4.03);
  xr.updateCamera(camera);
  expect(left.matrixWorld.elements[12]).toBeCloseTo(3.97);
  expect(camera.position.x).toBe(0);
  expect(xr.getCamera().position.x).toBe(4);
  const caster = new Raycaster().setFromXRController(ray);
  expect(caster.ray.origin.x).toBe(4);
  expect(caster.intersectObject(box)[0].object).toBe(box);
  expect(
    recorder.callsOf("bindFramebuffer").map((call) => call.args[1]),
  ).toEqual([layer.framebuffer, null]);
  expect(recorder.callsOf("viewport").map((call) => call.args)).toEqual([
    [0, 0, 400, 400],
    [400, 0, 400, 400],
  ]);
  expect(recorder.callsOf("scissor").map((call) => call.args)).toEqual([
    [0, 0, 400, 400],
    [400, 0, 400, 400],
  ]);
  expect(recorder.countOf("drawElements")).toBe(2);
  frame.getViewerPose.mockReturnValue(null);
  session.frame(frame);
  expect(callback).toHaveBeenCalledOnce();
  expect(xr.getCamera().cameras).toHaveLength(0);
  rig.position.x += 1;
  frame.getViewerPose.mockReturnValue({ ...pose(0.2), views });
  session.frame(frame);
  expect(left.matrixWorld.elements[12]).toBeCloseTo(4.97);
  expect(camera.position.x).toBeCloseTo(0.2);
  expect(xr.getCamera().position.x).toBeCloseTo(5.2);
  expect(session.callbacks.size).toBe(1);
  await session.end();
  expect(events).toEqual([
    "connected",
    "sessionstart",
    "disconnected",
    "sessionend",
  ]);
  expect(xr.getSession()).toBeNull();
  expect(xr.getCamera().cameras).toEqual([]);
  expect(xr.isPresenting).toBe(false);
  expect(camera.projectionMatrix.equals(original)).toBe(true);
  expect(ray.parent).toBe(rig);
  expect(ray.visible).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(session.callbacks.size).toBe(0);
  renderer.dispose();
  box.material.dispose();
  box.geometry.dispose();
  expect(recorder.countOf("deleteFramebuffer")).toBe(0);
});

it("routes all six live actions, reuses vacated slots and removes session listeners on disposal", async () => {
  const { renderer, session, frame, xr, layer } = harness();
  const a = controller(),
    b = controller(),
    c = trackedHand();
  session.inputSources.push(a, b);
  const ray = xr.getController(0),
    grip = xr.getControllerGrip(0),
    hand = xr.getHand(0);
  const other = xr.getController(1);
  const received = [];
  const names = [
    "select",
    "selectstart",
    "selectend",
    "squeeze",
    "squeezestart",
    "squeezeend",
  ];
  for (const name of names)
    grip.addEventListener(name, (e) =>
      received.push([e.type, e.data, grip.position.x]),
    );
  await xr.setSession(session);
  session.emit("inputsourceschange", { removed: [a, a], added: [b, c, c] });
  expect(xr.getController(0)).toBe(ray);
  expect(xr.getController(1)).toBe(other);
  expect(hand.joints["thumb-tip"]).toBeInstanceOf(Group);
  session.emit("select", { inputSource: a, frame });
  frame.getPose = (space) => pose(space === c.gripSpace ? 3 : 2);
  for (const type of names) session.emit(type, { inputSource: c, frame });
  expect(received).toEqual(names.map((name) => [name, c, 3]));
  expect(ray.position.x).toBe(2);
  const callback = vi.fn();
  renderer.setAnimationLoop(callback);
  session.frame(frame);
  expect(callback).toHaveBeenCalledOnce();
  renderer.setAnimationLoop(null);
  const stale = [...session.callbacks.values()][0];
  session.end.mockRejectedValueOnce(new Error("device disconnected"));
  renderer.dispose();
  expect(session.end).toHaveBeenCalledOnce();
  expect(session.callbacks.size).toBe(0);
  expect(xr.getBaseLayer()).toBeNull();
  expect(layer.framebuffer).not.toBeNull();
  stale(300, frame);
  session.emit("select", { inputSource: c, frame });
  expect(received).toHaveLength(6);
  expect(callback).toHaveBeenCalledOnce();
  await expect(xr.setSession(new Session())).rejects.toThrow(/disposed/);
});

it("handles inline layers and explicit camera updates with skipped views", async () => {
  const { renderer, session, xr, layer, frame, views, recorder } = harness();
  layer.framebuffer = null;
  delete layer.fixedFoveation;
  delete session.inputSources;
  xr.cameraAutoUpdate = false;
  await xr.setSession(session);
  expect(xr.getFoveation()).toBeUndefined();
  const camera = new PerspectiveCamera(75, 1, 0.1, 30);
  const other = new PerspectiveCamera();
  const scene = new Scene();
  xr.setReferenceSpace(null);
  renderer.setAnimationLoop(() => {
    expect(xr.getReferenceSpace()).toBe(session.space);
    xr.updateCamera(camera);
    xr.updateCamera(other);
    xr.updateCamera(xr.getCamera());
    renderer.render(scene, other);
  });
  recorder.reset();
  frame.getViewerPose = () => ({ views: [view("none", 0)] });
  session.frame(frame);
  expect(xr.getCamera().cameras).toHaveLength(0);
  frame.getViewerPose = () => ({ views: [views[0]] });
  session.frame(frame);
  expect(xr.getCamera().cameras).toHaveLength(1);
  expect(recorder.callsOf("viewport").map((call) => call.args)).toEqual([
    [0, 0, 400, 400],
  ]);
  await xr.setSession(null);
  expect(session.end).toHaveBeenCalledOnce();
  expect(renderer.getAnimationLoop()).toBeNull();
  renderer.dispose();
});

it("protects session ownership, validates host settings and cancels setup without leaking frames", async () => {
  const { renderer, session, xr } = harness();
  const second = harness();
  expect(() => xr.getController(-1)).toThrow(/index/);
  expect(() => xr.setFoveation(-1)).toThrow(/Foveation/);
  expect(() => xr.setFramebufferScaleFactor(Infinity)).toThrow(/positive/);
  const pending = xr.setSession(session);
  await expect(second.xr.setSession(session)).rejects.toThrow(/already/);
  await expect(
    startWebXRPresentation({
      session,
      renderer: second.renderer.native,
      scene: new Group().native,
    }),
  ).rejects.toThrow(/already/);
  await pending;
  expect(() => xr.setFramebufferScaleFactor(0.5)).toThrow(/before/);
  expect(() => xr.setReferenceSpaceType("local")).toThrow(/before/);
  await expect(xr.setSession(new Session())).rejects.toThrow(/already/);
  await xr.setSession(null);
  const early = new Session();
  const setup = xr.setSession(early);
  await early.end();
  await expect(setup).rejects.toThrow(/ended/);
  expect(early.callbacks.size).toBe(0);
  expect(early.end).toHaveBeenCalledOnce();
  const invalid = new Session();
  invalid.end.mockRejectedValueOnce(new Error("device disconnected"));
  vi.stubGlobal("XRWebGLLayer", undefined);
  await expect(xr.setSession(invalid)).rejects.toThrow(/unavailable/);
  expect(invalid.end).toHaveBeenCalledOnce();
  expect(xr.getSession()).toBeNull();
  expect(xr.isPresenting).toBe(false);
  xr.updateCamera(new PerspectiveCamera());
  renderer.dispose();
  second.renderer.dispose();
});

it("ignores stale session callbacks and releases the next frame if an XR draw fails", async () => {
  const { renderer, session, xr, frame } = harness();
  await xr.setSession(session);
  const stale = [...session.callbacks.values()][0];
  await session.end();
  const next = new Session();
  next.end.mockRejectedValueOnce(new Error("device disconnected"));
  next.environmentBlendMode = "alpha-blend";
  await xr.setSession(next);
  const submit = vi.spyOn(renderer.native, "render");
  const camera = new PerspectiveCamera();
  const scene = new Scene();
  renderer.setAnimationLoop(() => {
    renderer.render(scene, camera);
    throw Error("draw failed");
  });
  stale(1, frame);
  expect(submit).not.toHaveBeenCalled();
  expect(next.callbacks.size).toBe(1);
  expect(() => next.frame({ ...frame, session: next })).toThrow(/draw failed/);
  expect(submit.mock.calls[0][1][0].clearColor).toEqual([0, 0, 0, 0]);
  expect(xr.getFrame()).toBeNull();
  expect(next.end).toHaveBeenCalledOnce();
  expect(next.callbacks.size).toBe(0);
  expect(xr.isPresenting).toBe(false);
  renderer.dispose();
});

it("accepts a ray-only source in a standalone frame", () => {
  const controller = new WebXRController();
  const input = { targetRaySpace: {} };
  controller.update(input, { getPose: () => pose(3) }, {});
  expect(controller.getTargetRaySpace().visible).toBe(true);
  expect(controller.getGripSpace().visible).toBe(false);
  controller.update(input, { getPose: () => null }, {});
  expect(controller.getTargetRaySpace().visible).toBe(false);
});
