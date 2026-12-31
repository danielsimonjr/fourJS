import * as F from "fourJS/compat/webgpu";
import {
  Fn,
  If,
  Stack,
  Switch,
  float,
  int,
  uint,
  uniform,
  uv,
  vec3,
  vec4,
} from "fourJS/compat/tsl";

async function drawControl(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.WebGLRenderTarget(4, 1);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const material = new F.MeshBasicNodeMaterial();
  const mesh = new F.Mesh(new F.PlaneGeometry(2, 2), material);
  const scene = new F.Scene().add(mesh);
  const gate = uniform(0.5);
  const choose = Fn(([x]) => {
    const c = vec3(0).toVar();
    If(x.greaterThan(gate), () => c.assign(vec3(1, 0, 0))).Else(() =>
      c.assign(vec3(0, 0, 1)),
    );
    return c;
  });
  const groups = Fn(([x]) => {
    const c = vec3(0, 0, 1).toVar();
    Switch(x.mul(4).floor().add(gate))
      .Case(gate, () => {
        c.assign(vec3(1, 0, 0));
      })
      .Case(0.5, 1.5, () => {
        c.assign(vec3(1, 0, 0));
      })
      .Case(2.5, () => {
        c.assign(vec3(0, 1, 0));
      });
    return c;
  });
  const saved = Fn(([x]) => {
    const y = float(0).toVar();
    const previous = Stack(y.assign(x.mul(0.5).add(gate.mul(0.25))));
    y.mulAssign(0.5).addAssign(0.125);
    return vec3(y, previous, x.sub(0.25).abs());
  });
  const nested = Fn(([x]) => {
    const c = vec3(0).toVar();
    If(x.lessThan(gate), () => {
      c.assign(vec3(1, 0, 0));
      If(x.greaterThan(0.25), () => c.addAssign(vec3(0, 1, 0)));
    })
      .ElseIf(x.lessThan(0.75), () => c.assign(vec3(0, 1, 0)))
      .Else(() => c.assign(vec3(0, 0, 1)));
    return c;
  });
  const words = Fn(([x]) => {
    const key = uint(x.mul(4)).add(uint(0xffff_fffc));
    return Switch(key)
      .Case(0xffff_fffc, 0xffff_fffe, () => vec3(1, 0, 0))
      .Case(uint(0xffff_fffd), () => vec3(0, 1, 0))
      .Default(() => If(int(-1), () => vec3(0, 0, 1)).Else(() => vec3(1)));
  });
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const frames: number[][] = [];
    for (const shader of [choose, groups, saved, words, nested]) {
      material.fragmentNode = vec4(shader(uv().x), 1);
      const graph = material.native;
      for (const threshold of shader === nested ? [0.5, 0.25] : [0.5]) {
        gate.value = threshold;
        renderer.render(scene, camera);
        if (material.native !== graph)
          throw new Error("Rebuilt the graph on a uniform change.");
        const bytes = await renderer.readRenderTargetPixelsAsync(
          target,
          0,
          0,
          4,
          1,
        );
        frames.push(Array.from(bytes));
      }
    }
    return frames;
  } finally {
    renderer.setRenderTarget(null);
    mesh.geometry.dispose();
    mesh.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    drawControl: typeof drawControl;
  }
}
window.drawControl = drawControl;
document.body.dataset.control = "ready";
