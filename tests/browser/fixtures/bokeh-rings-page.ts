import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BokehShader as OpticalShader } from "three/addons/shaders/BokehShader2.js";
import { DepthLimitedBlurShader } from "three/addons/shaders/DepthLimitedBlurShader.js";
import { BokehShader } from "three/addons/shaders/BokehShader.js";
import {
  Texture,
  RenderTarget,
  Mesh,
  createBokehPass,
  createDepthLimitedBlurPass,
  createOpticalBokehPasses,
  createBokehDepthPass,
  type OpticalBokehOptions,
} from "@fourjs/render";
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
  const scratch = [
    new RenderTarget({ width: w, height: h, format: "rgba16float" }),
    new RenderTarget({ width: w, height: h, format: "rgba16float" }),
  ] as const;
  const pattern = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      pattern.set(
        [
          (x * 71 + y * 37) % 256,
          (x * 11 + y * 83) % 256,
          (x * 31 + y * 13) % 256,
          32 + ((x * 19 + y * 3) % 190),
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
    results = [],
    optical = [],
    depthBlur = [];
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
        if (perspective) {
          const variants: Partial<OpticalBokehOptions>[] = [
            { focusPoint: null, focusDistance: 4.5 },
            {
              focusPoint: [0.2, 0.5],
              focalLength: 40,
              fringe: 1.2,
              highlightThreshold: 0.2,
              highlightGain: 2.5,
              maxBlur: 2.4,
              edgeBias: 0.2,
            },
            {
              rings: 4,
              samples: 4,
              focusPoint: null,
              focusDistance: 6,
              manualFocusFalloff: true,
              depthBlur: true,
              pentagon: true,
              showFocus: true,
              vignetting: true,
              fStop: 1.4,
            },
            {
              focusPoint: null,
              focusDistance: 5,
              dithering: 0,
              rings: 2,
              samples: 3,
              fringe: 0,
              highlightGain: 0,
            },
          ];
          variants.push(
            {
              rings: 6,
              samples: 6,
              maxBlur: 2,
              focusPoint: [0.8, 0.5],
              dithering: 0,
            },
            {
              rings: 7,
              samples: 5,
              pentagon: true,
              manualFocusFalloff: true,
              focusPoint: null,
              focusDistance: 5.5,
              depthBlur: true,
              vignetting: true,
              showFocus: true,
              dithering: 0,
            },
          );
          for (const options of variants) {
            const ref = new ShaderPass({
              ...OpticalShader,
              defines: {
                RINGS: options.rings ?? 3,
                SAMPLES: options.samples ?? 4,
              },
            });
            try {
              ref.uniforms.tColor.value = srcColor;
              ref.uniforms.tDepth.value = srcDepth;
              for (const [key, value] of Object.entries({
                znear: near,
                zfar: far,
                textureWidth: w,
                textureHeight: h,
                shaderFocus: options.focusPoint !== null,
                focalDepth: options.focusDistance ?? 1,
                focalLength: options.focalLength ?? 24,
                fstop: options.fStop ?? 0.9,
                maxblur: options.maxBlur ?? 1,
                threshold: options.highlightThreshold ?? 0.5,
                gain: options.highlightGain ?? 2,
                bias: options.edgeBias ?? 0.5,
                fringe: options.fringe ?? 0.7,
                dithering: options.dithering ?? 0.0001,
                manualdof: !!options.manualFocusFalloff,
                pentagon: !!options.pentagon,
                depthblur: !!options.depthBlur,
                showFocus: !!options.showFocus,
                vignetting: !!options.vignetting,
              }))
                ref.uniforms[key].value = value;
              ref.uniforms.focusCoords.value.set(
                ...(options.focusPoint ?? [0, 0]),
              );
              for (const draw of createOpticalBokehPasses(
                { source, target, camera, ...options },
                scratch,
              ))
                renderer.renderEffect(draw);
              ref.render(reference, rt, rs, 0, false);
              const rgba = new Uint8Array(await renderer.readPixels(target)),
                oracle = new Uint8Array(rgba.length);
              reference.readRenderTargetPixels(rt, 0, 0, w, h, oracle);
              let max = 0,
                total = 0,
                alpha = 255;
              for (let i = 0; i < rgba.length; i++) {
                const e = Math.abs(rgba[i] - oracle[i]);
                max = Math.max(e, max);
                total += e;
                if (i % 4 === 3) alpha = Math.min(alpha, rgba[i]);
              }
              optical.push({ max, mean: total / rgba.length, alpha });
            } finally {
              ref.dispose();
            }
          }
          renderer.renderEffect(
            createBokehDepthPass(source, camera, 2, 8, target),
          );
          const depths = new Uint8Array(await renderer.readPixels(target));
          optical.push({
            max: Math.max(255 - depths[0], depths[(w - 1) * 4]),
            mean: 0,
            alpha: depths[3],
          });
        }
        const weights = [1.2, 0.7, 0.25, 0.9],
          offsets = [
            [1, 0],
            [2, 1],
            [4, -1],
          ] as const;
        const limited = new ShaderPass(
          {
            ...DepthLimitedBlurShader,
            defines: {
              KERNEL_RADIUS: 3,
              DEPTH_PACKING: 0,
              PERSPECTIVE_CAMERA: Number(perspective),
            },
          },
          "unused",
        );
        try {
          limited.uniforms.tDiffuse.value = srcColor;
          limited.uniforms.tDepth.value = srcDepth;
          limited.uniforms.size.value.set(w, h);
          limited.uniforms.cameraNear.value = near;
          limited.uniforms.cameraFar.value = far;
          limited.uniforms.sampleWeights.value = weights;
          limited.uniforms.sampleUvOffsets.value = [
            new THREE.Vector2(),
            ...offsets.map(([x, y]) => new THREE.Vector2(x, y)),
          ];
          for (const cutoff of [0.2, 10]) {
            limited.uniforms.depthCutoff.value = cutoff;
            renderer.renderEffect(
              createDepthLimitedBlurPass({
                source,
                camera,
                target,
                depthCutoff: cutoff,
                weights,
                offsets,
              }),
            );
            limited.render(reference, rt, rs, 0, false);
            const pixels = new Uint8Array(await renderer.readPixels(target)),
              expected = new Uint8Array(pixels.length);
            reference.readRenderTargetPixels(rt, 0, 0, w, h, expected);
            let error = 0;
            for (let i = 0; i < pixels.length; i++)
              error = Math.max(error, Math.abs(pixels[i] - expected[i]));
            depthBlur.push(error);
          }
          const blank = new Scene(),
            v = createFullscreenViewport(camera);
          renderer.render(blank, [v], undefined, source);
          renderer.render(
            blank,
            [{ ...v, clearColor: [0.2, 0.4, 0.6, 0.8] }],
            undefined,
            target,
          );
          const before = new Uint8Array(await renderer.readPixels(target));
          renderer.renderEffect(
            createDepthLimitedBlurPass({
              source,
              camera,
              target,
              depthCutoff: 1,
              weights,
              offsets,
            }),
          );
          const after = new Uint8Array(await renderer.readPixels(target));
          depthBlur.push(after.every((v, i) => v === before[i]) ? 0 : 255);
        } finally {
          limited.dispose();
        }
      } finally {
        pass.dispose();
        srcColor.dispose();
        srcDepth.dispose();
        for (const g of geometries) g.dispose();
      }
    }
    return { results, optical, depthBlur };
  } finally {
    scratch.forEach((t) => t.dispose());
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
