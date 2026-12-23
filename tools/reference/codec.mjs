// JSON encoding shared by recorded tests and recorded browser pages. Keep it
// free of Node APIs, because page bundles include it.
import { inflate } from "./inflate.mjs";

const TYPED_ARRAYS = new Map(
  [
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
  ].map((Type) => [Type.name, Type]),
);

/** Convert a plain value to JSON data without losing typed arrays or special numbers. */
export function encode(value, path = "value") {
  if (value === undefined) return { $undefined: true };
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number")
    return Number.isFinite(value) && !Object.is(value, -0)
      ? value
      : { $number: Object.is(value, -0) ? "-0" : String(value) };
  if (Array.isArray(value))
    return Array.from(value, (item, i) => encode(item, `${path}[${i}]`));
  if (value instanceof ArrayBuffer)
    return { $array: "ArrayBuffer", base64: toBase64(new Uint8Array(value)) };
  if (ArrayBuffer.isView(value) && TYPED_ARRAYS.has(value.constructor.name)) {
    const { buffer, byteOffset, byteLength } = value;
    return {
      $array: value.constructor.name,
      base64: toBase64(new Uint8Array(buffer, byteOffset, byteLength)),
    };
  }
  const prototype =
    typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError(
      `Cannot record ${path}: reduce the reference object to plain data.`,
    );
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (key.startsWith("$"))
        throw new TypeError(`Cannot record ${path}: reserved key ${key}.`);
      return [key, encode(item, `${path}.${key}`)];
    }),
  );
}

/**
 * Restore data written by encode, or shrunk afterwards by record-pages.mjs.
 * Each call returns independent storage.
 */
export function decode(data) {
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map(decode);
  if ("$undefined" in data) return undefined;
  if ("$number" in data) return Number(data.$number);
  if ("$array" in data) {
    const bytes = data.zlib
      ? inflate(fromBase64(data.zlib))
      : fromBase64(data.base64);
    if (data.$array === "ArrayBuffer") return bytes.buffer;
    return new (TYPED_ARRAYS.get(data.$array))(bytes.buffer);
  }
  if ("$list" in data) return Array.from(decode(data.$list));
  if ("$json" in data) {
    const bytes = inflate(fromBase64(data.$json));
    return decode(JSON.parse(new TextDecoder().decode(bytes)));
  }
  return Object.fromEntries(
    Object.entries(data).map(([key, item]) => [key, decode(item)]),
  );
}

/** Store a long run of numbers as one typed array. */
export function pack(sequence) {
  const numeric = sequence.every(
    (item) => typeof item === "number" || item?.$number,
  );
  return numeric && sequence.length > 24
    ? encode(Float64Array.from(sequence, decode))
    : sequence;
}

/** Bytes to base64. A single btoa call would overflow the argument list. */
export function toBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Decode base64 text to bytes. */
export function fromBase64(text) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}
