import { readByThree } from "./three-export.mjs";

const COMPONENTS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Split a GLB, or a glTF whose buffer is a data URI, into its JSON and bytes. */
function split(written) {
  if (typeof written === "string") {
    const json = JSON.parse(written);
    const uri = json.buffers?.[0].uri ?? "";
    delete json.buffers?.[0].uri;
    const bytes = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
    return { json, bytes: Uint8Array.from(bytes) };
  }
  const length = new DataView(written).getUint32(12, true);
  const text = new TextDecoder().decode(new Uint8Array(written, 20, length));
  return {
    json: JSON.parse(text),
    bytes: new Uint8Array(written).slice(28 + length),
  };
}

/** The JSON of an exported glTF or GLB, with the numbers its accessors hold. */
export function gltfDocument(written) {
  const { json, bytes } = split(written);
  const accessors = (json.accessors ?? []).map((accessor) => {
    const view = json.bufferViews[accessor.bufferView];
    const Type = COMPONENTS[accessor.componentType];
    const width = WIDTHS[accessor.type];
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? width * Type.BYTES_PER_ELEMENT;
    return Array.from({ length: accessor.count }, (_, i) =>
      Array.from(new Type(bytes.buffer, start + i * stride, width)),
    ).flat();
  });
  return { json, accessors };
}

/** Check an exported glTF like readByThree, then return what GLTFLoader read from it. */
export function readGltfByThree(reference, name, written) {
  return readByThree(reference, name, gltfDocument(written));
}
