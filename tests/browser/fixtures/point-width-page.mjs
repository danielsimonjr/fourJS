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
import * as T from "three/webgpu";
import { Fn, instancedBufferAttribute, pointWidth, vec4 } from "three/tsl";

window.particleWidthProbe = async (gpu) => {
  const width = 64,
    height = 32;
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    reference = new T.WebGPURenderer({
      canvas: document.createElement("canvas"),
      forceWebGL: !gpu,
    });
  const target = new RenderTarget({ width, height }),
    rt = new T.RenderTarget(width, height);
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
  const material = b.build(),
    refMaterial = new T.PointsNodeMaterial({
      sizeAttenuation: false,
      alphaToCoverage: false,
    });
  setShaderDrawHooks(material, { material: cameraBinding.update });
  const gain = new T.UniformNode(1, "float");
  const refSize = new T.AttributeNode("particleSize", "float");
  const refStream = new T.InstancedBufferAttribute(sizes.slice(), 1);
  refMaterial.positionNode = instancedBufferAttribute(
    new T.InstancedBufferAttribute(centers, 3),
    "vec3",
  );
  refMaterial.sizeNode = Fn(() => {
    pointWidth.assign(refSize.mul(gain));
    return pointWidth;
  })();
  refMaterial.fragmentNode = vec4(1, 1, 1, 1);
  const sprite = new T.Sprite(refMaterial);
  sprite.geometry = sprite.geometry.clone();
  sprite.geometry.setAttribute("particleSize", refStream);
  sprite.count = sizes.length;
  sprite.frustumCulled = false;
  const mesh = new Mesh(geo, material);
  mesh.position.z = sprite.position.z = -2;
  const scene = new Scene(),
    refScene = new T.Scene();
  scene.add(mesh);
  refScene.add(sprite);
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    native.resize(width, height);
    reference.setSize(width, height);
    reference.setClearColor(0, 1);
    reference.setRenderTarget(rt);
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
      const rc = perspective
        ? new T.PerspectiveCamera(90, width / height, 0.1, 10)
        : new T.OrthographicCamera(-2, 2, 1, -1, 0.1, 10);
      camera.updateProjectionMatrix();
      if (perspective) {
        sizes.set([6, 4, 2]);
        sizeStream.markDirty();
        refStream.array.set(sizes);
        refStream.needsUpdate = true;
      }
      for (const scale of [0.5, 1, 1.5]) {
        material.setUniform("gain", scale);
        gain.value = scale;
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        reference.render(refScene, rc);
        const actual = new Uint8Array(await native.readPixels(target)),
          expected = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            width,
            height,
          );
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
    refMaterial.dispose();
    sprite.geometry.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.pointWidth = "ready";
