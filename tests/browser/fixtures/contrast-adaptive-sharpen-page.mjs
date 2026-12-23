import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  Texture,
  RenderTarget,
  createContrastAdaptiveSharpenEffect,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/contrast-adaptive-sharpen-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function pattern(w, h) {
  const bytes = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const row = Math.min(y, h - 1 - y),
        i = (y * w + x) * 4;
      bytes.set(
        [
          30 + ((x * 13 + row * 19) % 180),
          40 + ((x * 17 + row * 23) % 160),
          35 + ((x * 23 + row * 11) % 160),
          40 + ((x * 7 + row * 3) % 211),
        ],
        i,
      );
      if (x < 4) bytes.set([0, 0, 0], i);
      if (x > w - 5) bytes.set([255, 255, 255], i);
    }
  return bytes;
}

// Independent edge oracle for the native clamped-border contract, evaluated in source byte units.
function borderPixel(bytes, w, h, x, y, stops, reduce) {
  const tap = (dx, dy) => {
    const qx = Math.max(0, Math.min(w - 1, x + dx)),
      qy = Math.max(0, Math.min(h - 1, y + dy));
    return bytes.slice((qy * w + qx) * 4, (qy * w + qx) * 4 + 4);
  };
  const center = tap(0, 0),
    ring = [tap(0, -1), tap(-1, 0), tap(1, 0), tap(0, 1)];
  let limit = 3 / 16;
  for (let channel = 0; channel < 3; channel++) {
    const v = ring.map((t) => t[channel]),
      low = Math.min(...v),
      high = Math.max(...v);
    limit = Math.min(
      limit,
      Math.min(low, center[channel]) / Math.max(4 * high, 1e-9),
      (255 - Math.max(high, center[channel])) / Math.max(4 * (255 - low), 1e-9),
    );
  }
  const luma = (t) => t[1] + (t[0] + t[2]) / 2,
    neighbors = ring.map(luma),
    range = [...neighbors, luma(center)];
  const noise =
    Math.abs(neighbors.reduce((a, b) => a + b) / 4 - luma(center)) /
    Math.max(Math.max(...range) - Math.min(...range), 255 / 65536);
  const weight =
    -limit * 2 ** -stops * (reduce ? 1 - 0.5 * Math.min(noise, 1) : 1);
  return [0, 1, 2]
    .map((c) =>
      Math.max(
        0,
        Math.min(
          255,
          Math.round(
            (center[c] + weight * ring.reduce((s, t) => s + t[c], 0)) /
              (1 + 4 * weight),
          ),
        ),
      ),
    )
    .concat(center[3]);
}

window.sharpenFrames = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("pattern");
  const copy = b.graph(),
    rows = [];
  const source = new RenderTarget({ width: 64, height: 5, depth: false }),
    destination = new RenderTarget({ width: 64, height: 5, depth: false });
  try {
    for (const [w, h, scale] of [
      [64, 5, 1],
      [96, 7, 2],
    ]) {
      source.resize(w, h);
      const width = w * scale,
        height = h * scale;
      destination.resize(width, height);
      const bytes = pattern(w, h),
        map = new Texture({
          width: w,
          height: h,
          data: bytes,
          filter: "nearest",
        });
      try {
        native.renderEffect({
          kind: "effect",
          source: destination.colorTexture,
          target: source,
          effect: { kind: "graph", graph: copy, textures: { pattern: map } },
        });
        for (const [stops, reduce] of [
          [0, false],
          [0, true],
          [0.2, false],
          [2, false],
        ]) {
          await new Promise(requestAnimationFrame);
          native.renderEffect({
            kind: "effect",
            source: source.colorTexture,
            target: destination,
            effect: createContrastAdaptiveSharpenEffect(stops, reduce),
          });
          const actual = new Uint8Array(await native.readPixels(destination));
          const expected = r187("expected");
          let maxError = 0,
            borderError = 0,
            changed = 0,
            difference = 0;
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
              const sx = Math.floor(x / scale),
                sy = Math.floor(y / scale);
              const i = (y * width + x) * 4,
                j = (sy * w + sx) * 4;
              if (actual[i + 3] !== bytes[j + 3])
                throw Error("Sharpen changed source alpha");
              // r187's loads cross the image boundary here. Native explicitly clamps the kernel.
              if (sx === 0 || sx === w - 1 || sy === 0 || sy === h - 1) {
                const oracle = borderPixel(bytes, w, h, sx, sy, stops, reduce);
                for (let c = 0; c < 4; c++)
                  borderError = Math.max(
                    borderError,
                    Math.abs(actual[i + c] - oracle[c]),
                  );
                continue;
              }
              for (let c = 0; c < 4; c++) {
                maxError = Math.max(
                  maxError,
                  Math.abs(actual[i + c] - expected[i + c]),
                );
                if (c < 3) difference += Math.abs(actual[i + c] - bytes[j + c]);
              }
              if (actual[i] !== bytes[j]) changed++;
            }
          rows.push({
            w,
            h,
            stops,
            reduce,
            maxError,
            borderError,
            changed,
            difference,
            first: [...actual.slice(0, 4)],
            last: [...actual.slice(-4)],
            edgeAlpha: [bytes[3], bytes[bytes.length - 1]],
          });
        }
      } finally {
        map.dispose();
      }
    }
    return rows;
  } finally {
    for (const resource of [source, destination, native]) resource.dispose();
  }
};
document.body.dataset.adaptiveSharpen = "ready";
