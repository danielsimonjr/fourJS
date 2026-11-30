import { HorizontalBlurShader } from "three/addons/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/addons/shaders/VerticalBlurShader.js";
import { ConvolutionShader } from "three/addons/shaders/ConvolutionShader.js";
import { FocusShader } from "three/addons/shaders/FocusShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { KaleidoShader } from "three/addons/shaders/KaleidoShader.js";
import { MirrorShader } from "three/addons/shaders/MirrorShader.js";
import { LuminosityHighPassShader } from "three/addons/shaders/LuminosityHighPassShader.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";
import { SepiaShader } from "three/addons/shaders/SepiaShader.js";
import { ColorifyShader } from "three/addons/shaders/ColorifyShader.js";
import { TechnicolorShader } from "three/addons/shaders/TechnicolorShader.js";
import { NormalMapShader } from "three/addons/shaders/NormalMapShader.js";
import { SobelOperatorShader } from "three/addons/shaders/SobelOperatorShader.js";
import { RGBShiftShader } from "three/addons/shaders/RGBShiftShader.js";
import { BleachBypassShader } from "three/addons/shaders/BleachBypassShader.js";
import { FreiChenShader } from "three/addons/shaders/FreiChenShader.js";
import { TriangleBlurShader } from "three/addons/shaders/TriangleBlurShader.js";
import { BrightnessContrastShader } from "three/addons/shaders/BrightnessContrastShader.js";
import { ExposureShader } from "three/addons/shaders/ExposureShader.js";
import { HueSaturationShader } from "three/addons/shaders/HueSaturationShader.js";
import { ColorCorrectionShader } from "three/addons/shaders/ColorCorrectionShader.js";
import { DigitalGlitch } from "three/addons/shaders/DigitalGlitch.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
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
import * as THREE from "three";
import { DotScreenPass as ThreeDots } from "three/examples/jsm/postprocessing/DotScreenPass.js";
import { FilmPass as ThreeFilm } from "three/examples/jsm/postprocessing/FilmPass.js";

async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
  const dots = new DotScreenPass(),
    film = new FilmPass(),
    rd = new ThreeDots(),
    rf = new ThreeFilm();
  const dotUniforms = rd.uniforms as {
    center: { value: THREE.Vector2 };
    angle: { value: number };
    scale: { value: number };
  };
  const filmUniforms = rf.uniforms as {
    intensity: { value: number };
    grayscale: { value: boolean };
  };
  const source = new RenderTarget({ width: 8, height: 4, depth: false }),
    target = new RenderTarget({ width: 8, height: 4, depth: false });
  const rs = new THREE.WebGLRenderTarget(8, 4),
    rt = new THREE.WebGLRenderTarget(8, 4);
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
    rs.setSize(w, h);
    rt.setSize(w, h);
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
    reference.setRenderTarget(rs);
    reference.setScissorTest(true);
    for (const [i, c] of colors.entries()) {
      reference.setScissor((i * w) / 2, 0, w / 2, h);
      reference.setClearColor(new THREE.Color(c[0], c[1], c[2]), c[3]);
      reference.clear();
    }
    reference.setScissorTest(false);
  }
  const samples: {
    name: string;
    max: number;
    mean: number;
    alpha: number;
    range: number;
  }[] = [];
  async function compare(name: string) {
    const actual = new Uint8Array(await native.readPixels(target)),
      oracle = new Uint8Array(actual.length);
    reference.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, oracle);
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
    for (const [name, definition, effect] of [
      ["sepia", SepiaShader, createSepiaEffect(0.65)],
      ["colorify", ColorifyShader, createColorifyEffect([0.9, 0.25, 0.4])],
      ["technicolor", TechnicolorShader, createTechnicolorEffect()],
    ] as const) {
      const pass = new ShaderPass(definition);
      try {
        if (name === "sepia") pass.uniforms.amount.value = 0.65;
        if (name === "colorify")
          pass.uniforms.color.value.setRGB(0.9, 0.25, 0.4);
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect,
        });
        pass.render(reference, rt, rs, 0, false);
        await compare(name);
      } finally {
        pass.dispose();
      }
    }
    dots.render(native, source, target);
    rd.render(reference, rt, rs, 0, false);
    await compare("dots");
    const shift = new ShaderPass(RGBShiftShader),
      bleach = new ShaderPass(BleachBypassShader);
    try {
      for (const [amount, angle] of [
        [0, 0],
        [0.25, 0],
        [0.3, 2.5],
      ]) {
        shift.uniforms.amount.value = amount;
        shift.uniforms.angle.value = angle;
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: createRgbShiftEffect(amount, angle),
        });
        shift.render(reference, rt, rs, 0, false);
        await compare("RGB shift");
      }
      for (const opacity of [0, 0.5, 1]) {
        bleach.uniforms.opacity.value = opacity;
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: createBleachBypassEffect(opacity),
        });
        bleach.render(reference, rt, rs, 0, false);
        await compare("bleach bypass");
      }
    } finally {
      shift.dispose();
      bleach.dispose();
    }
    input(16, 8);
    for (const [name, definition, effect, params] of [
      [
        "exposure",
        ExposureShader,
        createExposureEffect(1.35),
        { exposure: 1.35 },
      ],
      [
        "bright",
        BrightnessContrastShader,
        createBrightnessContrastEffect(0.08, 0.35),
        { brightness: 0.08, contrast: 0.35 },
      ],
      [
        "muted",
        BrightnessContrastShader,
        createBrightnessContrastEffect(-0.03, -0.4),
        { brightness: -0.03, contrast: -0.4 },
      ],
      [
        "hue",
        HueSaturationShader,
        createHueSaturationEffect(0.08, 0.23),
        { hue: 0.08, saturation: 0.23 },
      ],
      [
        "desaturate",
        HueSaturationShader,
        createHueSaturationEffect(-0.11, -0.32),
        { hue: -0.11, saturation: -0.32 },
      ],
      [
        "correction",
        ColorCorrectionShader,
        createColorCorrectionEffect(
          [1.2, 1.3, 0.8],
          [0.9, 1, 1.1],
          [0.05, 0, 0.1],
        ),
        {
          powRGB: new THREE.Vector3(1.2, 1.3, 0.8),
          mulRGB: new THREE.Vector3(0.9, 1, 1.1),
          addRGB: new THREE.Vector3(0.05, 0, 0.1),
        },
      ],
    ] as const) {
      const pass = new ShaderPass(definition);
      try {
        for (const [key, value] of Object.entries(params))
          pass.uniforms[key].value = value;
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect,
        });
        pass.render(reference, rt, rs, 0, false);
        await compare(name);
      } finally {
        pass.dispose();
      }
    }
    dots.center.set(3, 2);
    // GLSL ES 3 translates texture2D to texture; keep the upstream sampler
    // from shadowing that built-in in the reference WebGL2 compiler.
    const blur = new ShaderPass(
      {
        ...TriangleBlurShader,
        uniforms: {
          sourceMap: TriangleBlurShader.uniforms.texture,
          delta: TriangleBlurShader.uniforms.delta,
        },
        fragmentShader: TriangleBlurShader.fragmentShader.replace(
          /\btexture\b/g,
          "sourceMap",
        ),
      },
      "sourceMap",
    );
    try {
      for (const delta of [
        [0, 0],
        [0.2, 0],
        [0.08, -0.14],
      ] as const) {
        blur.uniforms.delta.value.set(...delta);
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: createTriangleBlurEffect(delta),
        });
        blur.render(reference, rt, rs, 0, false);
        await compare("triangle blur");
      }
    } finally {
      blur.dispose();
    }
    dots.angle = 0.4;
    dots.scale = 0.3;
    dotUniforms.center.value.set(3, 2);
    dotUniforms.angle.value = 0.4;
    dotUniforms.scale.value = 0.3;
    dots.render(native, source, target);
    rd.render(reference, rt, rs, 0, false);
    await compare("resized dots");
    for (const [name, intensity, gray, delta] of [
      ["identity", 0, false, 0],
      ["grain", 0.5, false, 0.125],
      ["animated", 1, false, 0.25],
      ["gray", 0.5, true, 0],
    ] as const) {
      film.intensity = intensity;
      film.grayscale = gray;
      filmUniforms.intensity.value = intensity;
      filmUniforms.grayscale.value = gray;
      film.render(native, source, target, delta);
      rf.render(reference, rt, rs, delta, false);
      await compare(name);
    }
    const data = Float32Array.from(
      { length: 16 },
      (_, i) => ((i * 7) % 16) / 16,
    );
    let k = 0;
    const glitch = new GlitchPass(4, () => data[k++ % 16]),
      shader = new ShaderPass(DigitalGlitch);
    const heightMap = new THREE.DataTexture(
      data,
      4,
      4,
      THREE.RedFormat,
      THREE.FloatType,
    );
    heightMap.needsUpdate = true;
    shader.uniforms.tDisp.value = heightMap;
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
        for (const [key, value] of Object.entries({
          amount,
          angle: s.angle,
          seed,
          seed_x: sx,
          seed_y: sy,
          distortion_x: s.distortionX,
          distortion_y: s.distortionY,
          col_s: s.bandWidth,
        }))
          shader.uniforms[key].value = value;
        shader.render(reference, rt, rs, 0, false);
        await compare(name);
      }
    } finally {
      heightMap.dispose();
      shader.dispose();
      glitch.dispose();
    }
    for (const [name, definition, sizeUniform] of [
      ["sobel", SobelOperatorShader, "resolution"],
      ["height normal", NormalMapShader, "resolution"],
      ["frei-chen", FreiChenShader, "aspect"],
    ] as const) {
      // r187 FreiChenShader uses a reserved GLSL ES 3 identifier and a uniform in a global initializer.
      // Move the same texel calculation into main and keep the nine reference convolutions intact.
      const compatible =
        name === "frei-chen"
          ? {
              ...definition,
              fragmentShader: definition.fragmentShader
                .replace(/\bsample\b/g, "sampleColor")
                .replace(
                  /(vec2 texel = [^;]+;)([\s\S]*?void main\(void\)\s*\{)/,
                  "$2\n$1",
                ),
            }
          : definition;
      const referencePass = new ShaderPass(
        compatible,
        name === "height normal" ? "heightMap" : "tDiffuse",
      );
      try {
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
          reference.setRenderTarget(rs);
          reference.setScissorTest(true);
          reference.setScissor(px, py, w - 2 * px, h - 2 * py);
          reference.setClearColor(
            new THREE.Color(patch[0], patch[1], patch[2]),
            patch[3],
          );
          reference.clear();
          reference.setScissorTest(false);
          referencePass.uniforms[sizeUniform].value.set(w, h);
          const normalZ = w === 8 ? 0.05 : 0.3;
          if (name === "height normal")
            referencePass.uniforms.height.value = normalZ;
          referencePass.render(reference, rt, rs, 0, false);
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
      } finally {
        referencePass.dispose();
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
        reference.setRenderTarget(rs);
        reference.setScissorTest(true);
        reference.setScissor(x * 6, y * 4, 6, 4);
        reference.setClearColor(new THREE.Color(c[0], c[1], c[2]), c[3]);
        reference.clear();
        reference.setScissorTest(false);
      }
    for (const [name, threshold, width, fallback] of [
      ["high pass default", 1, 1, [0, 0, 0, 0]],
      ["high pass blend", 0.16, 0.38, [0.6, 0.1, 0.4, 0.7]],
      ["high pass narrow", 0.32, 0.015, [0, 0.6, 0.2, 0.4]],
    ] as const) {
      const pass = new ShaderPass(LuminosityHighPassShader);
      try {
        pass.uniforms.luminosityThreshold.value = threshold;
        pass.uniforms.smoothWidth.value = width;
        pass.uniforms.defaultColor.value.setRGB(
          fallback[0],
          fallback[1],
          fallback[2],
        );
        pass.uniforms.defaultOpacity.value = fallback[3];
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: createLuminosityHighPassEffect(threshold, width, fallback),
        });
        pass.render(reference, rt, rs, 0, false);
        await compare(name);
      } finally {
        pass.dispose();
      }
    }
    for (const [name, effect, definition, values] of [
      [
        "blur horizontal",
        createDirectionalBlurEffect("horizontal", 0.083),
        HorizontalBlurShader,
        { h: 0.083 },
      ] as const,
      [
        "blur vertical",
        createDirectionalBlurEffect("vertical", 0.12),
        VerticalBlurShader,
        { v: 0.12 },
      ] as const,
      [
        "tilt h",
        createTiltShiftEffect("horizontal", 0.13, 0.35),
        HorizontalTiltShiftShader,
        { h: 0.13, r: 0.35 },
      ] as const,
      [
        "tilt v",
        createTiltShiftEffect("vertical", 0.17, 0.6),
        VerticalTiltShiftShader,
        { v: 0.17, r: 0.6 },
      ] as const,
      [
        "focus",
        createFocusEffect(24, 16),
        FocusShader,
        { screenWidth: 24, screenHeight: 16 },
      ] as const,
      [
        "focus custom",
        createFocusEffect(24, 16, 1.2, 0.03),
        FocusShader,
        {
          screenWidth: 24,
          screenHeight: 16,
          sampleDistance: 1.2,
          waveFactor: 0.03,
        },
      ] as const,
      ...(["left", "right", "top", "bottom"] as const).map(
        (side, i) =>
          [side, createMirrorEffect(side), MirrorShader, { side: i }] as const,
      ),
      ...(
        [
          [1, 1],
          [0, 1],
          [1.6, 1.2],
        ] as const
      ).map(
        ([offset, darkness]) =>
          [
            "vignette",
            createVignetteEffect(offset, darkness),
            VignetteShader,
            { offset, darkness },
          ] as const,
      ),
      ...(
        [
          [6, 0],
          [3.5, -0.37],
        ] as const
      ).map(
        ([sides, angle]) =>
          [
            "kaleido",
            createKaleidoscopeEffect(sides, angle),
            KaleidoShader,
            { sides, angle },
          ] as const,
      ),
    ]) {
      const pass = new ShaderPass(definition);
      try {
        for (const [key, value] of Object.entries(values))
          pass.uniforms[key].value = value;
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect,
        });
        pass.render(reference, rt, rs, 0, false);
        await compare(name);
      } finally {
        pass.dispose();
      }
    }
    for (const [weights, x, y] of [
      [[1], 0.2, 0],
      [[1.25, -0.25], 1 / 24, -1 / 16],
      [[-0.2, 0.3, 0.4, 0.5], -1 / 24, 1 / 16],
      [createGaussianKernel(5), 1 / 24, 0],
    ] as const) {
      const referencePass = new ShaderPass({
        ...ConvolutionShader,
        defines: {
          KERNEL_SIZE_FLOAT: weights.length.toFixed(1),
          KERNEL_SIZE_INT: String(weights.length),
        },
      });
      try {
        referencePass.uniforms.uImageIncrement.value.set(x, y);
        referencePass.uniforms.cKernel.value = [...weights];
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: createConvolutionEffect(weights, [x, y]),
        });
        referencePass.render(reference, rt, rs, 0, false);
        await compare("convolution");
      } finally {
        referencePass.dispose();
      }
    }
    return samples;
  } finally {
    source.dispose();
    target.dispose();
    native.dispose();
    rd.dispose();
    rf.dispose();
    rs.dispose();
    rt.dispose();
    reference.dispose();
  }
}
declare global {
  interface Window {
    dotFilmProbe: typeof probe;
  }
}
window.dotFilmProbe = probe;
document.body.dataset.dotFilm = "ready";
