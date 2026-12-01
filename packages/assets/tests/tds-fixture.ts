export const word = (n: number) => [n & 255, (n >>> 8) & 255];
export const dword = (n: number) => [...word(n), ...word(n >>> 16)];
export function f(value: number) {
  const b = new DataView(new ArrayBuffer(4));
  b.setFloat32(0, value, true);
  return [...new Uint8Array(b.buffer)];
}
export const str = (s: string) => [...Array.from(s, (c) => c.charCodeAt(0)), 0];
export const chunk = (id: number, ...items: number[][]) => {
  const data = items.flat();
  return [...word(id), ...dword(data.length + 6), ...data];
};
export const part = (...data: number[][]) =>
  chunk(0x4000, str("object"), chunk(0x4100, ...data));
export const file = (...parts: number[][]) =>
  chunk(0x4d4d, chunk(0x3d3d, ...parts));
export const points = chunk(
  0x4110,
  word(3),
  [0, 0, 0, 1, 0, 0, 0, 1, 0].flatMap(f),
);
export const face = [...word(0), ...word(1), ...word(2), ...word(7)];

/** A translated, rotated and nonuniformly scaled two-triangle object with four independent texture slots. */
export function framedTds(
  wire: boolean,
  frame = [0, -2, 0, 0, 0, 3, -4, 0, 0, 5, 7, 9],
  sharedImage?: string,
) {
  const map = (id: number, name: string, i: number) =>
    chunk(
      id,
      chunk(0xa300, str(sharedImage ?? name)),
      chunk(0xa354, f(i + 1)),
      chunk(0xa356, f(1 / i)),
      chunk(0xa358, f(i / 8)),
      chunk(0xa35a, f(-i / 4)),
    );
  const mat = chunk(
    0xafff,
    chunk(0xa000, str("paint")),
    chunk(0xa020, chunk(wire ? 0x12 : 0x11, [128, 200, 64])),
    chunk(0xa030, chunk(wire ? 0x12 : 0x11, [160, 80, 40])),
    chunk(0xa040, chunk(0x30, word(40))),
    chunk(0xa050, chunk(0x30, word(25))),
    chunk(0xa081),
    ...(wire ? [chunk(0xa085), chunk(0xa087, [3])] : []),
    map(0xa200, "diffuse.png", 1),
    map(0xa204, "specular.png", 2),
    map(0xa230, "bump.png", 3),
    map(0xa210, "alpha.png", 4),
  );
  const vertices = chunk(
    0x4110,
    word(4),
    [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0].flatMap(f),
  );
  const faces = chunk(
    0x4120,
    word(2),
    [0, 1, 2, 7, 0, 2, 3, 7].flatMap(word),
    chunk(0x4130, str("paint"), word(2), word(0), word(1)),
  );
  const uv = chunk(0x4140, word(4), [0, 0, 1, 0, 1, 1, 0, 1].flatMap(f));
  return Uint8Array.from(
    file(mat, part(vertices, faces, uv, chunk(0x4160, frame.flatMap(f)))),
  ).buffer;
}
