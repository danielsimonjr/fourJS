import { describe, expect, it, vi } from "vitest";
import { WebglRenderer } from "@fourjs/render-webgl";
import {
  BatchedMesh,
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  LightProbe,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshToonMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RenderTarget,
  Scene,
  Texture,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderer,
} from "../src/compat/three.js";
import { SelectionBox } from "../src/compat/addons/interactive/SelectionBox.js";
import { SelectionHelper } from "../src/compat/addons/interactive/SelectionHelper.js";
import { InteractiveGroup } from "../src/compat/addons/interactive/InteractiveGroup.js";
import { HTMLMesh } from "../src/compat/addons/interactive/HTMLMesh.js";
import { StereoEffect } from "../src/compat/addons/effects/StereoEffect.js";
import { AnaglyphEffect } from "../src/compat/addons/effects/AnaglyphEffect.js";
import { ParallaxBarrierEffect } from "../src/compat/addons/effects/ParallaxBarrierEffect.js";
import { OutlineEffect } from "../src/compat/addons/effects/OutlineEffect.js";
import { SkyMesh } from "../src/compat/addons/objects/SkyMesh.js";
import { WaterMesh } from "../src/compat/addons/objects/WaterMesh.js";
import { WaterMesh as Water2Mesh } from "../src/compat/addons/objects/Water2Mesh.js";
import {
  LensflareElement,
  LensflareMesh,
} from "../src/compat/addons/objects/LensflareMesh.js";
import { LightProbeHelper } from "../src/compat/addons/helpers/LightProbeHelperGPU.js";
import { TextureHelper } from "../src/compat/addons/helpers/TextureHelperGPU.js";
import { ShadowMapViewer } from "../src/compat/addons/utils/ShadowMapViewerGPU.js";
import { LDrawUtils } from "../src/compat/addons/utils/LDrawUtils.js";
import { Gyroscope } from "../src/compat/addons/misc/Gyroscope.js";
import { TubePainter } from "../src/compat/addons/misc/TubePainter.js";
import { WebXRController as NativeWebXRController } from "../src/webxr-input.js";

describe("three/addons/interactive/* (4/4 complete)", () => {
  it("selects visible meshes inside an NDC marquee with SelectionBox", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    const inside = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    inside.position.set(0, 0, 0);
    const outside = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    outside.position.set(20, 0, 0);
    scene.add(inside, outside);
    scene.updateMatrixWorld(true);

    const box = new SelectionBox(camera, scene);
    box.startPoint.set(-0.5, 0.5, 0.5);
    box.endPoint.set(0.5, -0.5, 0.5);
    const selected = box.select();
    expect(selected).toContain(inside);
    expect(selected).not.toContain(outside);

    inside.geometry.dispose();
    inside.material.dispose();
    outside.geometry.dispose();
    outside.material.dispose();
    camera.dispose();
    scene.dispose();
  });

  it("records selected instances and clears their ids on the next query", () => {
    const scene = new Scene();
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
    camera.position.z = 5;
    const instances = new InstancedMesh(
      new BoxGeometry(),
      new MeshBasicMaterial(),
      2,
    );
    instances.setMatrixAt(0, new Matrix4());
    instances.setMatrixAt(1, new Matrix4().makeTranslation(10, 0, 0));
    scene.add(instances);
    const box = new SelectionBox(camera, scene, 20);
    box.select(new Vector3(-0.5, 0.5), new Vector3(0.5, -0.5));
    expect(box.instances[instances.uuid]).toEqual([0]);
    box.select(new Vector3(0.7, 0.8), new Vector3(0.8, 0.7));
    expect(box.instances).toEqual({});
  });

  it("reports live batch ids using the compatibility mesh uuid", () => {
    const scene = new Scene();
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
    camera.position.z = 5;
    const geometry = new BoxGeometry();
    const batch = new BatchedMesh(3, 24, 36);
    const shape = batch.addGeometry(geometry);
    const deleted = batch.addInstance(shape);
    const outside = batch.addInstance(shape);
    const inside = batch.addInstance(shape);
    batch.deleteInstance(deleted);
    batch.setMatrixAt(outside, new Matrix4().makeTranslation(10, 0, 0));
    scene.add(batch);
    const box = new SelectionBox(camera, scene);
    expect(box.select(new Vector3(-0.5, 0.5), new Vector3(0.5, -0.5))).toEqual(
      [],
    );
    expect(box.batches[batch.uuid]).toEqual([inside]);
    expect(box.instances).toEqual({});
    box.select(new Vector3(0.7, 0.8), new Vector3(0.8, 0.7));
    expect(box.batches[batch.uuid]).toEqual([]);
    scene.remove(batch);
    box.select();
    expect(box.batches).toEqual({});
    batch.dispose();
    batch.material.dispose();
    geometry.dispose();
  });

  it("tracks DOM drag box geometry and disposes listeners in SelectionHelper", () => {
    const listeners = new Map();
    const div = {
      classList: { add: vi.fn() },
      style: {},
      parentElement: { removeChild: vi.fn() },
    };
    const body = { appendChild: vi.fn() };
    const domElement = {
      parentElement: body,
      ownerDocument: { createElement: () => div },
      addEventListener: (t, fn) => listeners.set(t, fn),
      removeEventListener: vi.fn((t) => listeners.delete(t)),
    };
    const helper = new SelectionHelper({ domElement }, "selectBox");
    expect(helper.isDown).toBe(false);
    helper.enabled = false;
    listeners.get("pointerdown")({ clientX: 10, clientY: 20 });
    listeners.get("pointermove")({ clientX: 50, clientY: 80 });
    expect(helper.isDown).toBe(false);
    helper.enabled = true;
    listeners.get("pointerdown")({ clientX: 10, clientY: 20 });
    expect(helper.isDown).toBe(true);
    listeners.get("pointermove")({ clientX: 50, clientY: 80 });
    expect(div.style.left).toBe("10px");
    expect(div.style.top).toBe("20px");
    expect(div.style.width).toBe("40px");
    expect(div.style.height).toBe("60px");
    listeners.get("pointerup")({});
    expect(helper.isDown).toBe(false);
    listeners.get("pointerdown")({ clientX: 10, clientY: 20 });
    listeners.get("pointercancel")({});
    expect(helper.isDown).toBe(false);
    helper.dispose();
    expect(domElement.removeEventListener).toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it("uses containing block coordinates for a scaled marquee overlay", () => {
    const containingBlock = {
      offsetWidth: 100,
      offsetHeight: 100,
      clientLeft: 2,
      clientTop: 3,
      scrollLeft: 5,
      scrollTop: 7,
      getBoundingClientRect: () => ({
        left: 100,
        top: 200,
        width: 200,
        height: 300,
      }),
    };
    const div = {
      classList: { add: vi.fn() },
      style: {},
      offsetParent: containingBlock,
      parentElement: null,
    };
    const helper = new SelectionHelper(
      {
        domElement: {
          parentElement: { appendChild: vi.fn() },
          ownerDocument: { createElement: () => div },
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      },
      "selectBox",
    );
    helper.onSelectStart({ clientX: 120, clientY: 230 });
    helper.onSelectMove({ clientX: 160, clientY: 290 });
    expect(div.style).toMatchObject({
      left: "13px",
      top: "14px",
      width: "20px",
      height: "20px",
    });
  });

  it.each(["pointerleave", "pointercancel", "lostpointercapture", "dispose"])(
    "ends a marquee drag on %s",
    (end) => {
      const listeners = new Map();
      const div = {
        classList: { add: vi.fn() },
        style: {},
        parentElement: null,
      };
      const parent = {
        appendChild: () => {
          div.parentElement = parent;
        },
        removeChild: () => {
          div.parentElement = null;
        },
      };
      const helper = new SelectionHelper(
        {
          domElement: {
            parentElement: parent,
            ownerDocument: { createElement: () => div },
            addEventListener: (type, fn) => listeners.set(type, fn),
            removeEventListener: (type) => listeners.delete(type),
          },
        },
        "selectBox",
      );
      const start = { clientX: 20, clientY: 30 };
      const move = listeners.get("pointermove");
      listeners.get("pointerdown")(start);
      move({ clientX: 40, clientY: 60 });
      expect(div.parentElement).toBe(parent);
      if (end === "dispose") helper.dispose();
      else listeners.get(end)?.(start);
      expect(helper.isDown).toBe(false);
      expect(div.parentElement).toBeNull();
      move({ clientX: 60, clientY: 90 });
      expect(div.style.width).toBe("20px");
      helper.dispose();
      expect(listeners.size).toBe(0);
    },
  );

  it("wraps native InteractiveGroup and exposes HTMLMesh constructor", () => {
    const group = new InteractiveGroup();
    expect(group.isGroup).toBe(true);
    expect(typeof group.listenToPointerEvents).toBe("function");
    expect(typeof group.listenToXRControllerEvents).toBe("function");
    expect(typeof group.onPointerEvent).toBe("function");
    expect(typeof group.onXRControllerEvent).toBe("function");
    expect(typeof group.disconnect).toBe("function");
    expect(typeof group.disconnectXrControllerEvents).toBe("function");
    expect(typeof group.disconnectionPointerEvents).toBe("function");
    group.disconnect();
    group.dispose();
    expect(typeof HTMLMesh).toBe("function");
  });

  it("picks using the target from a single XR controller event", () => {
    const group = new InteractiveGroup();
    const mesh = new Mesh(new PlaneGeometry(), new MeshBasicMaterial());
    group.add(mesh);
    const ray = new Group();
    ray.position.z = 5;
    const listener = vi.fn();
    mesh.addEventListener("click", listener);
    group.onXRControllerEvent({ type: "select", target: ray });
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0].target).toBe(mesh);
  });

  it("dispatches pointer and controller hits on the selected compatibility mesh", () => {
    const group = new InteractiveGroup();
    const mesh = new Mesh(new PlaneGeometry(), new MeshBasicMaterial());
    group.add(mesh);
    const camera = new PerspectiveCamera();
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const handlers = new Map();
    group.listenToPointerEvents(
      {
        domElement: {
          getBoundingClientRect: () => ({
            left: 0,
            top: 0,
            width: 100,
            height: 100,
          }),
          addEventListener: (type, handle) => handlers.set(type, handle),
          removeEventListener: (type) => handlers.delete(type),
        },
      },
      camera,
    );
    const listener = vi.fn(({ target, data }) => {
      expect(target).toBe(mesh);
      expect(data.x).toBeCloseTo(0.5);
      expect(data.y).toBeCloseTo(0.5);
    });
    mesh.addEventListener("click", listener);
    group.onPointerEvent({
      type: "click",
      clientX: 50,
      clientY: 50,
      stopPropagation: vi.fn(),
    });
    expect(listener).toHaveBeenCalledTimes(1);

    const ray = new Group();
    ray.position.z = 5;
    group.listenToXRControllerEvents(ray);
    ray.native.emit("xrinteraction", "select");
    group.onXRControllerEvent("select", ray);
    expect(listener).toHaveBeenCalledTimes(3);
    const controller = new NativeWebXRController({});
    group.listenToXRControllerEvents(controller);
    group.listenToXRControllerEvents({ native: controller });
    group.onXRControllerEvent("select", ray.native);
    expect(listener).toHaveBeenCalledTimes(4);
    group.disconnectXrControllerEvents();
    ray.native.emit("xrinteraction", "select");
    expect(listener).toHaveBeenCalledTimes(4);
    group.listenToXRControllerEvents(ray);
    group.disconnectionPointerEvents();
    expect(handlers.size).toBe(0);
    group.dispose();
    expect(handlers.size).toBe(0);
    ray.native.emit("xrinteraction", "select");
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe("three/addons/effects/* (5/5 complete)", () => {
  it("submits both stereo eyes in one draw at drawing-buffer resolution", () => {
    const backend = WebglRenderer.prototype;
    const canvas = { width: 53, height: 20, getContext: () => null };
    vi.spyOn(backend, "initialize").mockResolvedValue();
    vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
    vi.spyOn(backend, "capabilities", "get").mockReturnValue({
      floatRenderTargets: false,
    });
    const draw = vi.spyOn(backend, "render").mockImplementation(() => {});
    vi.spyOn(backend, "resize").mockImplementation(
      (width, height, resolution) => {
        canvas.width = Math.round(width * resolution);
        canvas.height = Math.round(height * resolution);
      },
    );
    vi.spyOn(backend, "renderEffect").mockImplementation(() => {});
    try {
      const renderer = new WebGLRenderer({ canvas });
      renderer.setPixelRatio(1.5);
      renderer.autoClear = false;
      const effect = new StereoEffect(renderer);
      effect.setSize(53, 20);
      effect.setEyeSeparation(0.08);
      const scene = new Scene();
      const camera = new PerspectiveCamera(60, 53 / 20, 0.1, 100);
      effect.render(scene, camera);

      expect(draw).toHaveBeenCalledTimes(1);
      const views = draw.mock.calls[0][1];
      expect(views).toMatchObject([
        { x: 0, y: 0, width: 39, height: 30, normalized: false },
        { x: 39, y: 0, width: 40, height: 30, normalized: false },
      ]);
      expect(views[0].camera.position.x).toBeCloseTo(-0.04);
      expect(views[1].camera.position.x).toBeCloseTo(0.04);
      expect(views.every((view) => view.clearColor === undefined)).toBe(true);
      expect(renderer.autoClear).toBe(false);

      const target = new RenderTarget(31, 15);
      renderer.setRenderTarget(target);
      effect.render(scene, camera);
      expect(draw.mock.calls[1][1]).toMatchObject([
        { x: 0, y: 0, width: 15, height: 15, normalized: false },
        { x: 15, y: 0, width: 16, height: 15, normalized: false },
      ]);
      renderer.setRenderTarget(null);
      target.dispose();
      scene.dispose();
      camera.dispose();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("renders AnaglyphEffect, ParallaxBarrierEffect, and OutlineEffect", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshToonMaterial());
    scene.add(mesh);

    let target = null;
    const fakeRenderer = {
      autoClear: false,
      render: vi.fn(),
      setSize: vi.fn(),
      getPixelRatio: () => 1,
      getRenderTarget: () => target,
      setRenderTarget: (value) => {
        target = value;
      },
      getDrawingBufferSize: (size) => size.set(65, 63),
      native: {
        renderEffect: vi.fn(),
      },
    };

    const anaglyph = new AnaglyphEffect(fakeRenderer, 32, 32);
    anaglyph.setSize(16, 16);
    anaglyph.render(scene, camera);
    expect(fakeRenderer.native.renderEffect).toHaveBeenCalledTimes(1);
    expect(
      fakeRenderer.render.mock.calls.map(([, eye]) => eye.position.x),
    ).toEqual([-0.032, 0.032]);
    expect(target).toBeNull();
    anaglyph.dispose();

    const barrier = new ParallaxBarrierEffect(fakeRenderer, 32, 32);
    barrier.setSize(0.5, 16.8);
    barrier.render(scene, camera);
    const effects = fakeRenderer.native.renderEffect.mock.calls;
    expect(effects[1][0].effect.uniforms.outputHeight).toBe(63);
    const destination = new RenderTarget(19, 17);
    target = destination;
    barrier.render(scene, camera);
    expect(effects[2][0].target).toBe(destination.native);
    expect(effects[2][0].effect.uniforms.outputHeight).toBe(17);
    expect(target).toBe(destination);
    fakeRenderer.render.mockImplementationOnce(() => {
      throw Error("draw");
    });
    expect(() => barrier.render(scene, camera)).toThrow("draw");
    expect(target).toBe(destination);
    expect(fakeRenderer.autoClear).toBe(false);
    destination.dispose();
    const cube = new WebGLCubeRenderTarget(8);
    target = cube;
    expect(() => barrier.render(scene, camera)).toThrow(/2D render target/);
    cube.dispose();
    barrier.dispose();

    const outline = new OutlineEffect(fakeRenderer, {
      defaultThickness: 0.005,
      defaultColor: [0, 0, 0],
      defaultAlpha: 1,
    });
    const renderOutline = vi.fn(() => {
      expect(mesh.native.children).toHaveLength(1);
      throw Error("draw");
    });
    fakeRenderer.render = renderOutline;
    expect(() => outline.render(scene, camera)).toThrow("draw");
    expect(mesh.native.children).toHaveLength(0);
    expect(outline.enabled).toBe(true);
    outline.enabled = false;
    fakeRenderer.render = vi.fn();
    outline.setSize(19, 17);
    outline.render(scene, camera);
    expect(fakeRenderer.render).toHaveBeenCalledWith(scene, camera);
    outline.dispose();

    mesh.geometry.dispose();
    mesh.material.dispose();
    camera.dispose();
    scene.dispose();
  });

  it.each([
    { name: "AnaglyphEffect", Effect: AnaglyphEffect },
    { name: "ParallaxBarrierEffect", Effect: ParallaxBarrierEffect },
  ])(
    "$name resizes the renderer and both eye targets at pixel ratio two",
    ({ Effect }) => {
      const eyes = [];
      let target = null;
      const renderer = {
        autoClear: true,
        setSize: vi.fn(),
        getPixelRatio: () => 2,
        getDrawingBufferSize: (size) => size.set(1280, 720),
        getRenderTarget: () => target,
        setRenderTarget: (value) => {
          target = value;
        },
        render: () => eyes.push([target.width, target.height]),
        native: { renderEffect: vi.fn() },
      };
      const effect = new Effect(renderer, 32, 32);
      const scene = new Scene();
      const camera = new PerspectiveCamera();
      effect.render(scene, camera);
      expect(eyes).toEqual([
        [32, 32],
        [32, 32],
      ]);
      effect.setSize(640, 360);
      effect.render(scene, camera);
      expect(renderer.setSize).toHaveBeenCalledWith(640, 360);
      expect(eyes.slice(2)).toEqual([
        [1280, 720],
        [1280, 720],
      ]);
      expect(target).toBeNull();
      effect.dispose();
    },
  );

  it("renders only outlines and restores the renderer and scene after a draw error", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const mesh = new Mesh(new BoxGeometry(), new MeshToonMaterial());
    const background = new Color(0xffffff);
    scene.add(mesh);
    scene.background = background;
    const layers = mesh.native.layers;
    const renderer = {
      autoClear: true,
      shadowMap: { enabled: true },
      render: vi.fn(),
    };
    renderer.render.mockImplementation(() => {
      expect(renderer.autoClear).toBe(false);
      expect(renderer.shadowMap.enabled).toBe(false);
      expect(scene.background).toBeNull();
      expect(mesh.native.material.colorWrite).toBe(false);
      expect(mesh.native.material.depthWrite).toBe(true);
      expect(mesh.native.children[0].material.colorWrite).toBe(true);
      expect(mesh.native.children[0].layers).toBe(layers);
      throw Error("outline draw");
    });
    const effect = new OutlineEffect(renderer);
    expect(() => effect.renderOutline(scene, camera)).toThrow("outline draw");
    expect(renderer.autoClear).toBe(true);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(scene.background).toBe(background);
    expect(mesh.native.layers).toBe(layers);
    expect(mesh.native.material.colorWrite).toBe(true);
    expect(mesh.native.children).toHaveLength(0);
    effect.dispose();
  });

  it.each([false, true])(
    "respects defaultKeepAlive=%s for detached hulls",
    (keepAlive) => {
      const scene = new Scene();
      const camera = new PerspectiveCamera();
      const mesh = new Mesh(new BoxGeometry(), new MeshToonMaterial());
      const hulls = [];
      const renderer = { render: () => hulls.push(mesh.native.children[0]) };
      const effect = new OutlineEffect(renderer, {
        defaultKeepAlive: keepAlive,
      });
      scene.add(mesh);
      effect.render(scene, camera);
      scene.remove(mesh);
      effect.render(scene, camera);
      scene.add(mesh);
      effect.render(scene, camera);
      expect(hulls[0]).toBeDefined();
      expect(hulls[1]).toBeUndefined();
      expect(hulls[2]).toBeDefined();
      expect(hulls[2] === hulls[0]).toBe(keepAlive);
      expect(mesh.native.children).toHaveLength(0);
      effect.dispose();
    },
  );
});

describe("three/addons/{objects,helpers,utils,misc}/* native-backed routes", () => {
  it("preserves LDraw meshes when their layouts cannot be merged", () => {
    const group = new Group();
    const material = new MeshStandardMaterial();
    const indexed = new BoxGeometry();
    const unindexed = indexed.toNonIndexed();
    const first = new Mesh(indexed, material);
    const second = new Mesh(unindexed, material);
    second.position.x = 7;
    group.add(first, second);

    const result = LDrawUtils.mergeObject(group);
    expect(result.children).toHaveLength(2);
    const positions = result.children.flatMap((mesh) =>
      Array.from(mesh.geometry.getAttribute("position").array),
    );
    expect(Math.max(...positions)).toBeCloseTo(7.5);
    expect(second.position.x).toBe(7);
    expect(group.children).toEqual([first, second]);
  });

  it("preserves the effective draw ranges of indexed and non-indexed LDraw meshes", () => {
    for (const geometry of [
      new BoxGeometry(),
      new BoxGeometry().toNonIndexed(),
    ]) {
      const group = new Group();
      const material = new MeshStandardMaterial();
      const first = new Mesh(geometry, material);
      const second = new Mesh(geometry.clone(), material);
      first.geometry.setDrawRange(0, 3);
      second.geometry.setDrawRange(3, 3);
      second.position.x = 7;
      group.add(first, second);
      const result = LDrawUtils.mergeObject(group);
      expect(
        result.children.map((mesh) => mesh.geometry.drawRange),
      ).toMatchObject([
        { start: 0, count: 3 },
        { start: 3, count: 3 },
      ]);
      expect(
        Math.max(...result.children[1].geometry.getAttribute("position").array),
      ).toBeCloseTo(7.5);
    }
  });

  it("copies the TubePainter color into newly painted vertices", () => {
    const painter = new TubePainter();
    const color = new Color(0xff0000);
    painter.setColor(color);
    color.set(0x0000ff);
    painter.stroke(new Vector3(), new Vector3(0, 1, 0));
    painter.setColor(new Color(0x00ff00));
    painter.stroke(new Vector3(1, 0, 0), new Vector3(1, 1, 0));
    painter.update();
    const colors = painter.mesh.geometry.getAttribute("color");
    expect(Array.from(colors.array.slice(0, 3))).toEqual([1, 0, 0]);
    expect(Array.from(colors.array.slice(-3))).toEqual([0, 1, 0]);
  });

  it("constructs SkyMesh, WaterMesh, Water2Mesh, LensflareMesh, GPU helpers, LDrawUtils, Gyroscope, and TubePainter", () => {
    const sky = new SkyMesh();
    expect(sky.isSky).toBe(true);
    sky.dispose();

    const plane = new PlaneGeometry(10, 10);
    const w1 = new WaterMesh(plane);
    expect(w1.isWater).toBe(true);
    w1.dispose();
    const w2 = new Water2Mesh(plane);
    expect(w2.isWater).toBe(true);
    w2.dispose();
    plane.dispose();

    const flare = new LensflareMesh();
    const tex = new Texture();
    flare.addElement(new LensflareElement(tex, 64, 0));
    expect(flare.isLensflare).toBe(true);
    flare.dispose();

    const probe = new LightProbe();
    const probeHelper = new LightProbeHelper(probe, 1);
    expect(probeHelper.lightProbe).toBe(probe);
    probeHelper.dispose();

    const texHelper = new TextureHelper(tex, 2, 2);
    expect(texHelper.texture).toBe(tex);
    texHelper.dispose();

    const smv = new ShadowMapViewer({ shadow: { map: null } });
    expect(smv.enabled).toBe(true);

    const group = new Group();
    const matA = new MeshStandardMaterial({ color: 0xff0000 });
    const m1 = new Mesh(new BoxGeometry(1, 1, 1), matA);
    const m2 = new Mesh(new BoxGeometry(1, 1, 1), matA);
    m2.position.set(2, 0, 0);
    group.add(m1, m2);
    const merged = LDrawUtils.mergeObject(group);
    expect(merged.children.length).toBe(1);
    m1.geometry.dispose();
    m2.geometry.dispose();
    matA.dispose();

    const parent = new Group();
    parent.position.set(1, 2, 3);
    parent.rotation.set(0.5, 0.7, 0.2);
    const gyro = new Gyroscope();
    parent.add(gyro);
    parent.updateMatrixWorld(true);
    const pos = new Vector3().setFromMatrixPosition(gyro.matrixWorld);
    expect(pos.x).toBeCloseTo(1, 5);
    expect(pos.y).toBeCloseTo(2, 5);
    expect(pos.z).toBeCloseTo(3, 5);
    // World rotation of Gyroscope cancels parent's rotation (stays identity).
    expect(gyro.matrixWorld.elements[0]).toBeCloseTo(1, 4);
    expect(gyro.matrixWorld.elements[5]).toBeCloseTo(1, 4);
    expect(gyro.matrixWorld.elements[10]).toBeCloseTo(1, 4);

    const painter = new TubePainter();
    painter.update();
    expect(() => painter.setSize(0)).toThrow(RangeError);
    painter.setSize(2);
    painter.moveTo(new Vector3(0, 0, 0));
    painter.lineTo(new Vector3(0, 1, 0));
    painter.lineTo(new Vector3(1, 1, 0));
    painter.stroke(new Vector3(2, 1, 0), new Vector3(2, 2, 0));
    painter.update();
    expect(
      painter.mesh.geometry.getAttribute("position").count,
    ).toBeGreaterThan(0);
    painter.mesh.geometry.dispose();
    painter.mesh.material.dispose();
    tex.dispose();
  });
});
