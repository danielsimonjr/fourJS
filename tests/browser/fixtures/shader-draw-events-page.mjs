import * as T from "three/webgpu";
import {
  Fn,
  uniform,
  vec4,
  OnBeforeFrameUpdate,
  OnBeforeMaterialUpdate,
  OnBeforeObjectUpdate,
  OnFrameUpdate,
  OnMaterialUpdate,
  OnObjectUpdate,
  OnAfterObjectUpdate,
} from "three/tsl";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget, setShaderDrawHooks } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

const objects = [
  { name: "left", x: -1, material: 0 },
  { name: "center", x: 0, material: 0 },
  { name: "right", x: 1, material: 1 },
  { name: "culled", x: 20, material: 1 },
];
const tint = (object, frame, view) => [
  (objects.findIndex((entry) => entry.name === object) + 1) / 4,
  (frame + 1) / 4,
  (view + 1) / 4,
];
const events = {
  beforeFrame: OnBeforeFrameUpdate,
  beforeMaterial: OnBeforeMaterialUpdate,
  beforeObject: OnBeforeObjectUpdate,
  frame: OnFrameUpdate,
  material: OnMaterialUpdate,
  object: OnObjectUpdate,
  afterObject: OnAfterObjectUpdate,
};

async function referenceDraws(gpu) {
  const renderer = new T.WebGPURenderer({ forceWebGL: !gpu });
  await renderer.init();
  const scene = new T.Scene(),
    geometry = new T.PlaneGeometry(0.92, 1.8);
  const cameras = [0, 1].map(() => {
    const c = new T.OrthographicCamera(-1.5, 1.5, 1, -1, 0.1, 10);
    c.position.z = 2;
    return c;
  });
  const targets = cameras.map(() => {
    const t = new T.RenderTarget(3, 1);
    t.texture.colorSpace = T.NoColorSpace;
    return t;
  });
  let frame = 0;
  const trace = [],
    pixels = [];
  const materials = [0, 1].map((materialIndex) => {
    const m = new T.MeshBasicNodeMaterial();
    const color = uniform(new T.Vector3());
    m.fragmentNode = Fn(() => {
      for (const [event, register] of Object.entries(events)) {
        register((state) => {
          const view = cameras.indexOf(state.camera),
            object = state.object.name;
          if (
            state.scene !== scene ||
            state.renderer !== renderer ||
            state.material !== m ||
            view < 0
          )
            throw new Error("Invalid r187 draw context");
          trace.push([frame, view, materialIndex, object, event]);
          if (event === "object")
            color.value.fromArray(tint(object, frame, view));
        });
      }
      return vec4(color, 1);
    })();
    return m;
  });
  objects.forEach(({ name, x, material }, index) => {
    const mesh = new T.Mesh(geometry, materials[material]);
    mesh.name = name;
    mesh.renderOrder = index;
    mesh.position.x = x;
    scene.add(mesh);
  });
  try {
    for (; frame < 2; frame++) {
      // The Three node frame advances on its animation loop. Both view renders
      // occur in the same animation frame but have separate render IDs.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      for (const [i, camera] of cameras.entries()) {
        renderer.setRenderTarget(targets[i]);
        renderer.render(scene, camera);
      }
      const bytes = [];
      for (const target of targets) {
        const rgba = await renderer.readRenderTargetPixelsAsync(
          target,
          0,
          0,
          3,
          1,
        );
        bytes.push(...Array.from(rgba).slice(0, 12));
      }
      pixels.push(bytes);
    }
    return { trace, pixels };
  } finally {
    geometry.dispose();
    for (const item of [...targets, ...materials]) item.dispose();
    await renderer.dispose();
  }
}

async function nativeDraws(gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene(),
    geometry = planeGeometry({ width: 0.92, height: 1.8 });
  const target = new RenderTarget({ width: 6, height: 1 });
  const views = [0, 1].map((i) => {
    const camera = new OrthographicCamera({
      left: -1.5,
      right: 1.5,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
    camera.position.z = 2;
    return {
      ...createFullscreenViewport(camera, "view" + i),
      x: i * 0.5,
      width: 0.5,
    };
  });
  const names = new Map(),
    trace = [],
    pixels = [];
  let frame = 0;
  const materials = [0, 1].map((materialIndex) => {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(b.uniform("tint", "vec3"), 1);
    const m = b.build();
    setShaderDrawHooks(
      m,
      Object.fromEntries(
        Object.keys(events).map((event) => [
          event,
          (state) => {
            const view = views.findIndex((v) => v.id === state.view.id);
            const object = names.get(state.objectId);
            if (
              state.scene !== scene ||
              state.renderer !== renderer ||
              state.item.material !== m ||
              !object ||
              view < 0
            )
              throw new Error("Invalid native draw context for " + event);
            trace.push([frame, view, materialIndex, object, event]);
            if (event === "object")
              m.setUniform("tint", tint(object, frame, view));
          },
        ]),
      ),
    );
    return m;
  });
  objects.forEach(({ name, x, material }, index) => {
    const mesh = new Mesh(geometry, materials[material], {
      renderOrder: index,
    });
    mesh.position.x = x;
    names.set(mesh.id, name);
    scene.add(mesh);
  });
  try {
    resolveWorldTransforms(scene);
    for (; frame < 2; frame++) {
      renderer.render(scene, views, undefined, target);
      pixels.push([...new Uint8Array(await renderer.readPixels(target))]);
    }
    return { trace, pixels };
  } finally {
    for (const resource of [geometry, target, ...materials, renderer])
      resource.dispose();
  }
}

window.shaderDrawEventsProbe = async (gpu) => ({
  expected: await referenceDraws(gpu),
  actual: await nativeDraws(gpu),
});
document.body.dataset.shaderDrawEvents = "ready";
