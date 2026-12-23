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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/bokeh-rings-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const w = 48,
    h = 24,
    near = 1,
    far = 20;
  const source = new RenderTarget({ width: w, height: h, depthTexture: true }),
    target = new RenderTarget({ width: w, height: h });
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
      // The recorded r187 passes read these pixels as their source colour.
      const bytes = new Uint8Array(await renderer.readPixels(source));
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
          const rgba = new Uint8Array(await renderer.readPixels(target)),
            oracle = r187<Uint8Array>("oracle");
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
            for (const draw of createOpticalBokehPasses(
              { source, target, camera, ...options },
              scratch,
            ))
              renderer.renderEffect(draw);
            const rgba = new Uint8Array(await renderer.readPixels(target)),
              oracle = r187<Uint8Array>("oracle");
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
        for (const cutoff of [0.2, 10]) {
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
          const pixels = new Uint8Array(await renderer.readPixels(target)),
            expected = r187<Uint8Array>("expected");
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
