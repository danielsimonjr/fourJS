import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  Mesh,
  RenderTarget,
  Texture,
  createShaderPropertyUpdates,
  setShaderDrawHooks,
} from "@fourjs/render";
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
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  reference,
  userData,
  materialReference,
  rendererReference,
  vec4,
} from "three/tsl";

window.shaderPropertyProbe = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const width = 8,
    height = 2;
  const out = new RenderTarget({ width, height }),
    target = new T.RenderTarget(width, height);
  ref.setSize(width, height);
  ref.setRenderTarget(target);
  const geo = planeGeometry({ width: 1, height: 2 }),
    tg = new T.PlaneGeometry(1, 2);
  const camera = new OrthographicCamera({ near: 0.1, far: 10 }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = tc.position.z = 2;
  const scene = new Scene(),
    referenceScene = new T.Scene(),
    view = createFullscreenViewport(camera);
  const b = new NodeMaterialBuilder();
  const gain = b.uniform("gain", "float"),
    opacity = b.uniform("liveOpacity", "float"),
    exposure = b.uniform("exposure", "float"),
    offset = b.uniform("offset", "float");
  const tint = b.uniform("tint", "vec3"),
    pattern = b.sampler("pattern");
  b.output.color = b.vec4(
    tint.swizzle("x").multiply(gain).add(pattern.swizzle("x").multiply(0.25)),
    opacity.multiply(gain),
    exposure.add(offset.multiply(0.125)),
    1,
  );
  const material = b.build(),
    referenceMaterial = new T.MeshBasicNodeMaterial();
  const external = { settings: { gain: 0.6 } };
  setShaderDrawHooks(material, {
    object: createShaderPropertyUpdates({
      uniforms: {
        gain: () => external.settings.gain,
        liveOpacity: ({ item }) => item.material.opacity,
        exposure: ({ renderer }) => renderer.renderTime,
        offset: ({ object }) => object.position.x,
        tint: ({ object }) => object.metadata.style.tint,
      },
      textures: { pattern: ({ object }) => object.metadata.style.image },
    }),
  });
  const refGain = reference("settings.gain", "float", external);
  referenceMaterial.fragmentNode = vec4(
    userData("style.tint", "vec3")
      .x.mul(refGain)
      .add(userData("style.image", "texture").r.mul(0.25)),
    materialReference("opacity", "float").mul(refGain),
    rendererReference("toneMappingExposure", "float").add(
      reference("position.x", "float").mul(0.125),
    ),
    materialReference("opacity", "float"),
  );
  const textures = [40, 160].map(
    (value) =>
      new Texture({
        width: 1,
        height: 1,
        data: new Uint8Array([value, 0, 0, 255]),
        role: "data",
      }),
  );
  const refTextures = [40, 160].map((value) => {
    const t = new T.DataTexture(new Uint8Array([value, 0, 0, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  });
  const meshes = [],
    refMeshes = [];
  for (const x of [-0.5, 0.5]) {
    const m = new Mesh(geo, material);
    m.position.x = x;
    scene.add(m);
    meshes.push(m);
    const r = new T.Mesh(tg, referenceMaterial);
    r.position.x = x;
    referenceScene.add(r);
    refMeshes.push(r);
  }
  const frames = [];
  try {
    resolveWorldTransforms(scene);
    for (let step = 0; step < 3; step++) {
      external.settings = { gain: [0.6, 0.35, 0.9][step] };
      native.renderTime = ref.toneMappingExposure = 0.25 + step * 0.12;
      material.opacity = referenceMaterial.opacity = 0.8 - step * 0.2;
      for (let i = 0; i < 2; i++) {
        const x = 0.15 + i * 0.53 + step * 0.035,
          slot = (i + step) % 2;
        meshes[i].metadata.style = {
          tint: new Vector3(x, 0.2, 0.4),
          image: textures[slot],
        };
        refMeshes[i].userData.style = {
          tint: new T.Vector3(x, 0.2, 0.4),
          image: refTextures[slot],
        };
      }
      native.render(scene, [view], undefined, out);
      ref.render(referenceScene, tc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(out))],
        expected: Array.from(
          await ref.readRenderTargetPixelsAsync(target, 0, 0, width, height),
        ),
      });
    }
    return frames;
  } finally {
    setShaderDrawHooks(material, null);
    for (const r of [
      material,
      referenceMaterial,
      geo,
      tg,
      out,
      target,
      ...textures,
      ...refTextures,
      native,
    ])
      r.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderProperties = "ready";
