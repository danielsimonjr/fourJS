import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  createMotionBlurPass,
  encodeFloat16,
  RenderTarget,
  Texture,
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

const width = 8,
  height = 4;
const displacements = [
  [0, 0],
  [-3, 2],
  [5, 1],
  [0, -3],
  [2, 0],
];

/** Compares every channel against a clamped bilinear sampler in pixel coordinates. */
export async function probeMotionBlur(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(width, height);
  const rgba = new Uint8Array(width * height * 4);
  const words = new Uint16Array(rgba.length);
  function motion(x: number, y: number) {
    return displacements[(x + 2 * y) % displacements.length];
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba.set(
        [
          (x * 49 + y * 27) % 256,
          (y * 83 + x * 17) % 256,
          (x * y * 75) % 256,
          (x * 97 + y * 61) % 256,
        ],
        i,
      );
      const [dx, dy] = motion(x, y);
      words[i] = encodeFloat16(dx / width);
      words[i + 1] = encodeFloat16(dy / height);
    }
  const source = new RenderTarget({ width, height, depth: false });
  const target = new RenderTarget({ width, height, depth: false });
  const velocityTarget = new RenderTarget({
    width,
    height,
    depth: false,
    format: "rgba16float",
  });
  const image = new Texture({ width, height, role: "data", data: rgba });
  const velocity = new Texture({
    width,
    height,
    role: "data",
    format: "rgba16float",
    filter: "nearest",
    data: new Uint8Array(words.buffer),
  });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("image");
  function upload(texture: Texture, dest: RenderTarget) {
    r.renderEffect({
      kind: "effect",
      source: target.colorTexture,
      target: dest,
      effect: { kind: "graph", graph: b.graph(), textures: { image: texture } },
    });
  }
  function bilinear(x: number, y: number, channel: number) {
    const left = Math.floor(x),
      bottom = Math.floor(y);
    let sum = 0;
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        const ix = Math.max(0, Math.min(width - 1, left + i));
        const iy = Math.max(0, Math.min(height - 1, bottom + j));
        sum +=
          rgba[(iy * width + ix) * 4 + channel] *
          (1 - Math.abs(x - left - i)) *
          (1 - Math.abs(y - bottom - j));
      }
    return sum;
  }
  try {
    upload(image, source);
    upload(velocity, velocityTarget);
    const errors = [];
    for (const [samples, strength, fromTarget] of [
      [5, 1.5, false],
      [16, 1, true],
      [1, 1, false],
      [5, 0, true],
    ] as const) {
      const useDefaults = samples === 16;
      r.renderEffect(
        createMotionBlurPass({
          source,
          target,
          velocity: fromTarget ? velocityTarget.colorTexture : velocity,
          ...(useDefaults ? {} : { samples, strength }),
        }),
      );
      const bytes = new Uint8Array(await r.readPixels(target));
      let maxError = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const [dx, dy] = motion(x, y);
          for (let c = 0; c < 4; c++) {
            let sum = 0;
            for (let tap = 0; tap < samples; tap++) {
              const t =
                samples === 1 ? 0 : strength * (tap / (samples - 1) - 0.5);
              sum += bilinear(x + dx * t, y + dy * t, c);
            }
            maxError = Math.max(
              maxError,
              Math.abs(
                bytes[(y * width + x) * 4 + c] - Math.round(sum / samples),
              ),
            );
          }
        }
      errors.push(maxError);
    }
    return errors;
  } finally {
    image.dispose();
    velocity.dispose();
    source.dispose();
    target.dispose();
    velocityTarget.dispose();
    r.dispose();
  }
}
