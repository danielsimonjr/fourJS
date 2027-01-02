import {
  DEFAULT_MAXIMUM_DECODED_BYTES,
  ModelBudget,
  readMaterialXArchive,
} from "@fourjs/assets";

/** Lazy resource handle returned by a MaterialX archive resolver. */
export interface MaterialXArchiveResource {
  readonly url: string;
  readonly readBytes: () => Promise<Uint8Array>;
}

/** Extracted MaterialX archive document text and resource resolver. */
export interface MaterialXArchiveData {
  readonly documentPath: string;
  readonly text: string;
  readonly image: (uri: string) => MaterialXArchiveResource | undefined;
}

/** Options controlling bounded decoding of a `.mtlx.zip` archive. */
export interface ReadMtlxArchiveOptions {
  readonly maximumDecodedBytes?: number;
  readonly decode?: (data: ArrayBuffer) => string;
}

function toBytes(data: ArrayBuffer | ArrayBufferView): Uint8Array<ArrayBuffer> {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  const slice = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  );
  return new Uint8Array(slice as ArrayBuffer);
}

/** Returns true when the leading bytes match a PKZIP local-header or archive signature. */
export function isZipBuffer(data: ArrayBuffer | ArrayBufferView): boolean {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.byteLength < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x07 && bytes[3] === 0x08))
  );
}

/** Reads a `.mtlx.zip` archive using native `@fourjs/assets` bounded ZIP extraction. */
export async function readMtlxArchive(
  data: ArrayBuffer | ArrayBufferView,
  options: ReadMtlxArchiveOptions = {},
): Promise<MaterialXArchiveData> {
  let decode = options.decode;
  if (!decode) {
    const decoder = new TextDecoder();
    decode = (bytes) => decoder.decode(bytes);
  }
  const budget = new ModelBudget(
    options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_DECODED_BYTES,
    "MaterialX",
  );
  return readMaterialXArchive(toBytes(data), decode, budget);
}

/** Returns a resource resolver function backed by an extracted MaterialX archive. */
export function createArchiveResolver(
  archive: Pick<MaterialXArchiveData, "image">,
): (uri: string) => MaterialXArchiveResource | undefined {
  return (uri: string) => archive.image(uri);
}
