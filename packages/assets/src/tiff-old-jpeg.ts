/** A numeric field in a classic TIFF directory. */
interface TiffField {
  count: number;
  at(index: number): number;
}
type ReadField = (tag: number) => TiffField | undefined;

function segment(marker: number, payload: number[]) {
  const length = payload.length + 2;
  return [255, marker, length >>> 8, length & 255, ...payload];
}
function slice(bytes: Uint8Array, at: number, length: number) {
  if (at + length > bytes.length)
    throw new RangeError("Truncated old TIFF JPEG table.");
  return bytes.subarray(at, at + length);
}
function scanHeader(data: Uint8Array) {
  if (data[0] !== 255 || data[1] !== 218) return;
  const length = data[2] * 256 + data[3];
  if (!Number.isInteger(length) || length < 6 || length + 2 > data.length)
    throw new RangeError("Invalid old TIFF JPEG scan header.");
  return data.subarray(0, length + 2);
}

/** Extract the JPEG frame and optional full image stream supplied by TIFF's interchange tags. */
export function oldTiffInterchange(
  bytes: Uint8Array,
  field: ReadField,
  samples: number,
) {
  let frameSize = -1;
  const offset = field(513)?.at(0),
    length = field(514)?.at(0);
  if (offset !== undefined && length !== undefined) {
    const table = slice(bytes, offset, length);
    if (table[0] !== 255 || table[1] !== 216)
      throw new RangeError("Invalid old TIFF JPEG interchange header.");
    let end = 2;
    while (end < table.length) {
      const marker = table[end + 1];
      if (table[end] !== 255)
        throw new RangeError("Invalid old TIFF JPEG interchange marker.");
      if (marker === 217 || marker === 218) break;
      const size = table[end + 2] * 256 + table[end + 3];
      if (!Number.isInteger(size) || size < 2 || end + size + 2 > table.length)
        throw new RangeError("Truncated old TIFF JPEG interchange header.");
      if (marker === 192) {
        if (size !== 8 + samples * 3 || table[end + 9] !== samples)
          throw new RangeError("Invalid old TIFF JPEG frame header.");
        frameSize = end + 5;
      }
      end += size + 2;
    }
    if (frameSize >= 0) {
      const scan = scanHeader(table.subarray(end));
      const complete =
        scan && table.at(-2) === 255 && table.at(-1) === 217
          ? table
          : undefined;
      return { prefix: table.subarray(0, end), frameSize, scan, complete };
    }
  }
}

/** Reassemble baseline JPEG strips from a TIFF 6.0 interchange header or separate quantization and Huffman tables. */
export function oldTiffJpegBlocks(
  bytes: Uint8Array,
  field: ReadField,
  samples: number,
  interchange?: ReturnType<typeof oldTiffInterchange>,
) {
  if ((field(512)?.at(0) ?? 1) !== 1)
    throw new RangeError("Unsupported old TIFF JPEG process.");
  let prefix = interchange?.prefix,
    frameSize = interchange?.frameSize ?? -1;
  let scan: Uint8Array | undefined = interchange?.scan;
  function readPrefix() {
    const parts = [255, 216],
      selectors: number[][] = [];
    for (const tag of [519, 520, 521]) {
      const tables = field(tag);
      if (!tables || (tables.count !== 1 && tables.count !== samples))
        throw new RangeError("Missing old TIFF JPEG component tables.");
      const ids: number[] = [];
      for (let i = 0; i < tables.count; i++) {
        const table = tables.at(i);
        let length = 64;
        if (tag !== 519) {
          const symbols = slice(bytes, table, 16).reduce((a, b) => a + b, 0);
          if (symbols === 0 || symbols > 256)
            throw new RangeError("Invalid old TIFF JPEG Huffman table.");
          length = symbols + 16;
        }
        const value = slice(bytes, table, length);
        parts.push(
          ...segment(tag === 519 ? 219 : 196, [
            (tag === 521 ? 16 : 0) + i,
            ...value,
          ]),
        );
        ids.push(i);
      }
      selectors.push(ids);
    }
    const restart = field(515)?.at(0) ?? 0;
    if (restart) parts.push(...segment(221, [restart >>> 8, restart & 255]));
    const sub = field(530);
    const horizontal = sub?.at(0) ?? 2,
      vertical = sub && sub.count > 1 ? sub.at(1) : 2;
    if (![1, 2, 4].includes(horizontal) || ![1, 2, 4].includes(vertical))
      throw new RangeError("Invalid old TIFF JPEG subsampling.");
    const frame = [8, 0, 0, 0, 0, samples],
      header = [samples];
    for (let c = 0; c < samples; c++) {
      frame.push(
        c + 1,
        c === 0 && samples === 3 ? horizontal * 16 + vertical : 17,
        selectors[0][c] ?? 0,
      );
      header.push(
        c + 1,
        ((selectors[1][c] ?? 0) << 4) | (selectors[2][c] ?? 0),
      );
    }
    frameSize = parts.length + 5;
    scan = Uint8Array.from(segment(218, [...header, 0, 63, 0]));
    return Uint8Array.from([...parts, ...segment(192, frame)]);
  }
  return (block: Uint8Array, width: number, height: number) => {
    if (block[0] === 255 && block[1] === 216) return block;
    prefix ??= readPrefix();
    const header = scanHeader(block);
    if (header) scan = header;
    if (!scan) throw new RangeError("Missing old TIFF JPEG scan header.");
    const entropy = header ? block.subarray(header.length) : block;
    const assembled = new Uint8Array(
      prefix.length + scan.length + entropy.length + 2,
    );
    assembled.set(prefix);
    const dims = new DataView(assembled.buffer);
    dims.setUint16(frameSize, height);
    dims.setUint16(frameSize + 2, width);
    assembled.set(scan, prefix.length);
    assembled.set(entropy, prefix.length + scan.length);
    assembled.set([255, 217], assembled.length - 2);
    return assembled;
  };
}
