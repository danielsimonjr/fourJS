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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-property-bindings-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.shaderPropertyProbe = async function (gpu, constructors = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${constructors ? "constructors" : "functions"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const width = 8,
    height = 2;
  const out = new RenderTarget({ width, height });
  const geo = planeGeometry({ width: 1, height: 2 });
  const camera = new OrthographicCamera({ near: 0.1, far: 10 });
  camera.position.z = 2;
  const scene = new Scene(),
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
  const index = b.uv().swizzle("x").multiply(4);
  function refreshTables(step) {
    for (let n = 0; n < 5; n++) {
      const data = Float32Array.from(
        { length: 16 },
        (_, i) => (1 + ((i * 7 + n * 11 + step * 5) % 29)) / 32,
      );
      tables[n] = data;
    }
    external.packed = tables[0];
  }
  refreshTables(0);
  let color = b.vec3(
    tint.swizzle("x").multiply(gain).add(pattern.swizzle("x").multiply(0.25)),
    opacity.multiply(gain),
    exposure.add(offset.multiply(0.125)),
  );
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
  }
  b.output.color = b.vec4(color, 1);
  const material = b.build();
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
  const meshes = [];
  for (const x of [-0.5, 0.5]) {
    const m = new Mesh(geo, material);
    m.position.x = x;
    scene.add(m);
    meshes.push(m);
  }
  const frames = [];
  try {
    resolveWorldTransforms(scene);
    for (let step = 0; step < 3; step++) {
      if (constructors) refreshTables(step);
      external.settings = { gain: [0.6, 0.35, 0.9][step] };
      native.renderTime = 0.25 + step * 0.12;
      material.opacity = 0.8 - step * 0.2;
      for (let i = 0; i < 2; i++) {
        const x = 0.15 + i * 0.53 + step * 0.035,
          slot = (i + step) % 2;
        meshes[i].metadata.style = {
          tint: new Vector3(x, 0.2, 0.4),
          image: textures[slot],
        };
      }
      native.render(scene, [view], undefined, out);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(out))],
        expected: r187("pixels"),
      });
    }
    return frames;
  } finally {
    setShaderDrawHooks(material, null);
    for (const r of [material, geo, out, ...textures, native]) r.dispose();
  }
};
document.body.dataset.shaderProperties = "ready";
