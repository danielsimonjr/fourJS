import { expect, it } from "vitest";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { createPlyLoader } from "../src/index.js";

const points = [
  [-1, 0, 0, 0, 0, 255, 128, 0, 128],
  [1, 0, 0, 1, 0, 16, 255, 32, 255],
  [1, 1, 0, 1, 1, 0, 0, 255, 0],
  [-1, 1, 0, 0, 1, 64, 128, 192, 64],
];
function fixture(format) {
  const head = `ply
format ${format} 1.0
element vertex 4
property float x
property float y
property float z
property float s
property float t
property uchar red
property uchar green
property uchar blue
property uchar alpha
element face 1
property list uchar int vertex_indices
end_header
`;
  const encode = (s) => new TextEncoder().encode(s);
  if (format === "ascii")
    return encode(
      head + points.map((row) => row.join(" ")).join("\n") + "\n4 0 1 2 3\n",
    );
  const little = format === "binary_little_endian";
  const header = encode(head);
  const bytes = new Uint8Array(header.length + 24 * points.length + 17);
  bytes.set(header);
  const view = new DataView(bytes.buffer);
  let offset = header.length;
  for (const row of points) {
    for (const v of row.slice(0, 5)) {
      view.setFloat32(offset, v, little);
      offset += 4;
    }
    bytes.set(row.slice(5), offset);
    offset += 4;
  }
  bytes[offset++] = 4;
  for (let i = 0; i < 4; i++) {
    view.setInt32(offset, i, little);
    offset += 4;
  }
  return bytes;
}

it.each(["ascii", "binary_little_endian", "binary_big_endian"])(
  "compares a textured RGBA quad against r187 PLYLoader (%s)",
  (format) => {
    const bytes = fixture(format);
    const reference = new PLYLoader().parse(bytes.buffer);
    const mesh = createPlyLoader().parse(bytes);
    expect([...mesh.positions]).toEqual(
      points.flatMap((row) => row.slice(0, 3)),
    );
    expect([...mesh.positions]).toEqual([
      ...reference.attributes.position.array,
    ]);
    expect([...mesh.uvs]).toEqual([...reference.attributes.uv.array]);
    expect([...mesh.indices]).toEqual([0, 1, 2, 0, 2, 3]);
    expect([...mesh.indices]).toEqual([...reference.index.array]);
    const color = reference.attributes.color;
    expect(color.itemSize).toBe(3);
    for (const [i, row] of points.entries()) {
      // r187 requantizes decoded linear RGB to normalized bytes. FourJS
      // retains float RGB and linear alpha. Compare at the common precision.
      for (let c = 0; c < 3; c++) {
        const encoded = row[5 + c] / 255;
        const linear =
          encoded <= 0.04045
            ? encoded / 12.92
            : ((encoded + 0.055) / 1.055) ** 2.4;
        const actual = mesh.colors[i * 4 + c];
        expect(actual).toBeCloseTo(linear, 6);
        expect(Math.abs(actual - color.getComponent(i, c))).toBeLessThanOrEqual(
          0.5 / 255 + 1e-7,
        );
      }
      expect(mesh.colors[4 * i + 3]).toBeCloseTo(row[8] / 255, 6);
    }
    reference.dispose();
  },
);

it.each(["ascii", "binary_little_endian", "binary_big_endian"])(
  "matches r187 PLY header offsets with CR, CRLF and LF (%s)",
  (format) => {
    const encoder = new TextEncoder();
    for (const ending of ["\r", "\r\n", "\n"]) {
      const header = encoder.encode(
        [
          "ply",
          "format " + format + " 1.0",
          "element vertex 1",
          "property uchar x",
          "property uchar y",
          "property uchar z",
          "end_header",
          "",
        ].join(ending),
      );
      // The first binary byte is LF, even after a CR-only header.
      const body =
        format === "ascii"
          ? encoder.encode("10 13 42" + ending)
          : Uint8Array.of(10, 13, 42);
      const bytes = new Uint8Array(header.length + body.length);
      bytes.set(header);
      bytes.set(body, header.length);
      const reference = new PLYLoader().parse(bytes.buffer);
      const mesh = createPlyLoader().parse(bytes);
      expect([...mesh.positions]).toEqual([10, 13, 42]);
      expect([...mesh.positions]).toEqual([
        ...reference.attributes.position.array,
      ]);
      reference.dispose();
    }
  },
);
