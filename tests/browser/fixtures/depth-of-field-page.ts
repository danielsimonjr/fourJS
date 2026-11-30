import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { createDepthOfFieldPass, Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Identical one-pixel white bars at distances 2 and 8. Camera focus alternates between the two. */
export async function probeDepthOfField(
  backend: "webgl" | "webgpu",
  reversedDepthBuffer = false,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 16;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(48, 16);
  const source = new RenderTarget({
      width: 48,
      height: 16,
      depthTexture: true,
    }),
    target = new RenderTarget({ width: 48, height: 16 });
  const white = new UnlitMaterial({ color: [1, 1, 1, 1] });
  try {
    const results = [];
    for (const perspective of [true, false]) {
      const camera = perspective
        ? new PerspectiveCamera({
            fieldOfView: Math.PI / 2,
            aspect: 3,
            near: 0.5,
            far: Infinity,
          })
        : new OrthographicCamera({
            left: -3,
            right: 3,
            top: 1,
            bottom: -1,
            near: 0.5,
            far: 20,
          });
      camera.updateProjectionMatrix();
      const scene = new Scene();
      scene.add(camera);
      const bars = [2, 8].map((d, i) => {
        const scale = (perspective ? d : 1) / 8,
          geom = planeGeometry({ width: scale, height: 12 * scale });
        const mesh = new Mesh(geom, white);
        mesh.position.set(((i ? 36 : 12) + 0.5 - 24) * scale, 0, -d);
        scene.add(mesh);
        return geom;
      });
      try {
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [
            {
              ...createFullscreenViewport(camera),
              clearColor: [0, 0, 0, 0.375],
            },
          ],
          undefined,
          source,
        );
        const sample = (bytes: Uint8Array) => [
          bytes[4 * (8 * 48 + 12)],
          bytes[4 * (8 * 48 + 36)],
          bytes[3],
          bytes[4 * (8 * 48 + 12) + 3],
        ];
        const raw = sample(new Uint8Array(await renderer.readPixels(source)));
        const focus = async (distance: number, aperture: number) => {
          renderer.renderEffect(
            createDepthOfFieldPass({
              source,
              camera,
              target,
              focusDistance: distance,
              aperture,
              maxRadius: 4,
            }),
          );
          return sample(new Uint8Array(await renderer.readPixels(target)));
        };
        results.push({
          raw,
          near: await focus(2, 4),
          far: await focus(8, 4),
          reset: await focus(2, 0),
        });
      } finally {
        for (const g of bars) g.dispose();
      }
    }
    return results;
  } finally {
    source.dispose();
    target.dispose();
    white.dispose();
    renderer.dispose();
  }
}
