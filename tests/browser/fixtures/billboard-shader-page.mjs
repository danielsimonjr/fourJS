import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderBillboard } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/billboard-shader-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.billboardProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const size = 48,
    target = new RenderTarget({ width: size, height: size });
  const geom = planeGeometry({ width: 1.3, height: 1.1 });
  // Exercise the forward column as well as the plane's two primary axes.
  geom.positions[2] = 0.35;
  geom.positions[5] = 0.12;
  const location = [0.1, -0.15, -0.1],
    out = [];
  try {
    for (const ortho of [false, true]) {
      const camera = ortho
        ? new OrthographicCamera({
            left: -1.9,
            right: 1.4,
            top: 1.4,
            bottom: -1.8,
            near: 0.1,
            far: 10,
          })
        : new PerspectiveCamera({
            fieldOfView: Math.PI / 3,
            near: 0.1,
            far: 10,
            filmOffset: 1.8,
            autoAspect: false,
          });
      camera.position.set(1.4, 0.85, 2.7);
      camera.rotation.set(...r187("camera rotation"));
      const scene = new Scene().add(camera);
      for (const [mode, options, override] of [
        ["default", {}, false],
        ["none", { horizontal: false }, false],
        ["vertical", { horizontal: false, vertical: true }, false],
        ["both", { vertical: true }, false],
        ["spin", { horizontalRotation: true }, false],
        ["center", { horizontalRotation: true }, true],
        ["flat", { vertical: true }, true],
        ["clip-only", {}, false],
      ]) {
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(b.uv(), 0.64, 1);
        b.output.clipPosition =
          mode === "clip-only"
            ? b.vec4(b.attribute("position").multiply(0.7), 1)
            : shaderBillboard(b, {
                ...options,
                ...(override && { position: b.uniform("center", "vec3") }),
              });
        const mat = b.build();
        mat.side = "double";
        if (override) mat.setUniform("center", location);
        const mesh = new Mesh(geom, mat);
        mesh.scale.set(1.05, 0.62, mode === "flat" ? 0 : 1.45);
        mesh.rotation.set(...r187("mesh rotation"));
        mesh.position.set(override ? 20 : 0.35, 0.15, 0);
        scene.add(mesh);
        try {
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          const actual = new Uint8Array(await renderer.readPixels(target)),
            expected = r187(`${ortho} ${mode}`);
          let pixels = 0,
            maskError = 0,
            max = 0,
            hash = 0;
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              const j = 4 * (x + size * y),
                k = 4 * (x + size * (gpu ? size - y - 1 : y));
              if (actual[j + 2] > 0 !== expected[k + 2] > 0) {
                maskError++;
                continue;
              }
              if (expected[k + 2]) {
                pixels++;
                hash = (hash * 31 + x + size * y) >>> 0;
                for (let c = 0; c < 3; c++)
                  max = Math.max(
                    max,
                    Math.abs(actual[j + c] - expected[k + c]),
                  );
              }
            }
          out.push({ ortho, mode, pixels, maskError, max, hash });
        } finally {
          scene.remove(mesh);
          mat.dispose();
        }
      }
    }
    return out;
  } finally {
    geom.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.billboardShader = "ready";
