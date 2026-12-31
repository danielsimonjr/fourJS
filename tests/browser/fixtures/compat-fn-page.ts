import { decodeFloat16 } from "@fourjs/core";
import * as F from "fourJS/compat/webgpu";
import { Fn, overloadingFn, int, uniform, vec3, vec4 } from "fourJS/compat/tsl";

async function drawFunctions(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const target = new F.WebGLRenderTarget(4, 4, { type: F.HalfFloatType });
  const material = new F.MeshBasicNodeMaterial();
  const mesh = new F.Mesh(new F.PlaneGeometry(2, 2), material);
  const scene = new F.Scene().add(mesh);
  const input = uniform(0),
    fallback = uniform(0.55);
  const defaults = Fn(({ x = fallback }) => x.add(0.25));
  const add = Fn(({ x }) => x.add(0.25));
  const typed = Fn(([x]) => x.mul(2), { x: "float", return: "float" });
  const rgb = Fn(({ value }) => value.b, { value: "vec3", return: "float" });
  const signed = Fn(({ i }) => i.toFloat(), { i: "int", return: "float" });
  const dispatch = overloadingFn([typed, rgb, signed]);
  const expressions = [
    add(input),
    Fn(([x]) => x.mul(2).sub(0.25))(input),
    Fn(({ x }) => x.mul(3).add(0.125), { x: "float", return: "float" })(input),
    Fn(({ x }) => x.sub(0.375), "float")(input),
    defaults(),
    defaults(input),
    Fn(({ x }) => x.mul(0.5).add(0.125))({ x: input }),
    Fn(({ x = uniform(0.65) }) => x.add(0.25), {
      x: "float",
      return: "float",
    })(),
    Fn(({ x }) => x.x, { x: "vec2", return: "float" })(input),
    Fn(({ x }) => x.add(0.5), { x: "float", return: "float" })({
      x: input,
      y: 3,
    }),
    Fn(([x]) => add(dispatch(x)).add(dispatch(vec3(0, 0, x))))(input),
    dispatch(int(2)).mul(input),
  ];
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const results: number[][][] = [];
    for (const expression of expressions) {
      material.fragmentNode = vec4(expression, input, 0.5, 0.25);
      const frame: number[][] = [];
      const graph = material.native;
      for (const x of [0.2, 0.45, 0.8]) {
        input.value = x;
        renderer.render(scene, camera);
        if (graph !== material.native)
          throw new Error("Function graph recompiled during a uniform change.");
        const pixel = await renderer.readRenderTargetPixelsAsync(
          target,
          1,
          1,
          1,
          1,
        );
        frame.push(Array.from(pixel, decodeFloat16));
      }
      results.push(frame);
    }
    return results;
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
    mesh.geometry.dispose();
    mesh.dispose();
    material.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    drawFunctions: typeof drawFunctions;
  }
}
window.drawFunctions = drawFunctions;
document.body.dataset.fn = "ready";
