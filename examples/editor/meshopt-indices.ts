// Khronos EXT_meshopt_compression and KHR_meshopt_compression, Appendix A,
// modes 1 and 2. The cursor excludes the code table or padding at the end.
class IndexStream {
  private readonly output: DataView;
  private offset = 0;

  constructor(
    target: Uint8Array,
    private readonly stride: number,
    private readonly source: Uint8Array,
    private cursor: number,
    private readonly end: number,
  ) {
    this.output = new DataView(
      target.buffer,
      target.byteOffset,
      target.byteLength,
    );
  }

  byte() {
    if (this.cursor >= this.end) throw Error("Truncated meshopt index data.");
    return this.source[this.cursor++];
  }

  uint() {
    let value = 0;
    for (let shift = 0; shift < 32; shift += 7) {
      const byte = this.byte();
      value |= (byte & 127) << shift;
      if (byte < 128) return value >>> 0;
    }
    throw Error("Unterminated meshopt index delta.");
  }

  write(value: number) {
    if (this.stride === 2) this.output.setUint16(this.offset, value, true);
    else this.output.setUint32(this.offset, value, true);
    this.offset += this.stride;
  }

  finish() {
    if (this.cursor !== this.end) throw Error("Unused meshopt index data.");
  }
}

function delta(value: number) {
  return (value >>> 1) ^ -(value & 1);
}

function triangleList(
  stream: IndexStream,
  codes: Uint8Array,
  table: Uint8Array,
  version: number,
) {
  for (let i = 0; i < table.length; i++) {
    const pair = table[i];
    if ((i >= 14 && pair !== 0) || pair >= 0xf0 || (pair & 15) === 15)
      throw Error("Invalid meshopt triangle lookup table.");
  }

  // Circular histories. Counters also detect references before the first entry.
  const vertices = new Uint32Array(16);
  const edges = new Uint32Array(32);
  let vertexCount = 0,
    edgeCount = 0,
    next = 0,
    last = 0;
  function edge(a: number, b: number) {
    const slot = (edgeCount++ & 15) * 2;
    edges[slot] = a;
    edges[slot + 1] = b;
  }
  function recent(age: number) {
    if (age >= vertexCount) throw Error("Invalid meshopt vertex reference.");
    return vertices[(vertexCount - 1 - age) & 15];
  }
  function vertex(code: number) {
    if (code === 0) return next++ >>> 0;
    if (code === 15) {
      last = (last + delta(stream.uint())) >>> 0;
      return last;
    }
    return recent(code - 1);
  }
  // Before version 1, codes 13 and 14 were ordinary vertex history entries.
  const historyLimit = version === 0 ? 15 : 13;
  for (let i = 0; i < codes.length; i++) {
    const high = codes[i] >>> 4,
      low = codes[i] & 15;
    let a: number, b: number, c: number;
    if (high === 15) {
      const pair = low < 14 ? table[low] : stream.byte();
      if (low >= 14 && pair === 0) next = 0;
      const left = pair >>> 4,
        right = pair & 15;
      a = vertex(low === 15 ? 15 : 0);
      b = vertex(left);
      c = vertex(right);
      // Resolve all three against the history preceding this triangle.
      vertices[vertexCount++ & 15] = a;
      if (left === 0 || left === 15) vertices[vertexCount++ & 15] = b;
      if (right === 0 || right === 15) vertices[vertexCount++ & 15] = c;
      edge(b, a);
    } else {
      if (high >= edgeCount) throw Error("Invalid meshopt edge reference.");
      const slot = ((edgeCount - 1 - high) & 15) * 2;
      a = edges[slot];
      b = edges[slot + 1];
      if (low > 0 && low < historyLimit) c = recent(low);
      else {
        if (low === 0 || low === 15) c = vertex(low);
        else {
          last = (last + (low === 13 ? -1 : 1)) >>> 0;
          c = last;
        }
        vertices[vertexCount++ & 15] = c;
      }
    }
    edge(c, b);
    edge(a, c);
    stream.write(a);
    stream.write(b);
    stream.write(c);
  }
}

/** Decode a glTF meshopt triangle list or general index sequence into little-endian indices. */
export function decodeIndices(
  target: Uint8Array,
  count: number,
  stride: number,
  source: Uint8Array,
  triangles: boolean,
): void {
  const header = triangles ? 0xe0 : 0xd0;
  const version = source[0] - header;
  const end = source.length - (triangles ? 16 : 4);
  const start = 1 + (triangles ? count / 3 : 0);
  if (
    (version !== 0 && version !== 1) ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    (stride !== 2 && stride !== 4) ||
    count * stride > target.length ||
    (triangles && count % 3 !== 0) ||
    end < start + (triangles ? 0 : count)
  )
    throw Error("Invalid meshopt index header or buffer size.");

  const stream = new IndexStream(target, stride, source, start, end);
  if (triangles) {
    triangleList(
      stream,
      source.subarray(1, start),
      source.subarray(end),
      version,
    );
  } else {
    const baseline = new Uint32Array(2);
    for (let i = 0; i < count; i++) {
      const encoded = stream.uint();
      const lane = encoded & 1;
      baseline[lane] += delta(encoded >>> 1);
      stream.write(baseline[lane]);
    }
  }
  stream.finish();
}
