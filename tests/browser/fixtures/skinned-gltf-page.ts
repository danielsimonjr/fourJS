import { AnimationMixer } from "@fourjs/animation";
import { createGltfLoader } from "@fourjs/assets";
import type { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerPickingPipeline as registerGlPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";

/** Reads colour and picking coverage before and after the fixture's elbow bend. */
export async function probeSkinnedGltf(
  backend: "webgl" | "webgpu",
  bytes: number[],
) {
  const asset = await createGltfLoader().load(
    new Response(new Uint8Array(bytes)),
    "/skinned-column.glb",
  );
  const instance = instantiateGltf(asset);
  const mesh = instance.nodes[0] as Mesh<StandardMaterial>;
  mesh.material.baseColor[0] = 0;
  mesh.material.baseColor[2] = 0;
  mesh.material.metalness = 0;
  const scene = new Scene();
  scene.ambientLight.fill(1);
  if (instance.scene) scene.add(instance.scene);
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -0.5,
    top: 3.5,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 5;
  scene.add(camera);
  camera.updateProjectionMatrix();
  const view = createFullscreenViewport(camera);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  registerStandardPipeline();
  registerGlPicking();
  registerGpuPicking();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 });
  const picking = renderer.createPickingService();
  const readPose = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    let all = 0,
      right = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] <= 128 || pixels[i] >= 32) continue;
      all++;
      if ((i / 4) % 32 >= 22) right++;
    }
    picking.update(scene, view);
    const upper = await picking.pick({ viewport: view, ndcX: 0, ndcY: 0.5 });
    const bent = await picking.pick({ viewport: view, ndcX: 0.5, ndcY: 0 });
    return {
      all,
      right,
      picks: [upper.nodeId === mesh.id, bent.nodeId === mesh.id],
    };
  };
  try {
    const bind = await readPose();
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    const bent = await readPose();
    return { bind, bent };
  } finally {
    picking.dispose();
    target.dispose();
    renderer.dispose();
    mesh.dispose();
    asset.dispose();
  }
}
