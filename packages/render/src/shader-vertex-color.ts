import { BufferAttribute, type BufferGeometry } from "@fourjs/geometry";

let primary: WeakMap<BufferGeometry, BufferAttribute> | undefined;
let white: WeakMap<BufferGeometry, BufferAttribute> | undefined;
let expanded:
  | WeakMap<BufferAttribute, { version: number; value: BufferAttribute }>
  | undefined;

/** Resolve an indexed vertex color set into RGBA for both shader backends. @internal */
export function resolveShaderVertexColor(
  geometry: BufferGeometry,
  name: string,
): BufferAttribute | undefined {
  if (name === "color0" && geometry.colors) {
    let value = primary?.get(geometry);
    if (value?.array !== geometry.colors) {
      value = new BufferAttribute(geometry.colors, 4);
      (primary ??= new WeakMap()).set(geometry, value);
    }
    value.version = geometry.version;
    return value;
  }
  const source = name === "color0" ? undefined : geometry.getAttribute(name);
  if (!source) {
    let value = white?.get(geometry);
    if (!value || value.count !== geometry.vertexCount) {
      value = new BufferAttribute(
        new Float32Array(geometry.vertexCount * 4).fill(1),
        4,
      );
      (white ??= new WeakMap()).set(geometry, value);
    }
    return value;
  }
  if (source.rate !== "vertex" || source.itemSize === 4) return source;
  let entry = expanded?.get(source);
  if (!entry) {
    entry = {
      version: -1,
      value: new BufferAttribute(new Float32Array(source.count * 4), 4),
    };
    (expanded ??= new WeakMap()).set(source, entry);
  }
  if (entry.version !== source.version) {
    const data = source.toFloat32(),
      out = entry.value.array;
    for (let i = 0; i < source.count; i++) {
      const start = i * source.itemSize;
      out[i * 4] = data[start];
      out[i * 4 + 1] = source.itemSize === 1 ? data[start] : data[start + 1];
      out[i * 4 + 2] =
        source.itemSize === 1
          ? data[start]
          : source.itemSize === 2
            ? 0
            : data[start + 2];
      out[i * 4 + 3] = source.itemSize === 1 ? data[start] : 1;
    }
    entry.version = source.version;
    entry.value.markDirty();
  }
  return entry.value;
}
