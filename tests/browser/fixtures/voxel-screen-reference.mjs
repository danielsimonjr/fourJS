import {
  decodeFloat16,
  gatherVoxelScreen,
  RenderTarget,
  voxelDiffuseEffect,
  Texture,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { registerNodeMaterialPipeline } from "@fourjs/render-webgl";
import { registerWebgpuNodeMaterialPipeline } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/voxel-screen-reference.json" with { type: "json" };

const recorded = recordedPage(recording);

// Hold the field constant to compare r187's production fullscreen VXGI material
// independently of the WebGPU-only reference voxelizer.
export async function compareVoxelScreen(
  renderer,
  field,
  scene,
  camera,
  gpu,
  mode,
) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${mode}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const size = 16;
  const source = new RenderTarget({
    width: size,
    height: size,
    depthTexture: true,
  });
  resolveWorldTransforms(scene);
  renderer.render(scene, [createFullscreenViewport(camera)], undefined, source);
  const final = new RenderTarget({ width: size, height: size });
  const albedo = new Texture({
    width: 1,
    height: 1,
    format: "rgba8unorm",
    colorSpace: "linear",
    data: new Uint8Array([168, 64, 93, 255]),
  });
  const direct = new Uint8Array(await renderer.readPixels(source));
  try {
    const frames = [];
    for (const [frame, debug] of [
      [0, undefined],
      [3, undefined],
      [0, "radiance"],
      [0, "opacity"],
    ]) {
      const controls =
        frame === 0
          ? {}
          : {
              coneAngle: 55,
              normalOffset: 0.8,
              giIntensity: 1.15,
              aoIntensity: 1.25,
              aoMinVisibility: 0.08,
            };
      const gi = r187("irradiance");
      const ao = r187("visibility");
      const tex = await gatherVoxelScreen(
        renderer,
        source,
        camera,
        field.tracer,
        { ...controls, frame, debug, coneCount: 4, maxDistance: 5 },
      );
      try {
        renderer.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target: final,
          effect: voxelDiffuseEffect(tex, albedo),
        });
        const rendered = new Uint8Array(await renderer.readPixels(final));
        let compositeError = 0;
        const words = new Uint16Array(tex.data.buffer);
        let error = 0,
          aoError = 0,
          max = 0,
          minAO = 1;
        for (let y = 4; y < size - 4; y++)
          for (let x = 4; x < size - 4; x++) {
            const a = 4 * (x + size * y),
              b = 4 * (x + size * (gpu ? size - y - 1 : y));
            for (let k = 0; k < 3; k++) {
              const expected = Math.min(
                255,
                Math.round(
                  direct[a + k] +
                    (decodeFloat16(gi[b + k]) *
                      (ao[gpu ? b / 4 : b] / 255) *
                      albedo.data[k]) /
                      Math.PI,
                ),
              );
              compositeError = Math.max(
                compositeError,
                Math.abs(expected - rendered[a + k]),
              );
            }
            for (let k = 0; k < 3; k++)
              error = Math.max(
                error,
                Math.abs(
                  decodeFloat16(words[a + k]) - decodeFloat16(gi[b + k]),
                ),
              );
            aoError = Math.max(
              aoError,
              Math.abs(decodeFloat16(words[a + 3]) - ao[gpu ? b / 4 : b] / 255),
            );
            max = Math.max(max, decodeFloat16(words[a]));
            minAO = Math.min(minAO, decodeFloat16(words[a + 3]));
          }
        frames.push({ error, aoError, max, minAO, compositeError });
      } finally {
        tex.dispose();
      }
    }
    return frames;
  } finally {
    final.dispose();
    albedo.dispose();
    source.dispose();
  }
}
