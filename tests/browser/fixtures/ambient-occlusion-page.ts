import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { createAmbientOcclusionPass, Mesh, RenderTarget } from "@fourjs/render";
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

export async function probeAmbientOcclusion(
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
      // A shallow step meets the back wall near the center of the image.
      const walls = [4, 3.75].map((d, i) => {
        const unit = (perspective ? d : 1) / 8;
        const geom = planeGeometry({
          width: (i ? 16 : 44) * unit,
          height: 12 * unit,
        });
        const mesh = new Mesh(geom, white);
        mesh.position.set(i ? 8 * unit : 0, 0, -d);
        scene.add(mesh);
        return { mesh, geom, unit };
      });
      try {
        resolveWorldTransforms(scene);
        const render = () =>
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
        render();
        const sample = (bytes: Uint8Array) => [
          bytes[4 * (8 * 48 + 23)],
          bytes[4 * (8 * 48 + 8)],
          bytes[4 * (8 * 48 + 30)],
          bytes[3],
        ];
        const run = async (radius: number, intensity: number) => {
          renderer.renderEffect(
            createAmbientOcclusionPass({
              source,
              camera,
              target,
              radius,
              intensity,
            }),
          );
          return sample(new Uint8Array(await renderer.readPixels(target)));
        };
        const r = perspective ? 2 : 0.8;
        const step = {
          raw: sample(new Uint8Array(await renderer.readPixels(source))),
          full: await run(r, 2),
          half: await run(r, 1),
          small: await run(0.05, 2),
          zero: await run(r, 0),
        };
        // Rotate the foreground wall about its left edge, creating a continuous concave crease.
        const { mesh, unit } = walls[1];
        const angle = -0.6;
        mesh.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), angle);
        mesh.position.set(
          8 * unit * Math.cos(angle),
          0,
          -4 - 8 * unit * Math.sin(angle),
        );
        resolveWorldTransforms(scene);
        render();
        results.push({ ...step, crease: await run(r, 2) });
      } finally {
        for (const { geom } of walls) geom.dispose();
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
