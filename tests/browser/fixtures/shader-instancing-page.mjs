import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderInstanceBindings,
  ShaderVelocityBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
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
import recording from "./recorded/shader-instancing-page.json" with { type: "json" };
const recorded = recordedPage(recording);

function data(capacity, storage) {
  const matrices = new InterleavedStream(
    new Float32Array(capacity * 16),
    16,
    "instance",
  );
  const colors = new BufferAttribute(
    new Uint8Array(capacity * 3),
    3,
    true,
    "instance",
  );
  return {
    native: { matrices, colors, count: 2 },
  };
}
function fill(input, phase, group) {
  const { native } = input;
  for (let i = 0; i < 2; i++) {
    const a = (group ? -0.1 : 0.15) * phase + (i ? -0.05 : 0.07),
      sx = 1 + 0.11 * phase,
      sy = 0.97 - 0.07 * phase;
    // A rotation about z, a scale, a sheared z axis and a translation.
    native.matrices.array.set(
      [
        ...[Math.cos(a) * sx, Math.sin(a) * sx, 0, 0],
        ...[-Math.sin(a) * sy, Math.cos(a) * sy, 0, 0],
        ...[0.08 * (phase + i), -0.13 * group, 1 + 0.09 * phase, 0],
        i * 0.38 - 0.19 + (group ? -0.023 : 0.021) * phase,
        0.013 * phase,
        0.04 * i,
        1,
      ],
      16 * i,
    );
    native.colors?.array.set(
      [
        44 + 42 * i + 9 * phase,
        85 + 40 * group - 8 * phase,
        145 + 6 * phase - 28 * i,
      ],
      3 * i,
    );
  }
  native.matrices.markDirty();
  native.colors?.markDirty();
}

window.instancingProbe = async (gpu) => {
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
    for (const sourceKind of [
      "captured",
      "object",
      "white",
      "large",
      ...(gpu ? ["storage"] : []),
    ])
      for (const motion of [false, true]) {
        const r187 = recorded.inOrder(
          `${gpu ? "webgpu" : "webgl"} ${sourceKind}${motion ? " motion" : ""}`,
        );
        const captured = sourceKind !== "object",
          colored = sourceKind !== "white";
        const inputs = Array.from({ length: 2 }, () =>
          data(sourceKind === "large" ? 2049 : 2, sourceKind === "storage"),
        );
        if (!colored) for (const d of inputs) delete d.native.colors;
        const map = new WeakMap(),
          scene = new Scene();
        const b = new NodeMaterialBuilder(),
          bindings = new ShaderInstanceBindings(
            b,
            captured ? inputs[0].native : (object) => map.get(object),
          );
        const mode = b.uniform("instanceMode", "float");
        const transform = bindings.position();
        b.output.positionOffset = transform.subtract(b.attribute("position"));
        const vel = new ShaderVelocityBindings(b);
        const encode = (x) =>
          b.vec4(b.interpolate(x).multiply(0.32).add(0.43), 1);
        b.output.color = motion
          ? b.vec4(
              vel
                .read(transform, bindings.previousPosition())
                .multiply(1.27)
                .add(0.46),
              0.3,
              1,
            )
          : mode
              .compare("==", 0)
              .choose(
                b.vec4(b.interpolate(bindings.color()), 1),
                mode
                  .compare("==", 1)
                  .choose(encode(bindings.normal()), encode(transform)),
              );
        const mat = b.build();
        setShaderDrawHooks(mat, {
          object(ctx) {
            bindings.hooks.object(ctx);
            if (motion) vel.hooks.object(ctx);
          },
          afterObject(ctx) {
            bindings.hooks.afterObject(ctx);
            if (motion) vel.hooks.afterObject(ctx);
          },
        });
        const geo = planeGeometry({ width: 0.28, height: 1.65 });
        for (let i = 0; i < geo.vertexCount; i++) {
          geo.normals.set([0.17, 0.23, 0.956], i * 3);
        }
        for (let group = 0; group < (captured ? 1 : 2); group++) {
          const x = captured ? 0 : group - 0.5;
          const mesh = new Mesh(geo, mat);
          mesh.position.set(x, 0, 0);
          scene.add(mesh);
          map.set(mesh, inputs[group].native);
        }
        try {
          for (let phase = 0; phase < 4; phase++) {
            for (let i = 0; i < (captured ? 1 : 2); i++) {
              fill(inputs[i], phase, i);
              const count = phase === 2 ? (i === 1 ? 0 : 1) : 2;
              inputs[i].native.count = count;
            }
            if (motion)
              await new Promise((done) => requestAnimationFrame(done));
            resolveWorldTransforms(scene);
            for (let channel = 0; channel < (motion ? 1 : 3); channel++) {
              if (!motion) {
                mat.setUniform("instanceMode", channel);
              }
              renderer.render(
                scene,
                [
                  {
                    ...createFullscreenViewport(camera),
                    clearColor: [0, 0, 0, motion ? 1 : 0],
                  },
                ],
                undefined,
                target,
              );
              const actual = new Uint8Array(await renderer.readPixels(target)),
                expected = r187("pixels");
              for (let x = 0; x < 64; x++)
                rows.push({
                  name: sourceKind,
                  phase,
                  channel: motion ? 3 : channel,
                  x,
                  actual: [...actual.slice(4 * x, 4 * x + 4)],
                  expected: [...expected.slice(4 * x, 4 * x + 4)],
                });
            }
          }
        } finally {
          setShaderDrawHooks(mat, null);
          bindings.dispose();
          mat.dispose();
          geo.dispose();
        }
      }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.instancingReady = "yes";
