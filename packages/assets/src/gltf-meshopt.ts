import { FourError } from "@fourjs/core";

/** Structural upstream meshoptimizer decoder. Supply MeshoptDecoder from meshoptimizer/decoder. */
export interface GltfMeshoptDecoder {
  readonly supported: boolean;
  readonly ready: PromiseLike<unknown>;
  decodeGltfBuffer(
    target: Uint8Array,
    count: number,
    stride: number,
    source: Uint8Array,
    mode: string,
    filter?: string,
  ): void;
}
const KHR = "KHR_meshopt_compression",
  EXT = "EXT_meshopt_compression";
/** Recognizes either standardized meshopt buffer-view extension name. */
export function isMeshoptExtension(value: unknown): boolean {
  return value === KHR || value === EXT;
}

/** Validates and decodes compressed views into independent bytes shared by all downstream accessor consumers. */
export async function meshoptViews(
  url: string,
  views: readonly unknown[],
  buffers: readonly Record<string, unknown>[],
  load: (index: number) => Promise<Uint8Array>,
  decoder: GltfMeshoptDecoder,
  limit: number,
  required: unknown,
  hasBin: boolean,
) {
  const decoded = new Map<number, Uint8Array>();
  let remaining = limit;
  function invalid(path: string, reason: string): never {
    throw new FourError(
      "ASSET_LOAD_FAILED",
      `Cannot load glTF "${url}": ${path}: ${reason}`,
      { context: { url, where: path } },
    );
  }
  function object(value: unknown, path: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return invalid(path, "expected an object.");
    return value as Record<string, unknown>;
  }
  function extension(record: Record<string, unknown>, path: string) {
    if (record.extensions === undefined) return;
    const exts = object(record.extensions, path + ".extensions");
    const name =
      exts[KHR] !== undefined ? KHR : exts[EXT] !== undefined ? EXT : undefined;
    if (name)
      return { name, fields: object(exts[name], path + ".extensions." + name) };
  }
  function integer(value: unknown, min: number, path: string) {
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < min
    )
      return invalid(path, "invalid integer.");
    return value;
  }
  if (!(limit === Infinity || (Number.isSafeInteger(limit) && limit > 0)))
    invalid("maximumDecodedBytes", "expected a positive decoded byte limit.");
  const fallback = buffers.map(
    (buff, i) => extension(buff, `buffers[${i}]`)?.fields.fallback === true,
  );
  for (const [i, item] of views.entries()) {
    const path = `bufferViews[${i}]`,
      view = object(item, path);
    const ext = extension(view, path);
    if (!ext) {
      if (fallback[Number(view.buffer)])
        invalid(path, "a fallback buffer must only serve compressed views.");
      continue;
    }
    const { name, fields } = ext;
    const parent = integer(view.buffer, 0, path + ".buffer"),
      src = integer(fields.buffer, 0, path + ".extensions." + name + ".buffer");
    if (!buffers[parent] || !buffers[src] || fallback[src])
      invalid(path, "invalid source or fallback buffer reference.");
    if (
      buffers[parent].uri === undefined &&
      !(hasBin && parent === 0) &&
      !(Array.isArray(required) && required.includes(name))
    )
      invalid(path, "a missing fallback requires the meshopt extension.");
    const count = integer(fields.count, 1, path + ".count"),
      stride = integer(fields.byteStride, 1, path + ".byteStride"),
      length = count * stride;
    const mode = fields.mode,
      filter = fields.filter === undefined ? "NONE" : fields.filter;
    if (
      length !== view.byteLength ||
      !Number.isSafeInteger(length) ||
      length > remaining ||
      (view.byteStride !== undefined && stride !== view.byteStride)
    )
      invalid(
        path,
        "inconsistent decoded size, parent stride or cumulative decoded byte limit.",
      );
    if (mode === "ATTRIBUTES") {
      if (stride > 256 || stride % 4 !== 0)
        invalid(path, "invalid attribute stride.");
    } else if (mode === "TRIANGLES" || mode === "INDICES") {
      if (
        (stride !== 2 && stride !== 4) ||
        (mode === "TRIANGLES" && count % 3 !== 0) ||
        filter !== "NONE"
      )
        invalid(path, "invalid index stride, count or filter.");
    } else invalid(path, "invalid meshopt compression mode.");
    if (filter === "OCTAHEDRAL" || (filter === "COLOR" && name === KHR)) {
      if (stride !== 4 && stride !== 8)
        invalid(path, "invalid filtered stride.");
    } else if (filter === "QUATERNION") {
      if (stride !== 8) invalid(path, "invalid quaternion stride.");
    } else if (filter !== "NONE" && filter !== "EXPONENTIAL")
      invalid(path, "invalid meshopt filter.");
    const start = integer(
        fields.byteOffset === undefined ? 0 : fields.byteOffset,
        0,
        path + ".byteOffset",
      ),
      size = integer(fields.byteLength, 1, path + ".byteLength");
    if (start + size > Number(buffers[src].byteLength))
      invalid(path, "compressed byte range exceeds its buffer.");
    const parentOffset = integer(
      view.byteOffset === undefined ? 0 : view.byteOffset,
      0,
      path + ".byteOffset",
    );
    if (parentOffset + length > Number(buffers[parent].byteLength))
      invalid(path, "decoded byte range exceeds its fallback buffer.");
    const source = (await load(src)).subarray(start, start + size);
    remaining -= length;
    const target = new Uint8Array(length);
    try {
      await decoder.ready;
      decoder.decodeGltfBuffer(target, count, stride, source, mode, filter);
    } catch (error) {
      throw new FourError(
        "ASSET_LOAD_FAILED",
        `Cannot load glTF "${url}": ${path}: meshopt decoder failed.`,
        { context: { url, where: path }, cause: error },
      );
    }
    decoded.set(i, target);
  }
  return decoded;
}
