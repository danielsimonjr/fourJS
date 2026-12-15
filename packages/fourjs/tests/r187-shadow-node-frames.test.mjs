import * as T from "three/webgpu";
import { uniform } from "three/tsl";
import { it, expect, vi } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  Scene,
  SpotLight,
  PointLight,
  DirectionalLight,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  collectSceneLights,
  createSceneLights,
  ShadowView,
  SHADOW_CUBE_FACES,
  setVarianceShadows,
  Mesh,
} from "@fourjs/render";
import {
  WebgpuRenderer,
  SHADOW_LIGHT_UNIFORM_BYTES,
  SHADOW_PARAMS_OFFSET,
  writeShadowUniforms,
} from "@fourjs/render-webgpu";
import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

function close(a, b) {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));
}

function shadowFrame(light, type = T.PCFShadowMap) {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 64, height: 64, style: {} },
  });
  renderer.hasCompatibility = () => false;
  renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: (g) => g };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = type;
  light.castShadow = true;
  light.updateMatrixWorld();
  light.shadow.mapSize.set(64, 64);
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  mesh.receiveShadow = mesh.castShadow = true;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera();
  scene.add(mesh, light);
  const b = new T.WGSLNodeBuilder(mesh, renderer);
  b.scene = scene;
  b.camera = camera;
  b.lightsNode = new T.LightsNode();
  b.lightsNode.setLights([light]);
  b.build();
  const node = b.updateBeforeNodes.find((n) => n instanceof T.ShadowNode);
  const analytic = b.updateNodes.find(
    (n) => n.light === light && n.isAnalyticLightNode,
  );
  const frame = { renderer, scene, camera, frameId: 1 };
  const passes = [],
    events = [];
  mesh.onBeforeShadow = () => events.push("before");
  mesh.onAfterShadow = () => events.push("after");
  renderer.renderObject = (object) => events.push(object);
  renderer.clear = vi.fn();
  renderer.render = (obj, eye) => {
    const entry = {
      target: renderer.getRenderTarget(),
      face: renderer.getActiveCubeFace(),
      material: obj.overrideMaterial ?? obj.material,
      direction: eye.getWorldDirection(new T.Vector3()).toArray(),
      position: eye.position.toArray(),
      up: eye.up.toArray(),
      far: eye.far,
      layers: eye.layers.mask,
    };
    passes.push(entry);
    if (obj === scene) {
      const submit = renderer.getRenderObjectFunction();
      for (const item of scene.children)
        if (item.isMesh) submit(item, scene, eye, item.geometry, item.material);
    }
  };
  return {
    renderer,
    light,
    scene,
    camera,
    node,
    analytic,
    frame,
    passes,
    events,
    mesh,
    dispose() {
      node.dispose();
      analytic.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
      light.dispose();
    },
  };
}

it("projects the textured spotlight coordinate through a refreshed shadow matrix and divides by w", () => {
  const source = new T.SpotLight(0xffffff, 1, 20, 0.6);
  source.map = new T.Texture();
  const node = new T.SpotLightNode(source);
  const properties = {};
  const position = uniform(new T.Vector3());
  const builder = {
    context: { positionWorld: position },
    getNodeProperties: () => properties,
  };
  const coord = node.getLightCoord(builder);
  expect(node.getLightCoord(builder)).toBe(coord);
  expect(coord.op).toBe("/");
  expect(coord.aNode.components).toBe("xyz");
  expect(coord.bNode.components).toBe("w");
  const projection = coord.aNode.node;
  expect(projection).toBe(coord.bNode.node);
  expect(projection.op).toBe("*");
  expect(projection.bNode).toBe(position);
  const scene = new Scene();
  const light = new SpotLight({
    castShadow: true,
    outerConeAngle: 0.6,
    shadow: { near: 0.5, far: 20, mapSize: 64 },
  });
  scene.add(light);
  const camera = new T.PerspectiveCamera();
  try {
    for (const x of [-1, 2]) {
      light.position.set(x, 1, 4);
      source.position.set(x, 1, 4);
      source.target.position.set(x, 1, 3);
      source.updateMatrixWorld();
      source.target.updateMatrixWorld();
      projection.aNode.update({
        camera,
        renderer: { shadowMap: { enabled: false } },
      });
      const owners = new Map();
      const packet = collectSceneLights(
        scene,
        createSceneLights(),
        undefined,
        null,
        owners,
      );
      const view = new ShadowView();
      expect(view.read(packet, owners, light)).toBe(true);
      for (const point of [
        [0.25, 0.5, 0.4],
        [x, 1, 1],
        [x + 4, 2, 3],
      ]) {
        position.value.set(...point);
        const expected = position.value
          .clone()
          .applyMatrix4(projection.aNode.value);
        const native = new Vector3(...point).applyProjection(
          view.viewProjection,
        );
        close(
          native.toArray().map((v) => 0.5 * v + 0.5),
          expected.toArray(),
        );
      }
    }
  } finally {
    source.map.dispose();
    node.dispose();
    source.dispose();
  }
});

it("compares the point-shadow camera on every face with a native tile and restores clear state", () => {
  const source = new T.PointLight(0xffffff, 1, 15);
  source.position.set(1, 2, 3);
  const r = shadowFrame(source);
  const light = new PointLight({
    range: 15,
    castShadow: true,
    shadow: { near: 0.5, far: 15, mapSize: 64 },
  });
  const scene = new Scene();
  scene.add(light);
  light.position.set(1, 2, 3);
  const owners = new Map();
  const packet = collectSceneLights(
    scene,
    createSceneLights(),
    undefined,
    null,
    owners,
  );
  try {
    r.renderer.setClearColor(0xff0000, 0.5);
    withObservedMethods({ PointShadowNode: "renderShadow" }, () =>
      r.node.updateBefore(r.frame),
    );
    expect(r.passes).toHaveLength(packet.shadowTileCount);
    expect(r.renderer.clear).toHaveBeenCalledTimes(6);
    expect(r.renderer.getClearAlpha()).toBe(0.5);
    expect(r.renderer.autoClear).toBe(true);
    // WebGPU cubemaps exchange the X faces, while native atlas tiles use
    // positive X first regardless of backend.
    for (const [i, pass] of r.passes.entries()) {
      const index = i < 2 ? 1 - i : i,
        face = SHADOW_CUBE_FACES[index];
      expect(pass.face).toBe(i);
      close(pass.direction, face.forward);
      close(pass.up, face.up);
      close(pass.position, light.position.toArray());
      expect(pass.far).toBe(packet.shadowPunctualRange[1]);
      const view = new ShadowView();
      expect(view.read(packet, owners, light, index)).toBe(true);
      expect(view.viewport.width).toBe(pass.target.width);
      const inside = light.position.clone().add(new Vector3(...pass.direction));
      expect(view.frustum.containsPoint(inside)).toBe(true);
    }
  } finally {
    r.dispose();
  }
});

// Capture both the native shadow pass and its published atlas. Ignore the
// normal color pass when counting caster submissions.
async function nativeFrame() {
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, async () =>
    renderer.initialize({ canvas: gpu.canvas }),
  );
  renderer.resize(64, 64, 1);
  const scene = new Scene();
  const mesh = new Mesh(boxGeometry(), new StandardMaterial(), {
    castShadow: true,
    receiveShadow: true,
  });
  const light = new DirectionalLight({
    castShadow: true,
    shadow: { mapSize: 64 },
  });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 4);
  const view = createFullscreenViewport(camera);
  scene.add(mesh, light);
  let target;
  renderer.shadowMapCapture = {
    owners: new Map(),
    publish(t) {
      target = t;
    },
  };
  return {
    light,
    mesh,
    scene,
    renderer,
    draw() {
      gpu.reset();
      renderer.render(scene, [view]);
      const passes = [];
      for (const event of gpu.calls) {
        if (event.name === "encoder.beginRenderPass") passes.push([]);
        if (event.name === "pass.drawIndexed")
          passes.at(-1).push(event.args[0]);
      }
      return {
        target,
        casters: passes.length > 1 ? passes[0] : [],
        updated: passes.length > 1,
      };
    },
    dispose() {
      renderer.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

it("matches frozen and explicitly refreshed shadows, caster draws, resource reuse and retirement", async () => {
  const native = await nativeFrame();
  const r = shadowFrame(new T.DirectionalLight());
  const receiver = new T.Mesh(r.mesh.geometry, r.mesh.material);
  receiver.receiveShadow = true;
  r.scene.add(receiver);
  const stamp = new T.MeshBasicMaterial();
  r.scene.overrideMaterial = stamp;
  r.camera.layers.mask = 5;
  r.scene.name = "main";
  try {
    withObservedMethods(
      {
        ShadowBaseNode: "getShadowMaterial getShadowRenderObjectFunction",
        ShadowNode: "renderShadow updateShadow updateBefore",
        AnalyticLightNode: "disposeShadow dispose",
      },
      () => {
        function draw() {
          r.events.length = 0;
          r.passes.length = 0;
          r.frame.frameId++;
          r.node.updateBefore(r.frame);
          const actual = native.draw();
          expect(actual.updated).toBe(r.passes.length === 1);
          expect(actual.casters).toHaveLength(
            r.events.filter((x) => x === r.mesh).length,
          );
          expect(
            r.events.map((value) => (value === r.mesh ? "caster" : value)),
          ).toEqual(actual.casters.length ? ["before", "caster", "after"] : []);
          expect(r.scene.name).toBe("main");
          expect(r.scene.overrideMaterial).toBe(stamp);
          expect(r.renderer.getRenderObjectFunction()).toBeNull();
          expect(r.renderer.getRenderTarget()).toBeNull();
          expect(r.light.shadow.camera.layers.mask).toBe(1);
          if (r.passes.length) {
            const pass = r.passes[0];
            expect(pass.layers).toBe(r.camera.layers.mask);
            expect(actual.target.width).toBe(pass.target.width);
            expect(actual.target.height).toBe(pass.target.height);
            expect(pass.material.isShadowPassMaterial).toBe(true);
          }
          return actual;
        }
        const first = draw(),
          material = r.passes[0].material;
        expect(first.casters).toEqual([36]);
        native.light.shadow.autoUpdate = r.light.shadow.autoUpdate = false;
        expect(draw().updated).toBe(false);
        native.light.shadow.needsUpdate = r.light.shadow.needsUpdate = true;
        const next = draw();
        expect(next.updated).toBe(true);
        expect(next.target).toBe(first.target);
        expect(r.passes[0].material).toBe(material);
        expect(native.light.shadow.needsUpdate).toBe(
          r.light.shadow.needsUpdate,
        );
        r.mesh.castShadow = native.mesh.castShadow = false;
        r.light.shadow.autoUpdate = native.light.shadow.autoUpdate = true;
        expect(draw().casters).toHaveLength(0);
        const released = vi.fn();
        material.addEventListener("dispose", released);
        const base = r.analytic.baseColorNode;
        expect(r.analytic.shadowNode).toBe(r.node);
        r.light.dispose();
        expect(r.analytic.shadowNode).toBeNull();
        expect(r.analytic.colorNode).toBe(base);
        expect(r.node.shadowMap).toBeNull();
        expect(released).toHaveBeenCalledOnce();
        const listener = r.analytic._shadowDisposeListener;
        r.analytic.dispose();
        expect(r.light.hasEventListener("dispose", listener)).toBe(false);
        // The atlas in fourJS belongs to the renderer and may be reused by other lights.
        native.renderer.dispose();
        expect(first.target.disposed).toBe(true);
      },
    );
  } finally {
    stamp.dispose();
    r.dispose();
    native.dispose();
  }
});

it("compares variance filter settings and map dimensions on resize, recording both r187 moment passes", () => {
  const r = shadowFrame(new T.DirectionalLight(), T.VSMShadowMap);
  const scene = new Scene(),
    light = new DirectionalLight({ castShadow: true });
  scene.add(light);
  try {
    withObservedMethods({ ShadowNode: "vsmPass" }, () => {
      for (const [size, radius] of [
        [64, 2],
        [128, 4],
      ]) {
        r.light.shadow.radius = radius;
        r.light.shadow.mapSize.set(size, size);
        light.shadow.mapSize = size;
        setVarianceShadows(scene, { radius });
        const packet = collectSceneLights(scene, createSceneLights());
        r.frame.frameId++;
        r.passes.length = 0;
        r.node.updateBefore(r.frame);
        const [depth, vertical, horizontal] = r.passes;
        expect(r.passes).toHaveLength(3);
        expect(vertical.material.name).toBe("VSMVertical");
        expect(horizontal.material.name).toBe("VSMHorizontal");
        expect(vertical.target).not.toBe(horizontal.target);
        expect(depth.target).not.toBe(vertical.target);
        for (const pass of r.passes) {
          expect(pass.target.width).toBe(packet.shadowAtlasWidth);
          expect(pass.target.height).toBe(packet.shadowAtlasHeight);
        }
        // Native variance filtering evaluates both moments at sample time,
        // whereas r187 uses two separate intermediate targets.
        const staging = new Float32Array(SHADOW_LIGHT_UNIFORM_BYTES / 4);
        writeShadowUniforms(staging, 0, packet);
        expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(
          r.node.shadow.radius,
        );
        setVarianceShadows(scene, null);
        writeShadowUniforms(
          staging,
          0,
          collectSceneLights(scene, createSceneLights()),
        );
        expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(0);
      }
    });
  } finally {
    r.dispose();
  }
});
