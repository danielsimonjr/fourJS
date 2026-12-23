import {
  createImageEdgeEffect,
  createHeightNormalEffect,
  createTiltShiftEffect,
  createFocusEffect,
  createLuminosityHighPassEffect,
  createConvolutionEffect,
  createGaussianKernel,
  createDirectionalBlurEffect,
  createVignetteEffect,
  createMirrorEffect,
  createKaleidoscopeEffect,
  createSepiaEffect,
  createTechnicolorEffect,
  createColorifyEffect,
  DotScreenPass,
  createRgbShiftEffect,
  createBleachBypassEffect,
  FilmPass,
  GlitchPass,
  createTriangleBlurEffect,
  createBrightnessContrastEffect,
  createExposureEffect,
  createHueSaturationEffect,
  createColorCorrectionEffect,
  RenderTarget,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/dot-film-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const dots = new DotScreenPass(),
    film = new FilmPass();
  const source = new RenderTarget({ width: 8, height: 4, depth: false }),
    target = new RenderTarget({ width: 8, height: 4, depth: false });
  const camera = new OrthographicCamera(),
    scene = new Scene(),
    view = createFullscreenViewport(camera);
  const colors: [number, number, number, number][] = [
    [51 / 255, 102 / 255, 153 / 255, 204 / 255],
    [177 / 255, 127 / 255, 77 / 255, 51 / 255],
  ];
  function input(w: number, h: number) {
    source.resize(w, h);
    target.resize(w, h);
    native.render(
      scene,
      colors.map((clearColor, i) => ({
        ...view,
        id: "v" + i,
        x: i * 0.5,
        width: 0.5,
        clearColor,
      })),
      undefined,
      source,
    );
  }
  const samples: {
    name: string;
    max: number;
    mean: number;
    alpha: number;
    range: number;
  }[] = [];
  async function compare(name: string) {
    const actual = new Uint8Array(await native.readPixels(target));
    const oracle = r187<Uint8Array>(name);
    let max = 0,
      total = 0,
      alpha = 0;
    const reds = [];
    for (let i = 0; i < actual.length; i++) {
      const diff = Math.abs(actual[i] - oracle[i]);
      max = Math.max(max, diff);
      total += diff;
      if (i % 4 === 3) alpha = Math.max(alpha, diff);
      if (i % 4 === 0) reds.push(actual[i]);
    }
    samples.push({
      name,
      max,
      mean: total / actual.length,
      alpha,
      range: Math.max(...reds) - Math.min(...reds),
    });
  }
  try {
    input(8, 4);
    for (const [name, effect] of [
      ["sepia", createSepiaEffect(0.65)],
      ["colorify", createColorifyEffect([0.9, 0.25, 0.4])],
      ["technicolor", createTechnicolorEffect()],
    ] as const) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect,
      });
      await compare(name);
    }
    dots.render(native, source, target);
    await compare("dots");
    for (const [amount, angle] of [
      [0, 0],
      [0.25, 0],
      [0.3, 2.5],
    ]) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createRgbShiftEffect(amount, angle),
      });
      await compare("RGB shift");
    }
    for (const opacity of [0, 0.5, 1]) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createBleachBypassEffect(opacity),
      });
      await compare("bleach bypass");
    }
    input(16, 8);
    for (const [name, effect] of [
      ["exposure", createExposureEffect(1.35)],
      ["bright", createBrightnessContrastEffect(0.08, 0.35)],
      ["muted", createBrightnessContrastEffect(-0.03, -0.4)],
      ["hue", createHueSaturationEffect(0.08, 0.23)],
      ["desaturate", createHueSaturationEffect(-0.11, -0.32)],
      [
        "correction",
        createColorCorrectionEffect(
          [1.2, 1.3, 0.8],
          [0.9, 1, 1.1],
          [0.05, 0, 0.1],
        ),
      ],
    ] as const) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect,
      });
      await compare(name);
    }
    dots.center.set(3, 2);
    for (const delta of [
      [0, 0],
      [0.2, 0],
      [0.08, -0.14],
    ] as const) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createTriangleBlurEffect(delta),
      });
      await compare("triangle blur");
    }
    dots.angle = 0.4;
    dots.scale = 0.3;
    dots.render(native, source, target);
    await compare("resized dots");
    for (const [name, intensity, gray, delta] of [
      ["identity", 0, false, 0],
      ["grain", 0.5, false, 0.125],
      ["animated", 1, false, 0.25],
      ["gray", 0.5, true, 0],
    ] as const) {
      film.intensity = intensity;
      film.grayscale = gray;
      film.render(native, source, target, delta);
      await compare(name);
    }
    const data = Float32Array.from(
      { length: 16 },
      (_, i) => ((i * 7) % 16) / 16,
    );
    let k = 0;
    const glitch = new GlitchPass(4, () => data[k++ % 16]);
    try {
      for (const [name, amount, seed, sx, sy] of [
        ["glitch bands", 0, 1, 0.9, -0.8],
        ["glitch rgb", 0.15, 0, 0, 0],
        ["glitch snow", 0.01, 0.25, -0.1, 0.1],
      ] as const) {
        const s = {
          amount,
          angle: 0.25,
          seed,
          seedX: sx,
          seedY: sy,
          distortionX: 0.35,
          distortionY: 0.62,
          bandWidth: 0.09,
        };
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: glitch.effect(target.width, target.height, s),
        });
        await compare(name);
      }
    } finally {
      glitch.dispose();
    }
    for (const name of ["sobel", "height normal", "frei-chen"] as const) {
      for (const [w, h] of [
        [8, 4],
        [14, 10],
      ]) {
        input(w, h);
        const patch = [0.1, 0.85, 0.2, 0.35] as const;
        const px = Math.floor(w / 4),
          py = Math.floor(h / 4);
        native.render(
          scene,
          [
            {
              ...view,
              x: px / w,
              y: py / h,
              width: (w - 2 * px) / w,
              height: (h - 2 * py) / h,
              clearColor: [...patch],
            },
          ],
          undefined,
          source,
        );
        const normalZ = w === 8 ? 0.05 : 0.3;
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect:
            name === "height normal"
              ? createHeightNormalEffect(w, h, normalZ)
              : createImageEdgeEffect(name, w, h),
        });
        await compare(name);
      }
    }
    input(24, 16);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const c: [number, number, number, number] = [
          (x * 53 + y * 13) / 255,
          (x * 17 + y * 63) / 255,
          (x * 29 + y * 37) / 255,
          (x * 43 + y * 19 + 32) / 255,
        ];
        native.render(
          scene,
          [
            {
              ...view,
              x: x / 4,
              y: y / 4,
              width: 0.25,
              height: 0.25,
              clearColor: c,
            },
          ],
          undefined,
          source,
        );
      }
    for (const [name, threshold, width, fallback] of [
      ["high pass default", 1, 1, [0, 0, 0, 0]],
      ["high pass blend", 0.16, 0.38, [0.6, 0.1, 0.4, 0.7]],
      ["high pass narrow", 0.32, 0.015, [0, 0.6, 0.2, 0.4]],
    ] as const) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createLuminosityHighPassEffect(threshold, width, fallback),
      });
      await compare(name);
    }
    for (const [name, effect] of [
      [
        "blur horizontal",
        createDirectionalBlurEffect("horizontal", 0.083),
      ] as const,
      ["blur vertical", createDirectionalBlurEffect("vertical", 0.12)] as const,
      ["tilt h", createTiltShiftEffect("horizontal", 0.13, 0.35)] as const,
      ["tilt v", createTiltShiftEffect("vertical", 0.17, 0.6)] as const,
      ["focus", createFocusEffect(24, 16)] as const,
      ["focus custom", createFocusEffect(24, 16, 1.2, 0.03)] as const,
      ...(["left", "right", "top", "bottom"] as const).map(
        (side) => [side, createMirrorEffect(side)] as const,
      ),
      ...(
        [
          [1, 1],
          [0, 1],
          [1.6, 1.2],
        ] as const
      ).map(
        ([offset, darkness]) =>
          ["vignette", createVignetteEffect(offset, darkness)] as const,
      ),
      ...(
        [
          [6, 0],
          [3.5, -0.37],
        ] as const
      ).map(
        ([sides, angle]) =>
          ["kaleido", createKaleidoscopeEffect(sides, angle)] as const,
      ),
    ]) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect,
      });
      await compare(name);
    }
    for (const [weights, x, y] of [
      [[1], 0.2, 0],
      [[1.25, -0.25], 1 / 24, -1 / 16],
      [[-0.2, 0.3, 0.4, 0.5], -1 / 24, 1 / 16],
      [createGaussianKernel(5), 1 / 24, 0],
    ] as const) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createConvolutionEffect(weights, [x, y]),
      });
      await compare("convolution");
    }
    return samples;
  } finally {
    source.dispose();
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    dotFilmProbe: typeof probe;
  }
}
window.dotFilmProbe = probe;
document.body.dataset.dotFilm = "ready";
