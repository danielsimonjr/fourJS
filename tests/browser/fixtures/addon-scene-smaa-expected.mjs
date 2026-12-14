import { SIZE } from "./addon-scene-inputs-expected.mjs";

// Decode the pinned data URLs independently from fourJS's packed tables.
export async function lookup(source, method, width, height) {
  const match = new RegExp(
    "_get" +
      method +
      "Texture\\(\\)\\s*\\{\\s*return '(data:image/png;base64,[^']+)'",
  ).exec(source);
  if (!match) throw Error("missing " + method + " image");
  const image = new Image();
  image.src = match[1];
  await image.decode();
  if (image.width !== width || image.height !== height)
    throw Error("wrong " + method + " dimensions");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return new Uint8Array(context.getImageData(0, 0, width, height).data);
}
function at(data, width, height, x, y, c) {
  const i = Math.max(0, Math.min(width - 1, x));
  const j = Math.max(0, Math.min(height - 1, y));
  return data[4 * (i + j * width) + c];
}
function linear(data, width, height, x, y, c) {
  const i = Math.floor(x),
    j = Math.floor(y);
  const row = (k) =>
    (1 - x + i) * at(data, width, height, i, k, c) +
    (x - i) * at(data, width, height, i + 1, k, c);
  return row(j) * (1 - y + j) + row(j + 1) * (y - j);
}
// Use the rendered colour bytes so the edge detector is tested independently
// of differences in subpixel coverage on the two rasterizers.
export function edges(color, threshold) {
  const out = new Uint8Array(color.length);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const delta = (a, b) =>
        Math.max(
          ...[0, 1, 2].map((c) =>
            Math.abs(
              at(color, SIZE, SIZE, x, y, c) -
                at(color, SIZE, SIZE, x + a, y + b, c),
            ),
          ),
        );
      const left = delta(-1, 0),
        top = delta(0, 1);
      const cutoff = Math.max(
        threshold * 255,
        0.5 *
          Math.max(
            left,
            top,
            delta(1, 0),
            delta(0, -1),
            delta(-2, 0),
            delta(0, 2),
          ),
      );
      const offset = 4 * (x + y * SIZE);
      if (left >= cutoff) out[offset] = 255;
      if (top >= cutoff) out[offset + 1] = 255;
    }
  return out;
}
// r187 SMAASearchXLeft/Right in pixel units. Search is point sampled,
// while edge crossings and the area image use bilinear filtering.
export function horizontal(edge, area, search, x, y) {
  const sample = (u, v, c) => linear(edge, SIZE, SIZE, u, v, c) / 255;
  function end(sign) {
    let u = x + (sign < 0 ? -0.25 : 1.25);
    for (let i = 0; i < 8; i++) {
      const r = sample(u, y + 0.125, 0),
        g = sample(u, y + 0.125, 1);
      u += 2 * sign;
      if (i === 7 || g <= 0.8281 || r !== 0) {
        const correction = at(
          search,
          66,
          33,
          Math.floor((r + (sign > 0 ? 1 : 0)) * 33),
          Math.floor(g * 33),
          0,
        );
        return u + sign * (correction - 3.25);
      }
    }
  }
  const left = end(-1),
    right = end(1);
  const a =
    16 * Math.round(4 * sample(left, y + 0.25, 0)) +
    Math.sqrt(Math.abs(left - x));
  const b =
    16 * Math.round(4 * sample(right + 1, y + 0.25, 0)) +
    Math.sqrt(Math.abs(right - x));
  return [0, 1].map((c) => linear(area, 160, 560, a, b, c));
}
