import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderUniformArray } from "@fourjs/materials";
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
  referenceBuffer,
  buffer,
  uv,
  uint,
  userData,
  materialReference,
  rendererReference,
  vec4,
} from "three/tsl";

window.shaderPropertyProbe = async function (gpu, constructors = false) {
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
  const external = { settings: { gain: 0.6 } };
  const arrays = [],
    tables = [];
  const index = b.uv().swizzle("x").multiply(4),
    refIndex = uint(uv().x.mul(4));
  const direct = new T.UniformArrayNode([], "vec4");
  const bufferFactory = buffer(new Float32Array(16), "vec4", 4);
  const bufferConstructor = new T.BufferNode(new Float32Array(16), "vec4", 4);
  function refreshTables(step) {
    for (let n = 0; n < 5; n++) {
      const data = Float32Array.from(
        { length: 16 },
        (_, i) => (1 + ((i * 7 + n * 11 + step * 5) % 29)) / 32,
      );
      tables[n] = data;
    }
    bufferFactory.value = tables[3];
    bufferConstructor.value = tables[4];
    external.packed = tables[0];
    external.indexed = [0, 1, 2, 3].map((i) =>
      new T.Vector4().fromArray(tables[1], i * 4),
    );
    direct.array = [0, 1, 2, 3].map((i) =>
      new T.Vector4().fromArray(tables[2], i * 4),
    );
  }
  refreshTables(0);
  const refGain = constructors
    ? new T.ReferenceBaseNode("settings.gain", "float", external)
    : reference("settings.gain", "float", external);
  const refTint = constructors
    ? new T.UserDataNode("style.tint", "vec3")
    : userData("style.tint", "vec3");
  const refPattern = constructors
    ? new T.UserDataNode("style.image", "texture")
    : userData("style.image", "texture");
  const refOpacity = constructors
    ? new T.MaterialReferenceNode("opacity", "float")
    : materialReference("opacity", "float");
  const refExposure = constructors
    ? new T.RendererReferenceNode("toneMappingExposure", "float")
    : rendererReference("toneMappingExposure", "float");
  const refOffset = constructors
    ? new T.ReferenceNode("position.x", "float")
    : reference("position.x", "float");
  let color = b.vec3(
    tint.swizzle("x").multiply(gain).add(pattern.swizzle("x").multiply(0.25)),
    opacity.multiply(gain),
    exposure.add(offset.multiply(0.125)),
  );
  let oracleColor = vec4(
    refTint.x.mul(refGain).add(refPattern.r.mul(0.25)),
    refOpacity.mul(refGain),
    refExposure.add(refOffset.mul(0.125)),
    1,
  ).xyz;
  if (constructors) {
    const [packed, indexed, uniformTable, uniformBuffer, constructedBuffer] = [
      "packed",
      "indexed",
      "direct",
      "uniformBuffer",
      "constructedBuffer",
    ].map((name, k) => {
      const array = new ShaderUniformArray(name, "vec4", 4);
      arrays.push({ array, read: () => tables[k] });
      return array.element(b, index);
    });
    const packedRef = referenceBuffer("packed", "vec4", 4, external).element(
      refIndex,
    );
    const indexedRef = new T.ReferenceElementNode(
      new T.ReferenceNode("indexed", "vec4", external),
      refIndex,
    );
    color = color
      .multiply(0.45)
      .add(
        b
          .vec3(
            packed.swizzle("x"),
            indexed.swizzle("y"),
            uniformTable.swizzle("z"),
          )
          .multiply(0.5),
      );
    color = color
      .multiply(0.65)
      .add(uniformBuffer.swizzle("xyz").multiply(0.15))
      .add(constructedBuffer.swizzle("zyx").multiply(0.15));
    oracleColor = oracleColor
      .mul(0.45)
      .add(
        vec4(packedRef.x, indexedRef.y, direct.element(refIndex).z, 1).xyz.mul(
          0.5,
        ),
      )
      .mul(0.65)
      .add(bufferFactory.element(refIndex).xyz.mul(0.15))
      .add(bufferConstructor.element(refIndex).zyx.mul(0.15));
  }
  b.output.color = b.vec4(color, 1);
  const material = b.build(),
    referenceMaterial = new T.MeshBasicNodeMaterial();
  referenceMaterial.fragmentNode = vec4(oracleColor, refOpacity);
  setShaderDrawHooks(material, {
    object: createShaderPropertyUpdates({
      arrays,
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
      if (constructors) refreshTables(step);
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
