import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderFn,
  shaderIf,
  shaderStack,
  shaderSwitch,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-control-flow-page.json" with { type: "json" };
const recorded = recordedPage(recording);

function expectedIfElse(x) {
  const rgb = x > 0.5 ? [1, 0, 0] : [0, 0, 1];
  return [...rgb, 1];
}

function expectedSwitch(key) {
  let rgb = [0, 0, 1];
  if (Math.abs(key - 0.5) < 1e-3 || Math.abs(key - 1.5) < 1e-3) rgb = [1, 0, 0];
  else if (Math.abs(key - 2.5) < 1e-3) rgb = [0, 1, 0];
  return [...rgb, 1];
}

function nativeIfElse(builder, gate) {
  return shaderFn(builder, () => {
    const cond = builder.uv().swizzle("x").compare(">", gate);
    const color = shaderIf(cond, () => [1, 0, 0]).elseValue(() => [0, 0, 1]);
    return builder.vec4(color, 1);
  });
}

function nativeSwitch(builder, gate) {
  const key = builder.uv().swizzle("x").multiply(4).floor().add(gate);
  return builder.vec4(
    shaderFn(builder, () => {
      const out = builder.variable([0, 0, 1]);
      return shaderSwitch(key)
        .case(builder.uniform("live", "float"), () => [1, 0, 0])
        .case(0.5, 1.5, () => [1, 0, 0])
        .case(2.5, () => [0, 1, 0])
        .defaultValue(() => out.value);
    }),
    1,
  );
}

function nativeStack(builder, gate) {
  return shaderFn(builder, () => {
    const x = builder.uv().swizzle("x");
    const value = builder.variable(0);
    const written = shaderStack(
      value.assign(x.multiply(0.5).add(gate.multiply(0.25))),
    );
    const previous = shaderStack(written);
    value.assign(value.value.multiply(0.5).add(0.125));
    return builder.vec4(value.value, previous, x.subtract(0.25).abs(), 1);
  });
}

window.shaderControlFlowProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 4, height: 1 });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const gate = 0.5;
  const rows = [];
  const cases = [
    {
      binding: "If",
      native: (b) => nativeIfElse(b, b.uniform("gate", "float")),
      expected: (i) => expectedIfElse((i + 0.5) / 4),
    },
    {
      binding: "Switch",
      native: (b) => nativeSwitch(b, b.uniform("gate", "float")),
      expected: (i) => expectedSwitch(i + gate),
    },
    {
      binding: "Stack",
      native: (b) => nativeStack(b, b.uniform("gate", "float")),
      expected: (i) => {
        const x = (i + 0.5) / 4;
        const first = x * 0.5 + gate * 0.25;
        const value = first * 0.5 + 0.125;
        return [value, first, Math.abs(x - 0.25), 1];
      },
    },
  ];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const row of cases) {
      const b = new NodeMaterialBuilder();
      b.output.color = row.native(b);
      const material = b.build();
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      for (const uniform of material.reflection.uniforms)
        material.setUniform(uniform.name, gate);
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const actual = Array.from(
        new Uint8Array(await native.readPixels(target)),
      );
      const referenceBytes = r187(row.binding);
      for (let i = 0; i < 4; i++) {
        const expect = row.expected(i);
        let max = 0;
        let cpu = 0;
        for (let c = 0; c < 4; c++) {
          const lane = expect[c];
          const a = actual[c + i * 4] / 255;
          const r = referenceBytes[c + i * 4] / 255;
          max = Math.max(max, Math.abs(a - r));
          cpu = Math.max(cpu, Math.abs(a - lane), Math.abs(r - lane));
        }
        rows.push({
          binding: row.binding,
          index: i,
          max,
          cpu,
          actual: actual.slice(i * 4, i * 4 + 4),
          reference: referenceBytes.slice(i * 4, i * 4 + 4),
        });
      }
      material.dispose();
      scene.remove(mesh);
    }
    return rows;
  } finally {
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
};

document.body.dataset.shaderControlFlow = "ready";
