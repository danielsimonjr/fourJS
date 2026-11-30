import * as THREE from "three";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { exportRenderTargetExr, exportRenderTargetKtx2 } from "fourJS";
import {
  createExrLoader,
  createCubeLutLoader,
  createImageLutLoader,
  parseKtx2,
} from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  ColorLutEffect,
  createBloomPasses,
  Mesh,
  RenderTarget,
  type OutputTransformEffect,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads the floating scene target before presenting it with each output curve. */
export async function probeHdrOutput(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({
    width: 4,
    height: 4,
    format: "rgba16float",
  });
  const output = new RenderTarget({ width: 4, height: 4, colorSpace: "srgb" });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [4, 1, 0.25, 1] });
  try {
    const scene = new Scene();
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
    camera.transform.position.z = 2;
    camera.updateProjectionMatrix();
    scene.add(camera, new Mesh(geometry, material));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const stored = Array.from(
      new Float32Array(await renderer.readPixels(target)).slice(0, 4),
    );
    const present = async (effect: OutputTransformEffect) => {
      renderer.renderEffect({
        kind: "effect",
        source: target.colorTexture,
        target: output,
        effect,
      });
      return Array.from(
        new Uint8Array(await renderer.readPixels(output)).slice(0, 4),
      );
    };
    const ktx = await exportRenderTargetKtx2(renderer, target);
    const info = parseKtx2(ktx.buffer);
    const exr = await exportRenderTargetExr(renderer, target);
    const decoded = await createExrLoader().load(
      new Response(exr),
      "capture.exr",
    );
    const samples = {
      exrPixel: Array.from(decoded.data.slice(0, 4)),
      capturedFormat: info.vkFormat,
      capturedPixel: Array.from(
        new Uint16Array(ktx.buffer, info.levels[0].byteOffset, 4),
      ),
      floating: renderer.capabilities.floatRenderTargets,
      stored,
      reinhard: await present({
        kind: "output-transform",
        toneMapping: "reinhard",
        exposure: 0.5,
      }),
      aces: await present({
        kind: "output-transform",
        toneMapping: "aces",
        exposure: 0.5,
      }),
      cineon: await present({
        kind: "output-transform",
        toneMapping: "cineon",
        exposure: 0.5,
      }),
      neutral: await present({
        kind: "output-transform",
        toneMapping: "neutral",
        exposure: 0.5,
      }),
      neutralDark: await present({
        kind: "output-transform",
        toneMapping: "neutral",
        exposure: 0.0625,
      }),
      linear: await present({ kind: "output-transform", exposure: 0.125 }),
      defaults: await present({ kind: "output-transform" }),
    };
    renderer.render(
      new Scene(),
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0.5] }],
      undefined,
      target,
    );
    const transparent = await present({
      kind: "output-transform",
      toneMapping: "aces",
    });
    const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
    const pass = new OutputPass(),
      read = new THREE.WebGLRenderTarget(1, 1),
      write = new THREE.WebGLRenderTarget(1, 1);
    const texels = new Float32Array(4),
      texture = new THREE.DataTexture(
        texels,
        1,
        1,
        THREE.RGBAFormat,
        THREE.FloatType,
      );
    read.texture.dispose();
    read.texture = texture;
    const comparisons = [];
    try {
      for (const color of [
        [0.18, 0.18, 0.18],
        [4, 4, 4],
        [8, 0.015625, 0.0625],
        [0.03125, 5, 12],
        [0.01, 0.02, 0.06],
        [0, 0, 0],
      ]) {
        material.setColor(color[0], color[1], color[2], 0.5);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        texels.set(
          new Float32Array(await renderer.readPixels(target)).subarray(0, 4),
        );
        texture.needsUpdate = true;
        for (const [tone, mode] of [
          ["linear", THREE.LinearToneMapping],
          ["aces-filmic", THREE.ACESFilmicToneMapping],
          ["agx", THREE.AgXToneMapping],
        ] as const) {
          reference.toneMapping = mode;
          reference.toneMappingExposure = 0.75;
          pass.render(reference, write, read, 0, false);
          const expected = new Uint8Array(4);
          reference.readRenderTargetPixels(write, 0, 0, 1, 1, expected);
          const actual = await present({
            kind: "output-transform",
            toneMapping: tone,
            exposure: 0.75,
          });
          comparisons.push({
            tone,
            color,
            actual,
            expected: Array.from(expected),
          });
        }
      }
    } finally {
      pass.dispose();
      read.dispose();
      write.dispose();
      texture.dispose();
      reference.dispose();
    }
    const extended = new RenderTarget({
      width: 4,
      height: 4,
      format: "rgba16float",
      colorSpace: "srgb",
    });
    const peaks = [];
    try {
      material.setColor(4, 0.25, 0, 1);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      for (const toneMapping of ["none", "linear"] as const) {
        renderer.renderEffect({
          kind: "effect",
          source: target.colorTexture,
          target: extended,
          effect: { kind: "output-transform", toneMapping },
        });
        peaks.push(new Float32Array(await renderer.readPixels(extended))[0]);
      }
    } finally {
      extended.dispose();
    }
    return { ...samples, transparent, comparisons, peaks };
  } finally {
    geometry.dispose();
    material.dispose();
    output.dispose();
    target.dispose();
    renderer.dispose();
  }
}

/** Measures the bloom kernel around one bright HDR texel. */
export async function probeBloom(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 9;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const make = () =>
    new RenderTarget({ width: 9, height: 9, format: "rgba16float" });
  const source = make(),
    horizontal = make(),
    vertical = make(),
    target = make();
  const geom = planeGeometry({ width: 2 / 9, height: 2 / 9 });
  const mat = new UnlitMaterial({ color: [4, 0, 0, 1] });
  try {
    const scene = new Scene(),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        bottom: -1,
        top: 1,
        near: 0.1,
        far: 10,
      });
    camera.transform.position.z = 2;
    camera.updateProjectionMatrix();
    scene.add(camera, new Mesh(geom, mat));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0.5] }],
      undefined,
      source,
    );
    async function draw(threshold: number) {
      for (const pass of createBloomPasses({
        source,
        horizontal,
        vertical,
        target,
        threshold,
      }))
        renderer.renderEffect(pass);
      const rgba = new Float32Array(await renderer.readPixels(target));
      const sample = (x: number, y: number) =>
        Array.from(rgba.subarray(4 * (9 * y + x), 4 * (9 * y + x) + 4));
      return [
        sample(4, 4),
        sample(4, 3),
        sample(3, 4),
        sample(3, 3),
        sample(0, 0),
      ];
    }
    return { bloom: await draw(0.5), below: await draw(1) };
  } finally {
    geom.dispose();
    mat.dispose();
    for (const rt of [source, horizontal, vertical, target]) rt.dispose();
    renderer.dispose();
  }
}

/** Samples a loaded .cube table using non-unit input domains, HDR output, and preserved source alpha. */
export async function probeColorLut(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerEffectPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const source = new RenderTarget({
      width: 4,
      height: 4,
      format: "rgba16float",
    }),
    target = new RenderTarget({ width: 4, height: 4, format: "rgba16float" });
  const rows = ["LUT_3D_SIZE 2", "DOMAIN_MIN -1 0 1", "DOMAIN_MAX 1 2 3"];
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) rows.push(`${z * 4} ${x} ${y}`);
  const lut = await createCubeLutLoader().load(
    new Response(rows.join("\n")),
    "grade.cube",
  );
  const grade = new ColorLutEffect(lut);
  const pixels = new Uint8Array(3 ** 3 * 4);
  for (let z = 0; z < 3; z++)
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++)
        pixels.set(
          [
            Math.round(y * 127.5),
            Math.round(z * 127.5),
            Math.round(x * 127.5),
            0,
          ],
          4 * ((z * 3 + y) * 3 + x),
        );
  const strip = await createImageLutLoader({
    decode: () => ({ width: 3, height: 9, data: pixels }),
  }).load(new Response(pixels), "strip.png");
  const image = new ColorLutEffect(strip);
  try {
    const scene = new Scene(),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        bottom: -1,
        top: 1,
        near: 0.1,
        far: 10,
      });
    scene.add(camera);
    resolveWorldTransforms(scene);
    const paint = (values: [number, number, number, number]) =>
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: values }],
        undefined,
        source,
      );
    async function draw(effect: typeof grade | { kind: "copy" }) {
      renderer.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect,
      });
      return Array.from(
        new Float32Array(await renderer.readPixels(target)).slice(0, 4),
      );
    }
    paint([0.5, 0.5, 2.5, 0.375]);
    const full = await draw(grade);
    grade.intensity = 0.25;
    const partial = await draw(grade);
    grade.intensity = 0;
    const reset = await draw(grade);
    const copy = await draw({ kind: "copy" });
    paint([2, -0.5, 4, 0.125]);
    grade.intensity = 1;
    const clamped = await draw(grade);
    paint([0.25, 0.75, 1, 0.25]);
    const gradedImage = await draw(image);
    return { full, partial, reset, copy, clamped, gradedImage };
  } finally {
    image.dispose();
    grade.dispose();
    target.dispose();
    source.dispose();
    renderer.dispose();
  }
}
