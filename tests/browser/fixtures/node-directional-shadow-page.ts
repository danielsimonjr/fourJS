import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerShadowPipeline,
  registerGlShadowAtlas,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** An orthographic 16-texel map contains a constant blocker on its left half and far depth on its right. */
export async function probeNodeShadow(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerGlShadowAtlas();
  registerShadowPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 5,
    });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  const geometry = planeGeometry({ width: 2, height: 2 }),
    half = planeGeometry({ width: 1, height: 2 });
  const b = new NodeMaterialBuilder();
  const shadow = b.directionalShadow(
    b.attribute("position"),
    b.attribute("normal"),
  );
  b.output.color = b.vec4(shadow, shadow, shadow, 1);
  const material = b.build(),
    hidden = new UnlitMaterial({
      shadowSide: "double",
      colorWrite: false,
      depthWrite: false,
    });
  const receiver = new Mesh(geometry, material),
    blocker = new Mesh(half, hidden);
  receiver.castShadow = false;
  blocker.position.set(-0.5, 0, 1.5);
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { mapSize: 16, extent: 1, near: 0.1, far: 2.6, bias: 0 },
  });
  sun.position.z = 2;
  scene.add(camera, receiver, blocker, sun);
  const target = new RenderTarget({ width: 16, height: 16 });
  const sample = async () => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0.25, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return Array.from({ length: 16 }, (_, i) => bytes[(8 * 16 + i) * 4]);
  };
  try {
    const first = await sample();
    blocker.position.set(0.5, 0, 1.5);
    const moved = await sample();
    receiver.receiveShadow = false;
    const disabled = await sample();
    receiver.receiveShadow = true;
    const spot = new SpotLight({
      castShadow: true,
      shadow: { mapSize: 16, near: 0.1, far: 2.6 },
    });
    spot.position.set(0, 0, 2);
    scene.remove(sun);
    scene.add(spot);
    const spotOnly = await sample();
    return { first, moved, disabled, spotOnly };
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    half.dispose();
    material.dispose();
    hidden.dispose();
  }
}

declare global {
  interface Window {
    nodeDirectionalShadowProbe: typeof probeNodeShadow;
  }
}
window.nodeDirectionalShadowProbe = probeNodeShadow;
document.body.dataset["nodeDirectionalShadow"] = "ready";
