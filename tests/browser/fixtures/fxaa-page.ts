import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { registerEffectPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compares an asymmetric stair-step edge and flat pixels before and after FXAA. */
export async function probeFxaa(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 24;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 32, height: 24 });
  const output = new RenderTarget({ width: 32, height: 24 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  const geometry = new BufferGeometry({
    positions: Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 0.65, 0),
  });
  const material = new UnlitMaterial({ color: [1, 1, 1, 1] });
  try {
    const scene = new Scene();
    scene.add(camera, new Mesh(geometry, material));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0.5] }],
      undefined,
      target,
    );
    const read = async () => new Uint8Array(await renderer.readPixels(output));
    const apply = (kind: "fxaa" | "copy") =>
      renderer.renderEffect({
        kind: "effect",
        effect: { kind },
        source: target.colorTexture,
        target: output,
      });
    const input = new Uint8Array(await renderer.readPixels(target));
    apply("fxaa");
    const result = await read();
    apply("copy");
    const reset = await read();
    let intermediate = 0,
      flatChanges = 0,
      alphaChanges = 0;
    for (let y = 1; y < 23; y++)
      for (let x = 1; x < 31; x++) {
        const offset = 4 * (y * 32 + x);
        if (result[offset] > 0 && result[offset] < 255) intermediate++;
        if (result[offset + 3] !== input[offset + 3]) alphaChanges++;
        const flat = [-33, -32, -31, -1, 1, 31, 32, 33].every(
          (n) => input[offset + n * 4] === input[offset],
        );
        if (flat && result[offset] !== input[offset]) flatChanges++;
      }
    return {
      intermediate,
      flatChanges,
      alphaChanges,
      reset: reset.every((v, i) => v === input[i]),
    };
  } finally {
    geometry.dispose();
    material.dispose();
    target.dispose();
    output.dispose();
    renderer.dispose();
  }
}
