import { BufferAttribute, parseThreeBufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderMorphBindings,
  bindShaderBufferAttribute,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  MorphWeights,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-morph-page.json" with { type: "json" };
const recorded = recordedPage(recording);

window.morphProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 64, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const rows = [];
  try {
    for (const [name, relative, width, instanced, count] of [
      ["absoluteRGB", false, 3, false, 2],
      ["relativeRGBA", true, 4, false, 2],
      ["absoluteRGBA", false, 4, false, 4],
      ["relativeRGBInstances", true, 3, true, 2],
    ]) {
      // The document that r187 serialized.
      const { geometry } = parseThreeBufferGeometry(r187(name + " geometry"));
      const b = new NodeMaterialBuilder(),
        mode = b.uniform("morphMode", "float");
      const perInstance = new BufferAttribute(
        new Float32Array(8),
        4,
        false,
        "instance",
      );
      const weights = instanced
        ? bindShaderBufferAttribute(b, geometry, "instanceWeights", perInstance)
        : undefined;
      const bindings = new ShaderMorphBindings(b, geometry, weights);
      let offset = bindings.position().subtract(b.attribute("position"));
      if (instanced) {
        geometry.drawRange.instanceCount = 2;
        offset = offset.add(
          bindShaderBufferAttribute(
            b,
            geometry,
            "instanceShift",
            new BufferAttribute(
              new Float32Array([-0.5, 0, 0, 0.5, 0, 0]),
              3,
              false,
              "instance",
            ),
          ),
        );
      }
      b.output.positionOffset = offset;
      const authored = [0.48, 0.29, 0.38, 0.57];
      const localNormal = bindings.normal();
      b.output.color = mode.compare("==", 2).choose(
        b.vec4(
          b
            .interpolate(instanced ? localNormal.normalize() : localNormal)
            .multiply(0.35)
            .add(0.37),
          1,
        ),
        mode
          .compare("==", 1)
          .choose(bindings.color(b.constant(authored)), bindings.color()),
      );
      const material = b.build();
      setShaderDrawHooks(material, bindings.hooks);
      const scene = new Scene();
      const storage = [new MorphWeights(count), new MorphWeights(count)];
      if (instanced) scene.add(new Mesh(geometry, material));
      for (let i = 0; i < 2; i++) {
        const x = i - 0.5;
        if (!instanced) {
          const mesh = new Mesh(geometry, material);
          mesh.addComponent(storage[i]);
          scene.add(mesh);
          mesh.position.set(x, 0, 0);
        }
      }
      try {
        for (let phase = 0; phase < 4; phase++) {
          for (let i = 0; i < 2; i++) {
            const values =
              phase === 0
                ? [0, 0, 0, 0]
                : phase === 1
                  ? [0.45 + i * 0.27, 0.13, 0, 0.25]
                  : phase === 2
                    ? [-0.25, 0.65 - i * 0.29, 0.41, 0.08]
                    : [1.16 - i * 0.83, -0.12, 0.06, 0.29];
            storage[i].weights.set(values.slice(0, count));
            if (instanced) perInstance.array.set(values, i * 4);
          }
          perInstance.markDirty();
          for (let channel = 0; channel < 3; channel++) {
            material.setUniform("morphMode", channel);
            resolveWorldTransforms(scene);
            renderer.render(
              scene,
              [
                {
                  ...createFullscreenViewport(camera),
                  clearColor: [0, 0, 0, 0],
                },
              ],
              undefined,
              target,
            );
            const actual = new Uint8Array(await renderer.readPixels(target));
            const expected = r187(name);
            for (const x of [3, 9, 16, 25, 30, 35, 41, 48, 57, 62])
              rows.push({
                name,
                phase,
                channel,
                x,
                actual: [...actual.slice(4 * x, 4 * x + 4)],
                expected: [...expected.slice(4 * x, 4 * x + 4)],
              });
          }
        }
      } finally {
        setShaderDrawHooks(material, null);
        bindings.dispose();
        geometry.dispose();
        material.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.morphReady = "yes";
