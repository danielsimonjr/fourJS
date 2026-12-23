import {
  BufferAttribute,
  planeGeometry,
  setGeometryInstanceCount,
} from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderPointSpriteClipPosition,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderCameraBindings,
  bindShaderBufferAttribute,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransforms,
  Scene,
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
import recording from "./recorded/point-width-page.json" with { type: "json" };

window.particleWidthProbe = async (gpu) => {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  const width = 64,
    height = 32;
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width, height });
  const geo = planeGeometry({ width: 1, height: 1 }),
    b = new NodeMaterialBuilder(),
    cameraBinding = new ShaderCameraBindings(b);
  const centers = new Float32Array([-1, 0, 0, 0, 0, -2, 1, 0, 0]),
    sizes = new Float32Array([2, 4, 6]);
  setGeometryInstanceCount(geo, sizes.length);
  const center = bindShaderBufferAttribute(
    b,
    geo,
    "particleCenter",
    new BufferAttribute(centers, 3, false, "instance"),
  );
  const sizeStream = new BufferAttribute(sizes, 1, false, "instance");
  const size = bindShaderBufferAttribute(b, geo, "particleSize", sizeStream);
  b.output.clipPosition = shaderPointSpriteClipPosition(
    b,
    center,
    size.multiply(b.uniform("gain", "float")),
    cameraBinding.read("viewport").swizzle("zw"),
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  const material = b.build();
  setShaderDrawHooks(material, { material: cameraBinding.update });
  const mesh = new Mesh(geo, material);
  mesh.position.z = -2;
  const scene = new Scene();
  scene.add(mesh);
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    native.resize(width, height);
    const rows = [];
    for (const perspective of [false, true]) {
      const camera = perspective
        ? new PerspectiveCamera({
            fieldOfView: Math.PI / 2,
            aspect: width / height,
            near: 0.1,
            far: 10,
          })
        : new OrthographicCamera({
            left: -2,
            right: 2,
            top: 1,
            bottom: -1,
            near: 0.1,
            far: 10,
          });
      camera.updateProjectionMatrix();
      if (perspective) {
        sizes.set([6, 4, 2]);
        sizeStream.markDirty();
      }
      for (const scale of [0.5, 1, 1.5]) {
        material.setUniform("gain", scale);
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const actual = new Uint8Array(await native.readPixels(target)),
          expected = r187("expected");
        let marked = 0,
          mismatches = 0,
          first = null;
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const a = (y * width + x) * 4,
              r = ((gpu ? height - 1 - y : y) * width + x) * 4;
            if (expected[r]) marked++;
            for (let i = 0; i < 4; i++)
              if (actual[a + i] !== expected[r + i]) {
                mismatches++;
                first ??= {
                  x,
                  y,
                  actual: [...actual.slice(a, a + 4)],
                  expected: [...expected.slice(r, r + 4)],
                };
                break;
              }
          }
        rows.push({ perspective, scale, marked, mismatches, first });
      }
    }
    return rows;
  } finally {
    geo.dispose();
    material.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.pointWidth = "ready";
