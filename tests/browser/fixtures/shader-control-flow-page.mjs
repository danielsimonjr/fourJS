import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderFn,
  shaderIf,
  shaderIfElseColor,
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
import * as T from "three/webgpu";
import {
  Fn,
  If,
  Stack,
  Switch,
  float,
  uniform,
  uv,
  vec3,
  vec4,
} from "three/tsl";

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
    shaderIf(cond, () => {});
    return builder.vec4(
      shaderIfElseColor(builder, cond, [1, 0, 0], [0, 0, 1]),
      1,
    );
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
    value.assign(x.multiply(0.5).add(gate.multiply(0.25)));
    shaderStack(value.value);
    const previous = value.value;
    value.assign(value.value.multiply(0.5).add(0.125));
    return builder.vec4(value.value, previous, x.subtract(0.25).abs(), 1);
  });
}

function referenceIfElse(gate) {
  return Fn(() => {
    const channel = vec3(0).toVar();
    If(uv().x.greaterThan(gate), () => {
      channel.assign(vec3(1, 0, 0));
    }).Else(() => {
      channel.assign(vec3(0, 0, 1));
    });
    return vec4(channel, 1);
  })();
}

function referenceSwitch(gate) {
  const live = uniform(0.5);
  return Fn(() => {
    const channel = vec3(0, 0, 1).toVar();
    Switch(uv().x.mul(4).floor().add(gate))
      .Case(live, () => {
        channel.assign(vec3(1, 0, 0));
      })
      .Case(float(0.5), float(1.5), () => {
        channel.assign(vec3(1, 0, 0));
      })
      .Case(float(2.5), () => {
        channel.assign(vec3(0, 1, 0));
      })
      .Default(() => {
        channel.assign(vec3(0, 0, 1));
      });
    return vec4(channel, 1);
  })();
}

function referenceStack(gate) {
  return Fn(() => {
    const x = uv().x;
    const value = float(0).toVar();
    const previous = float(0).toVar();
    Stack(value.assign(x.mul(0.5).add(gate.mul(0.25))));
    Stack(previous.assign(value));
    value.assign(value.mul(0.5).add(0.125));
    return vec4(value, previous, x.sub(0.25).abs(), 1);
  })();
}

window.shaderControlFlowProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new RenderTarget({ width: 4, height: 1 });
  const rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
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
  const rs = new T.Scene();
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new T.PlaneGeometry(2, 2);
  const gate = 0.5;
  const rows = [];
  const cases = [
    {
      binding: "If",
      native: (b) => nativeIfElse(b, b.uniform("gate", "float")),
      reference: () => referenceIfElse(float(gate)),
      expected: (i) => expectedIfElse((i + 0.5) / 4),
    },
    {
      binding: "Switch",
      native: (b) => nativeSwitch(b, b.uniform("gate", "float")),
      reference: () => referenceSwitch(float(gate)),
      expected: (i) => expectedSwitch(i + gate),
    },
    {
      binding: "Stack",
      native: (b) => nativeStack(b, b.uniform("gate", "float")),
      reference: () => referenceStack(uniform(gate)),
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
    await reference.init();
    for (const row of cases) {
      const b = new NodeMaterialBuilder();
      b.output.color = row.native(b);
      const material = b.build();
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      try {
        material.setUniform("gate", gate);
      } catch {
        /* If branch may compile gate as a constant operand */
      }
      try {
        material.setUniform("live", gate);
      } catch {
        /* only Switch declares live */
      }
      resolveWorldTransforms(scene);
      const refMat = new T.MeshBasicNodeMaterial();
      refMat.fragmentNode = row.reference();
      const refMesh = new T.Mesh(rg, refMat);
      rs.add(refMesh);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      const oracle = await reference.readRenderTargetPixelsAsync(
        rt,
        0,
        gpu ? rt.height - 1 : 0,
        4,
        1,
      );
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const actual = Array.from(
        new Uint8Array(await native.readPixels(target)),
      );
      const referenceBytes = Array.from(oracle);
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
      rs.remove(refMesh);
      refMat.dispose();
    }
    return rows;
  } finally {
    geometry.dispose();
    target.dispose();
    rt.dispose();
    rg.dispose();
    native.dispose();
    await reference.dispose();
  }
};

document.body.dataset.shaderControlFlow = "ready";
