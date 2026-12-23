import { BufferGeometry, setGeometryInstanceCount } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-mesh-index-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.meshIndexProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const width = 32,
    target = new RenderTarget({ width, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene();
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  scene.add(camera);
  const b = new NodeMaterialBuilder(),
    vi = b.meshIndex("vertex"),
    ii = b.meshIndex("instance");
  const num = (value) => b.packed("uintToFloat", value);
  b.output.positionOffset = b.vec3(num(ii).subtract(0.5), 0, 0);
  b.output.color = b.vec4(
    num(vi).add(1).divide(8),
    b.interpolate(num(vi)).add(1).divide(8),
    num(ii).add(1).divide(4),
    1,
  );
  const m = b.build({ side: "double" });
  const rows = [];
  try {
    const points = [
        [-0.42, -0.8, 0],
        [0.42, -0.8, 0],
        [-0.42, 0.8, 0],
        [0.42, 0.8, 0],
      ],
      order = [2, 0, 1, 1, 3, 2];
    for (const indexed of [true, false]) {
      const vertices = new Float32Array(
        indexed ? points.flat() : order.flatMap((i) => points[i]),
      );
      const geometry = new BufferGeometry({
        positions: vertices,
        ...(indexed && { indices: new Uint16Array(order) }),
      });
      const mesh = new Mesh(geometry, m);
      scene.add(mesh);
      try {
        for (const [count, start, size] of [
          [2, 0, 6],
          [1, 0, 6],
          [2, 3, 3],
          [0, 0, 6],
        ]) {
          setGeometryInstanceCount(geometry, count);
          geometry.setDrawRange(start, size);
          resolveWorldTransforms(scene);
          renderer.render(scene, [view], undefined, target);
          rows.push({
            indexed,
            count,
            start,
            actual: [...new Uint8Array(await renderer.readPixels(target))],
            expected: r187("pixels"),
          });
        }
      } finally {
        scene.remove(mesh);
        geometry.dispose();
      }
    }
    return rows;
  } finally {
    m.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.meshIndex = "ready";
