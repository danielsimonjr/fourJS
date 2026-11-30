import * as GL from "three";
import * as GPU from "three/webgpu";
import { Sky } from "three/addons/objects/Sky.js";
import { SkyMesh } from "three/addons/objects/SkyMesh.js";
const strengths = [0, 0.125, 0.5, 1];
/** Reads fractional solar-disc radiance from the corresponding r187 backend's own shader. */
export async function referenceDisc(gpu: boolean) {
  const values: number[][] = [];
  if (gpu) {
    const renderer = new GPU.WebGPURenderer(),
      sky = new SkyMesh(),
      scene = new GPU.Scene(),
      camera = new GPU.PerspectiveCamera(60, 1, 0.1, 100),
      target = new GPU.RenderTarget(1, 1, { type: GPU.FloatType });
    try {
      await renderer.init();
      sky.scale.setScalar(20);
      sky.sunPosition.value.set(0, 1, 0);
      sky.cloudCoverage.value = 0;
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 1, 0);
      scene.add(sky);
      renderer.setRenderTarget(target);
      for (const strength of strengths) {
        sky.showSunDisc.value = strength;
        renderer.render(scene, camera);
        const result = await renderer.readRenderTargetPixelsAsync(
          target,
          0,
          0,
          1,
          1,
        );
        values.push(
          Array.from(new Float32Array(result.buffer, result.byteOffset, 4)),
        );
      }
    } finally {
      sky.geometry.dispose();
      sky.material.dispose();
      target.dispose();
      await renderer.dispose();
    }
  } else {
    const renderer = new GL.WebGLRenderer(),
      sky = new Sky(),
      scene = new GL.Scene(),
      camera = new GL.PerspectiveCamera(60, 1, 0.1, 100),
      target = new GL.WebGLRenderTarget(1, 1, { type: GL.FloatType });
    try {
      sky.scale.setScalar(20);
      sky.material.uniforms.sunPosition.value.set(0, 1, 0);
      sky.material.uniforms.cloudCoverage.value = 0;
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 1, 0);
      scene.add(sky);
      renderer.setRenderTarget(target);
      for (const strength of strengths) {
        sky.material.uniforms.showSunDisc.value = strength;
        renderer.render(scene, camera);
        const result = new Float32Array(4);
        renderer.readRenderTargetPixels(target, 0, 0, 1, 1, result);
        values.push(Array.from(result));
      }
    } finally {
      sky.geometry.dispose();
      sky.material.dispose();
      target.dispose();
      renderer.dispose();
    }
  }
  return values;
}
