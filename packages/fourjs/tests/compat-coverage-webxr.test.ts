import { describe, expect, it, vi } from "vitest";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import type { Mesh } from "../src/compat/mesh.js";
import { Group } from "../src/compat/object3d.js";
import { OculusHandModel } from "../src/compat/addons/webxr/OculusHandModel.js";
import { OculusHandPointerModel } from "../src/compat/addons/webxr/OculusHandPointerModel.js";
import { XRControllerModelFactory } from "../src/compat/addons/webxr/XRControllerModelFactory.js";
import { XREstimatedLight } from "../src/compat/addons/webxr/XREstimatedLight.js";
import { XRHandMeshModel } from "../src/compat/addons/webxr/XRHandMeshModel.js";
import { XRHandModelFactory } from "../src/compat/addons/webxr/XRHandModelFactory.js";
import { XRHandPrimitiveModel } from "../src/compat/addons/webxr/XRHandPrimitiveModel.js";
import { XRPlanes } from "../src/compat/addons/webxr/XRPlanes.js";
import {
  xrModelLoader,
  xrModelUrl,
  type XRModelAsset,
} from "../src/compat/addons/webxr/xr-model-assets.js";

const flush = () => Promise.resolve().then(() => Promise.resolve());

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

const asset = () => ({
  scene: new Group(),
  dispose: vi.fn<() => void>(),
});

const emitter = (session: () => unknown) => {
  const listeners = new Map<string, () => void>();
  return {
    emit: (type: string) => listeners.get(type)?.(),
    renderer: {
      xr: {
        addEventListener: (type: string, listener: () => void) => {
          listeners.set(type, listener);
        },
        getSession: session,
      },
    },
  };
};

describe("XREstimatedLight session edges", () => {
  it("starts without a session", () => {
    const source = emitter(() => undefined);
    const light = new XREstimatedLight(source.renderer);
    const started = vi.fn();
    light.addEventListener("estimationstart", started);
    source.emit("sessionstart");
    expect(started).toHaveBeenCalledOnce();
    light.dispose();
  });

  it("samples nothing when the session ends before the probe arrives", async () => {
    const probe = deferred<unknown>();
    const session = {
      requestLightProbe: () => probe.promise,
      requestAnimationFrame: vi.fn(() => 1),
    };
    const source = emitter(() => session);
    const light = new XREstimatedLight(source.renderer);
    source.emit("sessionstart");
    source.emit("sessionend");
    probe.resolve({});
    await flush();
    expect(session.requestAnimationFrame).not.toHaveBeenCalled();
    light.dispose();
  });

  it("stops sampling from inside an estimate and ignores late frames", async () => {
    type Frame = { getLightEstimate?: () => object | null };
    const samples: ((time: number, frame: Frame) => void)[] = [];
    const session = {
      requestLightProbe: () => Promise.resolve({}),
      requestAnimationFrame: (callback: (time: number, frame: Frame) => void) =>
        samples.push(callback),
    };
    const source = emitter(() => session);
    const light = new XREstimatedLight(source.renderer);
    source.emit("sessionstart");
    await flush();
    const frame = {
      getLightEstimate: () => {
        source.emit("sessionend");
        return { primaryLightDirection: { x: 0, y: 2, z: 0 } };
      },
    };
    samples[0]?.(0, frame);
    samples[0]?.(1, frame);
    expect(light.directionalLight.position.y).toBe(2);
    expect(samples).toHaveLength(1);
  });

  it("reports a probe failure while the session runs", async () => {
    const session = {
      requestLightProbe: () => Promise.reject(new Error("denied")),
      requestAnimationFrame: () => 1,
    };
    const source = emitter(() => session);
    const light = new XREstimatedLight(source.renderer);
    const failed = vi.fn();
    light.addEventListener("error", failed);
    source.emit("sessionstart");
    await flush();
    expect(failed).toHaveBeenCalledOnce();
    light.dispose();
  });
});

describe("XR hand models", () => {
  const hand = () => Object.assign(new Group(), { joints: {} });

  it("loads the right hand and discards it after dispose", async () => {
    const pending = deferred<XRModelAsset>();
    const loader = { loadAsync: vi.fn(() => pending.promise) };
    const model = new XRHandMeshModel(
      new Group(),
      hand(),
      null,
      "right",
      loader,
    );
    model.dispose();
    const loaded = asset();
    pending.resolve(loaded);
    await flush();
    expect(loader.loadAsync).toHaveBeenCalledWith("right.glb");
    expect(loaded.dispose).toHaveBeenCalledOnce();
  });

  it("hides bones without a visible joint and skips a hand without joints", () => {
    const wrist = Object.assign(new Group(), { visible: false });
    const joints: Record<string, Group> | undefined = { wrist };
    const controller: Group & { joints: Record<string, Group> | undefined } =
      Object.assign(new Group(), { joints });
    const model = new XRHandMeshModel(new Group(), controller);
    const [bone] = model.bones;
    if (!bone) throw new Error("expected a bone");
    model.updateMesh();
    expect(bone.visible).toBe(false);
    bone.visible = true;
    controller.joints = undefined;
    model.updateMesh();
    expect(bone.visible).toBe(true);

    const primitive = new XRHandPrimitiveModel(
      new Group(),
      controller,
      null,
      "left",
    );
    primitive.updateMesh();
    controller.joints = { wrist };
    primitive.updateMesh();
    expect(primitive.jointMeshes.get("wrist")?.visible).toBe(false);
    primitive.dispose();
    primitive.dispose();
    expect(primitive.jointMeshes.size).toBe(0);
  });

  it("assumes a left hand when the source names none", () => {
    const connected = { type: "connected", data: { hand: {} } };
    const controller = hand();
    const oculus = new OculusHandModel(controller);
    const other = hand();
    const model = new XRHandModelFactory().createHandModel(other, "spheres");
    controller.dispatchEvent(connected);
    other.dispatchEvent(connected);
    expect(oculus.motionController).not.toBeNull();
    expect(model.motionController).toMatchObject({ handedness: "left" });
  });

  it("keeps a pinch state for a hand that reports no joints", () => {
    const pointer = new OculusHandPointerModel(new Group(), new Group());
    pointer.updateWorldMatrix(false, false);
    expect(pointer.isPinched()).toBe(false);
    pointer.setCursor(2);
    pointer.setCursor(-1);
    expect(pointer.cursorObject?.position.z).toBeCloseTo(0);
  });
});

describe("XR model assets", () => {
  it("creates a loader for a path only", () => {
    expect(xrModelLoader(undefined, "models/")).toBeDefined();
    expect(xrModelLoader(undefined, null)).toBeUndefined();
    expect(() => xrModelLoader({}, null)).toThrow("loadAsync");
    expect(xrModelUrl(null, "a.glb")).toBe("a.glb");
  });

  it("drops a load failure of a disconnected controller", async () => {
    const pending = deferred<XRModelAsset>();
    const loader = { loadAsync: vi.fn(() => pending.promise) };
    const controller = new Group();
    const model = new XRControllerModelFactory(loader).createControllerModel(
      controller,
    );
    const failed = vi.fn();
    model.addEventListener("error", failed);
    controller.dispatchEvent({
      type: "connected",
      data: { profiles: ["abc"] },
    });
    controller.dispatchEvent({ type: "disconnected" });
    pending.reject(new Error("gone"));
    await flush();
    await flush();
    expect(loader.loadAsync).toHaveBeenCalledWith("abc/none.glb");
    expect(failed).not.toHaveBeenCalled();
  });
});

describe("XRPlanes", () => {
  it("leaves a material list to its owner when a plane goes", () => {
    const planes = new XRPlanes({});
    const plane = {
      polygon: [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 },
        { x: 0, y: 0, z: 1 },
      ],
    };
    planes.updatePlanes([plane]);
    const [mesh] = planes.children as Mesh[];
    if (!mesh) throw new Error("expected a mesh");
    const own = new MeshBasicMaterial();
    const released = vi.spyOn(own, "dispose");
    Object.assign(mesh, { material: [own] });
    planes.updatePlanes([]);
    expect(planes.children).toHaveLength(0);
    expect(released).not.toHaveBeenCalled();
  });
});

describe("XR hand and controller failures", () => {
  const failing = () => ({
    loadAsync: (): Promise<XRModelAsset> => Promise.reject(new Error("gone")),
  });

  it("reports a failed hand load and a failed controller load", async () => {
    const handModel = new Group();
    const handFailed = vi.fn();
    handModel.addEventListener("error", handFailed);
    new XRHandMeshModel(handModel, new Group(), null, "left", failing());

    const controller = new Group();
    const factory = new XRControllerModelFactory(failing());
    const model = factory.createControllerModel(controller);
    const controllerFailed = vi.fn();
    model.addEventListener("error", controllerFailed);
    controller.dispatchEvent({
      type: "connected",
      data: { profiles: ["abc"] },
    });
    await flush();
    await flush();
    expect(handFailed).toHaveBeenCalledOnce();
    expect(controllerFailed).toHaveBeenCalledOnce();
  });

  it("ignores a probe failure after the session ends", async () => {
    const probe = deferred<unknown>();
    const session = {
      requestLightProbe: () => probe.promise,
      requestAnimationFrame: () => 1,
    };
    const source = emitter(() => session);
    const light = new XREstimatedLight(source.renderer);
    const failed = vi.fn();
    light.addEventListener("error", failed);
    source.emit("sessionstart");
    source.emit("sessionend");
    probe.reject(new Error("late"));
    await flush();
    expect(failed).not.toHaveBeenCalled();
  });

  it("copies a joint to a root bone and sizes a joint without a radius", async () => {
    const wrist = Object.assign(new Group(), { visible: true });
    wrist.position.set(1, 2, 3);
    const controller = Object.assign(new Group(), { joints: { wrist } });
    const scene = new Group();
    scene.name = "wrist";
    const handModel = new Group();
    const model = new XRHandMeshModel(handModel, controller, null, "left", {
      loadAsync: () => Promise.resolve({ scene, dispose: () => undefined }),
    });
    await flush();
    model.updateMesh();
    expect(scene.position.toArray()).toEqual([1, 2, 3]);

    const primitive = new XRHandPrimitiveModel(
      new Group(),
      controller,
      null,
      "left",
    );
    primitive.updateMesh();
    expect(primitive.jointMeshes.get("wrist")?.scale.x).toBeCloseTo(0.008);
  });

  it("creates no hand mesh for a source without a hand", () => {
    const controller = new Group();
    const model = new OculusHandModel(controller);
    controller.dispatchEvent({ type: "connected", data: {} });
    expect(model.motionController).toBeNull();
  });
});
