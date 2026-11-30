import { planeGeometry } from "@fourjs/geometry";
import { ShadowMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, setVarianceShadows } from "@fourjs/render";
import {
  WebglRenderer,
  registerShadowPipeline,
  registerGlShadowAtlas,
  registerGlVarianceShadows,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuVarianceShadows,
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
export async function probeVarianceShadow(backend: "webgl" | "webgpu") {
  registerGlVarianceShadows();
  registerWebgpuVarianceShadows();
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
  const material = new ShadowMaterial(),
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
      [{ ...createFullscreenViewport(camera), clearColor: [1, 1, 1, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return Array.from({ length: 16 }, (_, i) => bytes[(8 * 16 + i) * 4]);
  };
  try {
    const pcf = await sample();
    setVarianceShadows(scene, {
      radius: 1,
      minimumVariance: 0,
      lightBleedReduction: 0,
    });
    const variance = await sample();
    setVarianceShadows(scene, {
      radius: 1,
      minimumVariance: 0.36,
      lightBleedReduction: 0,
    });
    const floored = await sample();
    setVarianceShadows(scene, {
      radius: 2,
      minimumVariance: 0,
      lightBleedReduction: 0.3,
    });
    const reduced = await sample();
    const spot = new SpotLight({
      intensity: 0,
      castShadow: true,
      outerConeAngle: Math.atan(0.5),
      shadow: { mapSize: 16, near: 0.1, far: 2.6, bias: 0, normalBias: 0 },
    });
    spot.position.set(100, 0, 2);
    scene.add(spot);
    const atlas = await sample();
    setVarianceShadows(scene, null);
    const reset = await sample();
    scene.remove(sun);
    spot.position.set(0, 0, 2);
    setVarianceShadows(scene, {
      radius: 1,
      minimumVariance: 0,
      lightBleedReduction: 0,
    });
    const perspective = await sample();
    return { pcf, variance, floored, reduced, atlas, reset, perspective };
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    half.dispose();
    material.dispose();
    hidden.dispose();
  }
}
