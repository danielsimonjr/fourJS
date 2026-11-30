import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BokehShader } from "three/addons/shaders/BokehShader.js";
import { Texture, RenderTarget, Mesh, createBokehPass } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer(),
    w = 48,
    h = 24,
    near = 1,
    far = 20;
  const source = new RenderTarget({ width: w, height: h, depthTexture: true }),
    target = new RenderTarget({ width: w, height: h });
  const rs = new THREE.WebGLRenderTarget(w, h),
    rt = new THREE.WebGLRenderTarget(w, h);
  const pattern = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      pattern.set(
        [
          (x * 71 + y * 37) % 256,
          (x * 11 + y * 83) % 256,
          (x * 31 + y * 13) % 256,
          123,
        ],
        4 * (y * w + x),
      );
  const map = new Texture({
      width: w,
      height: h,
      data: pattern,
      colorSpace: "linear",
    }),
    material = new UnlitMaterial({ map }),
    results = [];
  try {
    for (const perspective of [false, true]) {
      const camera = perspective
        ? new PerspectiveCamera({
            fieldOfView: Math.PI / 2,
            aspect: w / h,
            near,
            far,
          })
        : new OrthographicCamera({
            left: -2,
            right: 2,
            bottom: -1,
            top: 1,
            near,
            far,
          });
      camera.updateProjectionMatrix();
      const scene = new Scene();
      scene.add(camera);
      const geometries = [8, 2].map((distance, i) => {
        const scale = perspective ? distance : 1;
        const width = (i ? 2 : 4) * scale;
        const geometry = planeGeometry({ width, height: 2 * scale });
        const mesh = new Mesh(geometry, material);
        mesh.position.set(i ? -scale : 0, 0, -distance);
        scene.add(mesh);
        return geometry;
      });
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        source,
      );
      const bytes = new Uint8Array(await renderer.readPixels(source));
      const srcColor = new THREE.DataTexture(bytes, w, h);
      srcColor.minFilter = THREE.LinearFilter;
      srcColor.magFilter = THREE.LinearFilter;
      srcColor.needsUpdate = true;
      const depth = Float32Array.from({ length: w * h }, (_, i) => {
        const distance = i % w < w / 2 ? 2 : 8;
        return perspective
          ? (far - (near * far) / distance) / (far - near)
          : (distance - near) / (far - near);
      });
      const srcDepth = new THREE.DataTexture(
        depth,
        w,
        h,
        THREE.RedFormat,
        THREE.FloatType,
      );
      srcDepth.needsUpdate = true;
      const pass = new ShaderPass({
        ...BokehShader,
        defines: { DEPTH_PACKING: 0, PERSPECTIVE_CAMERA: Number(perspective) },
      });
      Object.assign(pass.uniforms.tColor, { value: srcColor });
      pass.uniforms.tDepth.value = srcDepth;
      pass.uniforms.nearClip.value = near;
      pass.uniforms.farClip.value = far;
      try {
        for (const [focusDistance, aperture, maxBlur, aspect] of [
          [2, 0.06, 0.22, 2],
          [5, 0.03, 0.2, 1.4],
          [8, 0.065, 0.25, 2],
        ]) {
          renderer.renderEffect(
            createBokehPass({
              source,
              target,
              camera,
              focusDistance,
              aperture,
              maxBlur,
              aspect,
            }),
          );
          pass.uniforms.focus.value = focusDistance;
          pass.uniforms.aperture.value = aperture;
          pass.uniforms.maxblur.value = maxBlur;
          pass.uniforms.aspect.value = aspect;
          pass.render(reference, rt, rs, 0, false);
          const rgba = new Uint8Array(await renderer.readPixels(target)),
            oracle = new Uint8Array(rgba.length);
          reference.readRenderTargetPixels(rt, 0, 0, w, h, oracle);
          let error = 0,
            minAlpha = 255;
          const change = [0, 0];
          for (let i = 0; i < rgba.length; i++) {
            error = Math.max(error, Math.abs(rgba[i] - oracle[i]));
            if (i % 4 === 3) minAlpha = Math.min(minAlpha, rgba[i]);
            else
              change[Number(Math.floor(i / 4) % w >= w / 2)] += Math.abs(
                rgba[i] - bytes[i],
              );
          }
          results.push({ error, minAlpha, change });
        }
      } finally {
        pass.dispose();
        srcColor.dispose();
        srcDepth.dispose();
        for (const g of geometries) g.dispose();
      }
    }
    return results;
  } finally {
    map.dispose();
    material.dispose();
    source.dispose();
    target.dispose();
    rs.dispose();
    rt.dispose();
    reference.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    bokehRingProbe: typeof probe;
  }
}
window.bokehRingProbe = probe;
document.body.dataset.bokehRings = "ready";
