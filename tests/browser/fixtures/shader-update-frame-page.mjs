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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-update-frame-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const phases = [
  ["beforeObject", "updateBefore"],
  ["object", "update"],
  ["afterObject", "updateAfter"],
];
async function compare(group, frequency, native, geometry, camera, targets) {
  const r187 = recorded.inOrder(group);
  const b = new NodeMaterialBuilder(),
    rgb = b.uniform("rgb", "vec3");
  b.output.color = b.vec4(rgb, 1);
  const m = b.build();
  const scene = new Scene();
  const actualLog = [],
    rows = [];
  const nativeCount = [0, 0, 0];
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
  }
  setShaderDrawHooks(m, hooks);
  try {
    for (const i of [0, 1]) {
      const mesh = new Mesh(geometry, m, { renderOrder: i });
      mesh.position.x = i - 0.5;
      mesh.name = i === 0 ? "left" : "right";
      scene.add(mesh);
    }
    resolveWorldTransforms(scene);
    for (frame = 0; frame < 2; frame++) {
      await new Promise((r) => requestAnimationFrame(r));
      withShaderFrame(native, () => {
        for (pass = 0; pass < 2; pass++) {
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            targets[pass],
          );
        }
      });
      for (pass = 0; pass < 2; pass++) {
        const rgba = new Uint8Array(await native.readPixels(targets[pass]));
        rows.push({
          frame,
          pass,
          actual: Array.from(rgba),
          reference: r187("pixels"),
        });
      }
    }
    return {
      frequency,
      actualLog,
      referenceLog: r187("log"),
      rows,
    };
  } finally {
    setShaderDrawHooks(m, null);
    m.dispose();
  }
}

window.shaderUpdateFrameProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const geometry = planeGeometry({ width: 0.9, height: 1.8 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  resolveWorldTransforms(camera);
  const targets = [0, 1].map(() => new RenderTarget({ width: 2, height: 1 }));
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    const result = [];
    for (const frequency of ["none", "frame", "render", "object"])
      result.push(
        await compare(
          `${gpu ? "webgpu" : "webgl"} ${frequency}`,
          frequency,
          native,
          geometry,
          camera,
          targets,
        ),
      );
    return result;
  } finally {
    for (const item of [geometry, ...targets, native]) item.dispose();
  }
};
document.body.dataset.shaderUpdateFrame = "ready";
