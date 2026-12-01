import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  scheduleShaderUpdate,
  setShaderDrawHooks,
  withShaderFrame,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { uniform, vec4 } from "three/tsl";

const phases = [
  ["beforeObject", "updateBefore"],
  ["object", "update"],
  ["afterObject", "updateAfter"],
];
async function compare(
  frequency,
  native,
  reference,
  geometry,
  rg,
  camera,
  rc,
  targets,
  rts,
) {
  const b = new NodeMaterialBuilder(),
    rgb = b.uniform("rgb", "vec3");
  b.output.color = b.vec4(rgb, 1);
  const m = b.build(),
    rm = new T.MeshBasicNodeMaterial();
  const refRgb = uniform(new T.Vector3());
  rm.fragmentNode = vec4(refRgb, 1);
  const scene = new Scene(),
    refScene = new T.Scene();
  const actualLog = [],
    referenceLog = [],
    rows = [];
  const nativeCount = [0, 0, 0],
    refCount = [0, 0, 0];
  const hooks = {};
  let frame, pass;
  for (const [i, [hook, method]] of phases.entries()) {
    hooks[hook] = scheduleShaderUpdate(frequency, (draw, timing) => {
      if (
        draw.scene !== scene ||
        draw.item.material !== m ||
        timing.renderId !== draw.frameId ||
        timing.deltaTime < 0
      )
        throw new Error("Invalid native shader draw frame");
      nativeCount[i]++;
      m.setUniform(
        "rgb",
        nativeCount.map((n) => (n * 18) / 255),
      );
      actualLog.push([frame, pass, draw.object.name, method]);
    });
    refRgb[method + "Type"] = T.NodeUpdateType[frequency.toUpperCase()];
    refRgb[method] = (state) => {
      if (
        !(state instanceof T.NodeFrame) ||
        state.object.material !== rm ||
        state.scene !== refScene ||
        state.renderer !== reference
      )
        throw new Error("Invalid r187 node frame");
      refCount[i]++;
      refRgb.value.fromArray(refCount.map((n) => (n * 18) / 255));
      referenceLog.push([frame, pass, state.object.name, method]);
    };
  }
  setShaderDrawHooks(m, hooks);
  try {
    for (const i of [0, 1]) {
      const mesh = new Mesh(geometry, m, { renderOrder: i }),
        refMesh = new T.Mesh(rg, rm);
      refMesh.renderOrder = i;
      refMesh.position.x = mesh.position.x = i - 0.5;
      refMesh.name = mesh.name = i === 0 ? "left" : "right";
      scene.add(mesh);
      refScene.add(refMesh);
    }
    resolveWorldTransforms(scene);
    for (frame = 0; frame < 2; frame++) {
      await new Promise((r) => requestAnimationFrame(r));
      withShaderFrame(native, () => {
        for (pass = 0; pass < 2; pass++) {
          reference.setRenderTarget(rts[pass]);
          reference.render(refScene, rc);
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            targets[pass],
          );
        }
      });
      for (pass = 0; pass < 2; pass++) {
        const ref = await reference.readRenderTargetPixelsAsync(
          rts[pass],
          0,
          0,
          2,
          1,
        );
        const rgba = new Uint8Array(await native.readPixels(targets[pass]));
        rows.push({
          frame,
          pass,
          actual: Array.from(rgba),
          reference: Array.from(ref).slice(0, 8),
        });
      }
    }
    return { frequency, actualLog, referenceLog, rows };
  } finally {
    setShaderDrawHooks(m, null);
    m.dispose();
    rm.dispose();
  }
}

window.shaderUpdateFrameProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const geometry = planeGeometry({ width: 0.9, height: 1.8 }),
    rg = new T.PlaneGeometry(0.9, 1.8);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = camera.position.z = 2;
  resolveWorldTransforms(camera);
  const targets = [0, 1].map(() => new RenderTarget({ width: 2, height: 1 })),
    rts = targets.map(() => new T.RenderTarget(2, 1));
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    const result = [];
    for (const frequency of ["none", "frame", "render", "object"])
      result.push(
        await compare(
          frequency,
          native,
          reference,
          geometry,
          rg,
          camera,
          rc,
          targets,
          rts,
        ),
      );
    return result;
  } finally {
    for (const item of [geometry, rg, ...targets, ...rts, native])
      item.dispose();
    await reference.dispose();
  }
};
document.body.dataset.shaderUpdateFrame = "ready";
