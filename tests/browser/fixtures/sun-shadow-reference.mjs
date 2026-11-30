import * as T from "three/webgpu";
import { vec4 } from "three/tsl";
import { SunLight } from "three/addons/lights/SunLight.js";
import { sunShadow } from "three/addons/lights/SunShadowNode.js";

/** Measures r187's GPU cascade weights and the shadow of a real plane near the solar range limit. */
export async function measureSunShadow(gpu) {
  const renderer = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.BasicShadowMap;
  const target = new T.RenderTarget(16, 16);
  target.texture.colorSpace = T.NoColorSpace;
  renderer.setRenderTarget(target);
  const geometry = new T.PlaneGeometry(8, 8);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  camera.position.z = 4;
  const frames = [];
  try {
    for (const overlap of [true, false]) {
      const light = new SunLight();
      light.position.set(0, 0, 2);
      light.castShadow = true;
      light.shadow.camera.far = 4;
      light.shadow.mapSize.set(64, 64);
      // Distinct tile values expose the first transition independently of PCF footprints.
      if (overlap)
        light.shadow.filterNode = ({ shadowCoord }) =>
          shadowCoord.x.greaterThanEqual(0.5).select(1, 0);
      const material = new T.MeshBasicNodeMaterial();
      const visibility = sunShadow(light);
      material.fragmentNode = vec4(visibility, visibility, visibility, 1);
      const receiver = new T.Mesh(geometry, material);
      receiver.receiveShadow = true;
      const hidden = new T.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        side: T.DoubleSide,
      });
      const blocker = new T.Mesh(geometry, hidden);
      blocker.position.z = 3.8;
      blocker.castShadow = true;
      const scene = new T.Scene().add(light, receiver, blocker);
      light.updateMatrixWorld();
      camera.updateMatrixWorld();
      light.shadow.updateMatrices(light, camera);
      const { z: start, y: end } = light.shadow._cascadeData[overlap ? 0 : 1];
      const values = [];
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        receiver.position.z = 4 - (start + (end - start) * t);
        renderer.render(scene, camera);
        const pixels = await renderer.readRenderTargetPixelsAsync(
          target,
          8,
          8,
          1,
          1,
        );
        values.push(pixels[0]);
      }
      frames.push({ start, end, values });
      material.dispose();
      hidden.dispose();
      light.dispose();
    }
    return frames;
  } finally {
    renderer.dispose();
    geometry.dispose();
    target.dispose();
  }
}
window.measureSunShadow = measureSunShadow;
document.body.dataset.sunShadowReference = "ready";
