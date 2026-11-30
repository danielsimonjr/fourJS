import type { BufferGeometry } from "./buffer-geometry.js";

/** Controls the output resolution, UV channel, and integer tile of a UV diagram. */
export interface UvLayoutOptions {
  readonly size?: number;
  readonly channel?: 0 | 1;
  readonly tile?: readonly [number, number];
  readonly labels?: boolean;
  /** Repeat off-tile face and corner labels into the selected texture tile. */
  readonly wrapLabels?: boolean;
}

/** Draw an indexed or unindexed triangle UV layout as a standalone SVG, including face and vertex IDs. */
export function uvLayoutSvg(
  geometry: BufferGeometry,
  options: UvLayoutOptions = {},
): string {
  const size = options.size ?? 1024;
  const [tileU, tileV] = options.tile ?? [0, 0];
  const uv = options.channel === 1 ? geometry.uvs1 : geometry.uvs;
  if (
    !Number.isSafeInteger(size) ||
    size < 2 ||
    ![tileU, tileV].every(Number.isSafeInteger)
  )
    throw new RangeError("Invalid UV diagram size or tile.");
  if (geometry.mode !== "triangles" || !uv)
    throw new RangeError(
      "A UV diagram requires triangle geometry with the selected UV channel.",
    );
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" overflow="hidden">`,
    '<rect width="100%" height="100%" fill="white"/>',
  ];
  function label(id: string, x: number, y: number, corner: boolean) {
    const font = corner ? 12 : 18;
    const fill = corner ? "#bfbfbf" : "#3f3f3f";
    function place(u: number, v: number) {
      lines.push(
        `<text x="${u * size}" y="${(1 - v) * size}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${font}" fill="${fill}">${id}</text>`,
      );
    }
    place(x, y);
    if (options.wrapLabels && (x < 0 || x >= 1 || y < 0 || y >= 1))
      place(x - Math.floor(x), y - Math.floor(y));
  }
  const x = [0, 0, 0],
    y = [0, 0, 0],
    ids = [0, 0, 0];
  for (let i = 0; i < geometry.drawCount; i += 3) {
    for (let c = 0; c < 3; c++) {
      const id = geometry.indices?.[i + c] ?? i + c;
      ids[c] = id;
      x[c] = uv[2 * id] - tileU;
      y[c] = uv[2 * id + 1] - tileV;
      if (!Number.isFinite(x[c]) || !Number.isFinite(y[c]))
        throw new RangeError(
          "UV layout contains an invalid index or coordinate.",
        );
    }
    const coordinates = x.map(
      (u, c) => `${u * (size - 2) + 0.5},${(1 - y[c]) * (size - 2) + 0.5}`,
    );
    lines.push(
      `<polygon points="${coordinates.join(" ")}" fill="none" stroke="#3f3f3f"/>`,
    );
    if (options.labels !== false) {
      const cx = (x[0] + x[1] + x[2]) / 3,
        cy = (y[0] + y[1] + y[2]) / 3;
      label(String(i / 3), cx, cy, false);
      for (let c = 0; c < 3; c++)
        label(
          "abc"[c] + String(ids[c]),
          (x[c] + cx) / 2,
          (y[c] + cy) / 2,
          true,
        );
    }
  }
  lines.push("</svg>");
  return lines.join("\n");
}
