/** Encodes bottom-up RGBA8 texels as a top-down PNG using stored DEFLATE blocks. */
export function encodeRgbaPng(
  width: number,
  height: number,
  pixels: Uint8Array,
): Uint8Array {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height * 4 !== pixels.length
  )
    throw new RangeError("Expected tightly packed RGBA8 texels.");
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = (height - 1 - y) * stride;
    raw.set(pixels.subarray(start, start + stride), y * (stride + 1) + 1);
  }
  const deflate = new Uint8Array(
    6 + raw.length + 5 * Math.ceil(raw.length / 65535),
  );
  deflate.set([0x78, 0x01]);
  const compressed = new DataView(deflate.buffer);
  let cursor = 2;
  for (let offset = 0; offset < raw.length; offset += 65535) {
    const count = Math.min(65535, raw.length - offset);
    deflate[cursor] = Number(offset + count === raw.length);
    compressed.setUint16(cursor + 1, count, true);
    compressed.setUint16(cursor + 3, ~count, true);
    deflate.set(raw.subarray(offset, offset + count), cursor + 5);
    cursor += 5 + count;
  }
  let a = 1;
  let b = 0;
  for (const byte of raw) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  compressed.setUint32(cursor, (b << 16) | a);
  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header.set([8, 6], 8);
  const png = new Uint8Array(8 + 36 + header.length + deflate.length);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(png.buffer);
  cursor = 8;
  function chunk(type: string, payload: Uint8Array) {
    view.setUint32(cursor, payload.length);
    png.set(new TextEncoder().encode(type), cursor + 4);
    png.set(payload, cursor + 8);
    let crc = 0xffffffff;
    const end = cursor + 8 + payload.length;
    for (let i = cursor + 4; i < end; i++) {
      crc ^= png[i];
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    view.setUint32(end, ~crc);
    cursor = end + 4;
  }
  chunk("IHDR", header);
  chunk("IDAT", deflate);
  chunk("IEND", new Uint8Array());
  return png;
}
