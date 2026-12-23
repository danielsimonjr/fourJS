// Reference values recorded from another engine, so comparisons run without it.
// See tools/reference/README.md for the recording steps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
  if (ArrayBuffer.isView(value) && TYPED_ARRAYS.has(value.constructor.name)) {
    const { buffer, byteOffset, byteLength } = value;
    return {
      $array: value.constructor.name,
      base64: Buffer.from(buffer, byteOffset, byteLength).toString("base64"),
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

/** Restore data written by encode. Each call returns independent storage. */
export function decode(data) {
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map(decode);
  if ("$undefined" in data) return undefined;
  if ("$number" in data) return Number(data.$number);
  if ("$array" in data) {
    const Type = TYPED_ARRAYS.get(data.$array);
    // Copy out of the shared Buffer pool to get an aligned, unshared buffer.
    const bytes = Uint8Array.from(Buffer.from(data.base64, "base64"));
    return new Type(bytes.buffer);
  }
  return Object.fromEntries(
    Object.entries(data).map(([key, item]) => [key, decode(item)]),
  );
}

/** Open the recording beside a test file: tests/a.test.ts uses tests/recorded/a.test.json. */
export function recorded(testUrl) {
  const test = fileURLToPath(testUrl);
  const file = join(
    dirname(test),
    "recorded",
    basename(test).replace(/\.[^.]+$/, ".json"),
  );
  const { source, values } = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { source: undefined, values: {} };
  const recording = process.env.FOURJS_RECORD_REFERENCE;
  const written = new Map();
  return function reference(name, live) {
    if (recording && live) {
      const data = encode(live(), name);
      const text = JSON.stringify(data);
      if (written.has(name) && written.get(name) !== text)
        throw new Error(`Reference "${name}" was recorded with two values.`);
      written.set(name, text);
      values[name] = data;
      const rows = Object.keys(values)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${JSON.stringify(values[key])}`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        `{"source":${JSON.stringify(recording)},"values":{\n${rows.join(",\n")}\n}}\n`,
      );
      return decode(data);
    }
    if (!Object.hasOwn(values, name))
      throw new Error(
        `No recorded reference "${name}" in ${file} (${source ?? "missing file"}).`,
      );
    return decode(values[name]);
  };
}
