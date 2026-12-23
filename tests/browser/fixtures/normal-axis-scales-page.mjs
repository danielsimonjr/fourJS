import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import { parseThreeMaterial } from "fourJS";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/normal-axis-scales-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.normalAxisScales = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 16, height: 16 });
  const geometry = new BufferGeometry(r187("plane"));
  const data = Uint8Array.of(189, 198, 224, 255);
  const texture = new Texture({ width: 1, height: 1, data });
  const scene = new Scene();
  scene.ambientLight.fill(0);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  const angle = -0.57,
    light = new DirectionalLight({ intensity: 0.62 });
  light.transform.rotation.set(Math.sin(angle / 2), 0, 0, Math.cos(angle / 2));
  scene.add(camera, light);
  const rows = [];
  try {
    for (const coat of [false, true]) {
      light.intensity = coat ? 18 : 0.62;
      const scale = coat ? "clearcoatNormalScale" : "normalScale";
      const source = r187("material");
      const material = parseThreeMaterial(source, {
        resolveTexture: () => texture,
      }).material;
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      const row = [];
      try {
        for (const [i, [x, y]] of [
          [0, -1.5],
          [-1, 0],
          [0.4, 1.75],
          [0.4, -0.5],
        ].entries()) {
          if (i) {
            material[scale] = x;
            material[scale + "Y"] = y;
          }
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const actual = new Uint8Array(await renderer.readPixels(target));
          const expected = r187("red");
          row.push([actual[(8 * 16 + 8) * 4], expected]);
        }
      } finally {
        scene.remove(mesh);
        mesh.dispose();
        material.dispose();
      }
      rows.push(row);
    }
    return rows;
  } finally {
    texture.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.normalAxisScales = "ready";
