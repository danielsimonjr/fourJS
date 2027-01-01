import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Vector3,
} from "../src/compat/three.js";
import { XRHandPrimitiveModel } from "../src/compat/addons/webxr/XRHandPrimitiveModel.js";
import { XRHandMeshModel } from "../src/compat/addons/webxr/XRHandMeshModel.js";
import { XRHandModelFactory } from "../src/compat/addons/webxr/XRHandModelFactory.js";
import { OculusHandModel } from "../src/compat/addons/webxr/OculusHandModel.js";
import { OculusHandPointerModel } from "../src/compat/addons/webxr/OculusHandPointerModel.js";
import { XRControllerModelFactory } from "../src/compat/addons/webxr/XRControllerModelFactory.js";
import { XREstimatedLight } from "../src/compat/addons/webxr/XREstimatedLight.js";
import { XRPlanes } from "../src/compat/addons/webxr/XRPlanes.js";
import { setupWebGLXRFallback } from "../src/compat/addons/webxr/WebGLXRFallback.js";
import { BufferAttribute } from "../src/compat/geometry.js";
import { GaussianSplat } from "../src/compat/addons/objects/GaussianSplat.js";
import { GLTFGaussianSplatLoaderExtension } from "../src/compat/addons/loaders/GLTFGaussianSplatLoaderExtension.js";

function makeMockHandController() {
  const controller = new Object3D();
  const joints = {};
  const names = [
    "wrist",
    "thumb-metacarpal",
    "thumb-phalanx-proximal",
    "thumb-phalanx-distal",
    "thumb-tip",
    "index-finger-metacarpal",
    "index-finger-phalanx-proximal",
    "index-finger-phalanx-intermediate",
    "index-finger-phalanx-distal",
    "index-finger-tip",
    "middle-finger-tip",
    "ring-finger-tip",
    "pinky-finger-tip",
  ];
  for (const name of names) {
    const joint = new Object3D();
    joint.visible = true;
    joint.jointRadius = 0.01;
    joints[name] = joint;
    controller.add(joint);
  }
  joints["thumb-tip"].position.set(0, 0, -0.5);
  joints["index-finger-tip"].position.set(0, 0, -0.5);
  controller.joints = joints;
  return controller;
}

describe("three/addons/webxr/* (remaining 9 routes)", () => {
  it("XRHandPrimitiveModel, XRHandMeshModel, and XRHandModelFactory sync hand joints", () => {
    const controller = makeMockHandController();
    const handModel = new Object3D();
    const sphereModel = new XRHandPrimitiveModel(
      handModel,
      controller,
      null,
      "left",
      { primitive: "sphere" },
    );
    sphereModel.updateMesh();
    expect(handModel.children.length).toBeGreaterThan(0);

    const boxParent = new Object3D();
    const boxModel = new XRHandPrimitiveModel(
      boxParent,
      controller,
      null,
      "right",
      { primitive: "box" },
    );
    boxModel.updateMesh();
    expect(boxParent.children.length).toBeGreaterThan(0);

    const meshParent = new Object3D();
    const meshModel = new XRHandMeshModel(meshParent, controller, "", "left");
    meshModel.updateMesh();
    expect(meshParent.children.length).toBeGreaterThan(0);

    const factory = new XRHandModelFactory().setPath("/models/hands/");
    expect(factory.path).toBe("/models/hands/");
    const model = factory.createHandModel(controller, "spheres");
    controller.dispatchEvent({
      type: "connected",
      data: { handedness: "left", hand: controller.joints },
    });
    model.updateMatrixWorld(true);
    expect(model.motionController).toBeTruthy();

    const meshHand = factory.createHandModel(controller, "mesh");
    controller.dispatchEvent({
      type: "connected",
      data: { handedness: "right", hand: controller.joints },
    });
    meshHand.updateMatrixWorld(true);
    controller.dispatchEvent({ type: "disconnected" });
    expect(meshHand.motionController).toBeNull();
  });

  it("OculusHandModel tracks index fingertip and detects button box intersections", () => {
    const controller = makeMockHandController();
    const oculusHand = new OculusHandModel(controller);
    controller.dispatchEvent({
      type: "connected",
      data: { handedness: "right", hand: controller.joints },
    });
    oculusHand.updateMatrixWorld(true);

    const tip = oculusHand.getPointerPosition();
    expect(tip).toBeInstanceOf(Vector3);
    expect(tip.z).toBeCloseTo(-0.5, 4);

    const button = new Mesh(
      new BoxGeometry(0.2, 0.2, 0.2),
      new MeshBasicMaterial({ color: 0x00ff00 }),
    );
    button.position.set(0, 0, -0.5);
    button.updateMatrixWorld(true);
    const onPress = vi.fn();
    button.action = onPress;

    expect(oculusHand.intersectBoxObject(button)).toBe(true);
    oculusHand.checkButton(button);
    expect(onPress).toHaveBeenCalledTimes(1);

    const farButton = new Mesh(
      new BoxGeometry(0.1, 0.1, 0.1),
      new MeshBasicMaterial({ color: 0xff0000 }),
    );
    farButton.position.set(10, 10, 10);
    farButton.updateMatrixWorld(true);
    expect(oculusHand.intersectBoxObject(farButton)).toBe(false);
  });

  it("OculusHandPointerModel tracks pinch, cursor, and raycast intersections", () => {
    const hand = makeMockHandController();
    const controller = new Object3D();
    controller.position.set(0, 0, 0);
    const pointer = new OculusHandPointerModel(hand, controller);
    pointer.createPointer();
    expect(pointer.isAttached()).toBe(false);
    pointer.setAttached(true);
    expect(pointer.isAttached()).toBe(true);

    pointer.setCursor(2.5);
    expect(pointer.cursorObject.position.z).toBeCloseTo(-2.5, 5);

    hand.dispatchEvent({ type: "pinchstart" });
    expect(pointer.isPinched()).toBe(true);
    hand.dispatchEvent({ type: "pinchend" });
    expect(pointer.isPinched()).toBe(false);

    // Proximity pinch hysteresis (thumb & index at identical position -> pinched)
    pointer.updateMatrixWorld(true);
    expect(pointer.isPinched()).toBe(true);

    const target = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ color: 0x4488ff }),
    );
    target.position.set(0, 0, -3);
    target.updateMatrixWorld(true);
    const hits = pointer.intersectObject(target, false);
    expect(hits.length).toBeGreaterThan(0);
    expect(pointer.intersectObjects([target], false).length).toBeGreaterThan(0);
    expect(pointer.checkIntersections([target], false).length).toBeGreaterThan(
      0,
    );
    pointer.dispose();
  });

  it("XRControllerModelFactory creates controller models and updates gamepad state", () => {
    const factory = new XRControllerModelFactory().setPath("/profiles/");
    expect(factory.path).toBe("/profiles/");

    const controller = new Object3D();
    const model = factory.createControllerModel(controller);
    controller.dispatchEvent({
      type: "connected",
      data: {
        handedness: "left",
        profiles: ["generic-trigger-squeeze-thumbstick"],
        gamepad: {
          buttons: [{ pressed: true, touched: true, value: 0.75 }],
          axes: [0.25, -0.5],
        },
      },
    });
    model.updateMatrixWorld(true);
    expect(model.motionController).toBeTruthy();
    expect(model.motionController.values.trigger).toBeCloseTo(0.75, 5);
    controller.dispatchEvent({ type: "disconnected" });
    expect(model.motionController).toBeNull();
  });

  it("XREstimatedLight updates directional light and spherical harmonics LightProbe", () => {
    const xrEvents = new Object3D();
    const mockRenderer = {
      xr: {
        addEventListener: (t, fn) => xrEvents.addEventListener(t, fn),
        removeEventListener: (t, fn) => xrEvents.removeEventListener(t, fn),
        getSession: () => null,
      },
    };
    const light = new XREstimatedLight(mockRenderer, true);
    expect(light.directionalLight).toBeTruthy();
    expect(light.lightProbe).toBeTruthy();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    light.addEventListener("estimationstart", onStart);
    light.addEventListener("estimationend", onEnd);
    xrEvents.dispatchEvent({ type: "sessionstart" });
    xrEvents.dispatchEvent({ type: "sessionend" });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);

    light.applyEstimate({
      primaryLightDirection: { x: 0, y: 1, z: 0, w: 0 },
      primaryLightIntensity: { x: 2, y: 1.5, z: 1, w: 1 },
      sphericalHarmonicsCoefficients: new Float32Array(27).fill(0.2),
    });
    expect(light.directionalLight.intensity).toBeGreaterThan(0);
    expect(light.lightProbe.sh.coefficients[0].x).toBeCloseTo(0.2, 5);
    light.dispose();
  });

  it("XRPlanes builds triangulated meshes for detected planes and cleans up removed ones", () => {
    const mockRenderer = { xr: {} };
    const planes = new XRPlanes(mockRenderer);
    const planeA = {
      orientation: "horizontal",
      semanticLabel: "floor",
      polygon: [
        { x: -1, y: 0, z: -1 },
        { x: 1, y: 0, z: -1 },
        { x: 1, y: 0, z: 1 },
        { x: -1, y: 0, z: 1 },
      ],
    };
    planes.updatePlanes([planeA]);
    expect(planes.children).toHaveLength(1);
    planes.updatePlanes([]);
    expect(planes.children).toHaveLength(0);
    planes.dispose();
  });

  it("setupWebGLXRFallback configures stereo/inline fallback cleanly", () => {
    const renderCalls = [];
    const mockRenderer = {
      xr: { enabled: false },
      setSize: vi.fn(),
      render: (scene, camera) => renderCalls.push({ scene, camera }),
    };
    const handle = setupWebGLXRFallback(mockRenderer, {
      width: 640,
      height: 360,
    });
    expect(handle.enabled).toBe(true);
    handle.resize(800, 600);
    expect(mockRenderer.setSize).toHaveBeenCalledWith(800, 600);
    handle.render({}, {});
    expect(renderCalls).toHaveLength(1);
    handle.dispose();
    expect(handle.enabled).toBe(false);
  });
});

describe("three/addons/loaders/GLTFGaussianSplatLoaderExtension", () => {
  const KHR = "KHR_gaussian_splatting";
  const attribute = (values, size) =>
    new BufferAttribute(new Float32Array(values), size);
  const splatPrimitive = (extra = {}, extension = {}) => ({
    mode: 0,
    extensions: {
      [KHR]: {
        kernel: "ellipse",
        colorSpace: "srgb_rec709_display",
        ...extension,
      },
    },
    attributes: {
      POSITION: 0,
      [`${KHR}:SCALE`]: 1,
      [`${KHR}:ROTATION`]: 2,
      [`${KHR}:OPACITY`]: 3,
      [`${KHR}:SH_DEGREE_0_COEF_0`]: 4,
      ...extra,
    },
  });
  const half = Math.SQRT1_2;
  const accessors = [
    attribute([0, 0, 0, 1, 2, 3], 3),
    attribute([2, 1, 1, 1, 1, 1], 3),
    // A quarter turn about Z moves the long axis from X to Y.
    attribute([0, 0, half, half, 0, 0, 0, 1], 4),
    attribute([1, 0.5], 1),
    attribute([10, 0, -10, 0, 0, 0], 3),
    attribute([1, 2, 3, 4, 5, 6], 3),
    attribute([0], 1),
  ];
  const extensionFor = (...primitives) =>
    new GLTFGaussianSplatLoaderExtension({
      json: { meshes: [{ name: "Cloud", primitives }, { primitives }] },
      getDependency: async (_type, index) => accessors[index],
    });

  it("decodes the attributes that KHR_gaussian_splatting defines", async () => {
    const extension = extensionFor(splatPrimitive());
    expect(extension.name).toBe(KHR);
    const splat = await extension.loadMesh(0);
    expect(splat).toBeInstanceOf(GaussianSplat);
    expect(splat.name).toBe("Cloud");
    expect((await extension.loadMesh(1)).name).toBe("mesh_1");
    expect(splat.userData.gltfExtensions[KHR].kernel).toBe("ellipse");

    const { positions, covariances, colors, colorSpace } = splat.native.splats;
    expect([...positions]).toEqual([0, 0, 0, 1, 2, 3]);
    expect(covariances[0]).toBeCloseTo(1, 5);
    expect(covariances[3]).toBeCloseTo(4, 5);
    expect([...colors]).toEqual([255, 128, 0, 255, 128, 128, 128, 128]);
    expect(colorSpace).toBe("srgb_rec709_display");
  });

  it("keeps higher harmonics in coefficient order and groups primitives", async () => {
    const first = Object.fromEntries(
      [0, 1, 2].map((k) => [`${KHR}:SH_DEGREE_1_COEF_${k}`, 5]),
    );
    const group = await extensionFor(
      splatPrimitive(first),
      splatPrimitive(),
    ).loadMesh(0);
    expect(group.isGroup).toBe(true);
    expect(group.children).toHaveLength(2);
    const source = group.children[0].native.splats;
    expect(source.sphericalHarmonicsDegree).toBe(1);
    expect([...source.sphericalHarmonics.slice(0, 6)]).toEqual([
      10, 0, -10, 1, 2, 3,
    ]);
  });

  it("returns null without splats and rejects what it cannot decode", async () => {
    const plain = { mode: 4, attributes: { POSITION: 0 } };
    expect(await extensionFor(plain).loadMesh(0)).toBeNull();
    expect(await extensionFor(plain).loadMesh(9)).toBeNull();
    const compressed = {
      mode: 0,
      extensions: { KHR_spz_gaussian_splats_compression: {} },
      attributes: { POSITION: 0 },
    };
    expect(await extensionFor(compressed).loadMesh(0)).toBeNull();

    const rejects = (message, ...primitives) =>
      expect(extensionFor(...primitives).loadMesh(0)).rejects.toThrow(message);
    await rejects("cannot mix", splatPrimitive(), plain);
    await rejects("POINTS", { ...splatPrimitive(), mode: 4 });
    await rejects("kernel", splatPrimitive({}, { kernel: "box" }));
    await rejects("projection", splatPrimitive({}, { projection: "ortho" }));
    await rejects("sortingMethod", splatPrimitive({}, { sortingMethod: "z" }));
    await rejects("colorSpace", splatPrimitive({}, { colorSpace: undefined }));
    await rejects(
      "ROTATION is required",
      splatPrimitive({ [`${KHR}:ROTATION`]: undefined }),
    );
    await rejects(
      "OPACITY does not",
      splatPrimitive({ [`${KHR}:OPACITY`]: 6 }),
    );
    await rejects(
      "SH_DEGREE_1_COEF_1 is required",
      splatPrimitive({ [`${KHR}:SH_DEGREE_1_COEF_0`]: 5 }),
    );
  });
});

describe("WebXR add-on branches", () => {
  it("covers branch edge-cases in OculusHandPointerModel, XRControllerModelFactory, and XRPlanes", () => {
    // OculusHandPointerModel auto-create cursor, idempotent createPointer, unpinch hysteresis, default recursive, double dispose
    const hand = makeMockHandController();
    const controller = new Object3D();
    const pointer = new OculusHandPointerModel(hand, controller);
    pointer.setCursor(1.2);
    pointer.createPointer();
    pointer.updateMatrixWorld(true);
    expect(pointer.isPinched()).toBe(true);
    hand.joints["index-finger-tip"].position.set(1, 0, -0.5);
    pointer.updateMatrixWorld(true);
    expect(pointer.isPinched()).toBe(false);
    expect(pointer.intersectObject(new Object3D())).toEqual([]);
    expect(pointer.checkIntersections([new Object3D()])).toEqual([]);
    pointer.dispose();
    pointer.dispose();

    // XRControllerModelFactory missing data, minimal data, empty gamepad, onLoad callback
    const onLoad = vi.fn();
    const factory = new XRControllerModelFactory(null, onLoad);
    const ctrl = new Object3D();
    const cModel = factory.createControllerModel(ctrl);
    ctrl.dispatchEvent({ type: "connected" });
    ctrl.dispatchEvent({ type: "connected", data: {} });
    cModel.updateMatrixWorld(true);
    expect(onLoad).toHaveBeenCalledTimes(1);
    ctrl.dispatchEvent({ type: "connected", data: { gamepad: {} } });
    cModel.updateMatrixWorld(true);
    expect(cModel.motionController.values.trigger).toBe(0);

    // XRPlanes degenerate polygon, vertical plane without label, update existing plane, dispose with active planes
    const planes = new XRPlanes({});
    const vertPlane = {
      orientation: "vertical",
      polygon: [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 },
        { x: 1, y: 1, z: 0 },
      ],
    };
    const degenPlane = { polygon: [{ x: 0, y: 0, z: 0 }] };
    planes.updatePlanes([degenPlane, vertPlane]);
    expect(planes.children).toHaveLength(1);
    expect(planes.children[0].name).toBe("xr-plane");
    planes.updatePlanes([vertPlane]);
    expect(planes.children).toHaveLength(1);
    planes.dispose();
    expect(planes.children).toHaveLength(0);

    // OculusHandModel disconnected, untracked joints, onPress/onHover, non-intersecting checkButton
    const emptyCtrl = new Object3D();
    const emptyHand = new OculusHandModel(emptyCtrl);
    expect(emptyHand.getPointerPosition()).toBeNull();
    expect(emptyHand.intersectBoxObject(new Object3D())).toBe(false);
    emptyHand.checkButton(new Object3D());
    emptyCtrl.dispatchEvent({ type: "connected", data: { hand: {} } });
    emptyCtrl.dispatchEvent({ type: "disconnected" });
    expect(emptyHand.visible).toBe(false);
    const trackedCtrl = makeMockHandController();
    const trackedHand = new OculusHandModel(trackedCtrl);
    const pressBtn = new Mesh(
      new BoxGeometry(0.2, 0.2, 0.2),
      new MeshBasicMaterial(),
    );
    pressBtn.position.set(0, 0, -0.5);
    pressBtn.updateMatrixWorld(true);
    const onHover = vi.fn();
    const onPress = vi.fn();
    pressBtn.onHover = onHover;
    pressBtn.onPress = onPress;
    trackedHand.checkButton(pressBtn);
    expect(onHover).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);

    // XREstimatedLight environmentEstimation=false + empty applyEstimate
    const bareLight = new XREstimatedLight({}, false);
    bareLight.applyEstimate({});
    bareLight.dispose();

    // setupWebGLXRFallback default options + post-dispose no-op resize/render
    const bareHandle = setupWebGLXRFallback({});
    bareHandle.dispose();
    bareHandle.resize(100, 100);
    bareHandle.render({}, {});
    expect(bareHandle.enabled).toBe(false);
  });
});
