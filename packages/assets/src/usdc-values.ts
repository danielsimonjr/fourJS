import { decodeFloat16 } from "@fourjs/core";
import { CrateReader, crateError } from "./usdc-reader.js";
import { applyUsdListEdit, type UsdListEdit } from "./usd-list.js";
import type { UsdValue } from "./usda.js";

/** Resolves a crate table index and rejects absent entries. */
export function tableItem<T>(table: ArrayLike<T>, i: number): T {
  return table[i] ?? crateError("table index");
}

/** Decode a field's typed ValueRep using its 48-bit payload and independent source cursor. */
export function crateValues(
  source: CrateReader,
  minor: number,
  tokens: string[],
  strings: number[],
  paths: string[],
  lists = new WeakMap<UsdValue[], UsdListEdit>(),
) {
  const scratch = new DataView(new ArrayBuffer(4));
  const token = (i: number) => tableItem(tokens, i),
    string = (i: number) => token(tableItem(strings, i));
  function decode(lo: number, hi: number, depth = 0): UsdValue {
    if (depth > 64) crateError("value nesting");
    if (hi & 0x10000000) crateError("unsupported array edit");
    const type = (hi >>> 16) & 255,
      inline = !!(hi & 0x40000000),
      array = !!(hi & 0x80000000),
      compressed = !!(hi & 0x20000000);
    const offset = lo + (hi & 65535) * 2 ** 32;
    const r = new CrateReader(source.bytes, source.budget, source.view);
    const vec = type >= 19 && type <= 30,
      quat = type >= 16 && type <= 18,
      matrix = type >= 13 && type <= 15;
    const width = vec
      ? 2 + Math.floor((type - 19) / 4)
      : quat
        ? 4
        : matrix
          ? type - 11
          : 1;
    function readNumber(t: number): number {
      switch (t) {
        case 2:
          return r.u8();
        case 3:
          return r.i32();
        case 4:
          return r.u32();
        case 7:
          return decodeFloat16(r.u16());
        case 8:
          return r.float();
        case 9:
        case 56:
          return r.double();
        default:
          return crateError("numeric type " + t);
      }
    }
    function scalar(): UsdValue {
      if (vec || quat || matrix) {
        const base = vec ? [9, 8, 7, 3][(type - 19) % 4] : quat ? 25 - type : 9;
        const component = (i: number) =>
          inline ? scratch.getInt8(i) : readNumber(base);
        if (matrix)
          return Array.from({ length: width }, (_, i) =>
            Array.from({ length: width }, (_, j) =>
              inline ? (i === j ? component(i) : 0) : component(j),
            ),
          );
        if (inline && type === 21)
          return [decodeFloat16(lo & 65535), decodeFloat16(lo >>> 16)];
        const tuple = Array.from({ length: width }, (_, i) => component(i));
        // GfQuat stores imaginary x,y,z before its real scalar.
        return quat ? [tuple[3], tuple[0], tuple[1], tuple[2]] : tuple;
      }
      if (type === 1) return !!(inline ? lo : r.u8());
      if ((type === 5 || type === 6) && !inline)
        return r.attribute64(type === 5);
      if ((type >= 2 && type <= 9) || type === 56) {
        if (!inline) return readNumber(type);
        if (type === 7) return decodeFloat16(lo & 65535);
        if (type === 8 || type === 9 || type === 56)
          return scratch.getFloat32(0, true);
        return type === 3 || type === 5 ? lo | 0 : lo;
      }
      const index = () => (inline ? lo : r.u32());
      if (type === 10) return string(index());
      if (type === 11) return token(index());
      if (type === 12) return inline ? token(lo) : string(r.u32());
      if (type >= 42 && type <= 44) return index();
      if (type === 51) return null;
      if (type === 31 || type === 45) {
        const map = new Map<string, UsdValue>();
        for (let i = 0, n = inline ? 0 : r.count(64); i < n; i++) {
          const key = string(r.u32());
          map.set(key, type === 45 ? string(r.u32()) : nested());
        }
        return map;
      }
      if (type === 46) {
        const times = nested();
        relative();
        const count = r.count(48);
        if (!Array.isArray(times) || times.length !== count)
          crateError("time samples");
        const map = new Map<string, UsdValue>();
        for (const t of times) {
          if (typeof t !== "number") crateError("sample time");
          map.set(String(t), decode(r.u32(), r.u32(), depth + 1));
        }
        return map;
      }
      function vector(kind: number): UsdValue[] {
        return Array.from({ length: r.count(16) }, () => {
          if (kind === 40) return tableItem(paths, r.u32());
          if (kind === 41) return token(r.u32());
          if (kind === 50) return string(r.u32());
          if (kind === 5 || kind === 6) return r.attribute64(kind === 5);
          return readNumber(kind);
        });
      }
      if (type === 40 || type === 41 || type === 50 || type === 48)
        return vector(type === 48 ? 9 : type);
      function arc(reference: boolean): UsdValue {
        const asset = string(r.u32()),
          pathIndex = r.u32();
        if (pathIndex >= paths.length) crateError("arc path");
        // The path table reserves a slot for the empty SdfPath used by defaultPrim.
        const prim = paths[pathIndex] ?? "";
        const shift =
          reference || minor >= 8 ? [r.double(), r.double()] : [0, 1];
        let custom: Map<string, UsdValue> | undefined;
        if (reference) {
          const n = r.count(64);
          if (n) {
            custom = new Map();
            for (let i = 0; i < n; i++) {
              const key = string(r.u32());
              custom.set(key, nested());
            }
          }
        }
        if (!custom && shift[0] === 0 && shift[1] === 1 && (!asset || !prim))
          return asset || prim;
        const result = new Map<string, UsdValue>([
          ["assetPath", asset],
          ["primPath", prim],
        ]);
        if (shift[0] !== 0 || shift[1] !== 1) result.set("layerOffset", shift);
        if (custom) result.set("customData", custom);
        return result;
      }
      if (type === 49)
        return Array.from({ length: r.count(32) }, () => [
          r.double(),
          r.double(),
        ]);
      if (type === 47) return arc(false);
      if ((type >= 32 && type <= 39) || type === 55) {
        const flags = r.u8(),
          op: Partial<Record<keyof UsdListEdit, UsdValue[]>> = {};
        if (flags & 128 || (flags & 1 && flags & ~3))
          crateError("list edit flags");
        if (flags & 1) op.explicit = [];
        const base = [41, 50, 40, 0, 3, 5, 4, 6][type - 32];
        // The on-disk order differs from the order used for applying edits.
        const buckets = [
          [2, "explicit"],
          [4, "added"],
          [32, "prepended"],
          [64, "appended"],
          [8, "deleted"],
          [16, "ordered"],
        ] as const;
        for (const [mask, key] of buckets)
          if (flags & mask) {
            op[key] =
              type === 35 || type === 55
                ? Array.from({ length: r.count(64) }, () => arc(type === 35))
                : vector(base);
          }
        const values = applyUsdListEdit([], op);
        lists.set(values, op);
        return values;
      }
      return crateError("unsupported value type " + type);
    }
    function relative() {
      const start = r.at,
        delta = r.wide(true),
        at = start + delta;
      if (at < 0 || at > source.bytes.length - 8)
        crateError("relative value offset");
      r.at = at;
    }
    function nested() {
      relative();
      return decode(r.u32(), r.u32(), depth + 1);
    }
    if (inline) {
      scratch.setUint32(0, lo, true);
      return scalar();
    }
    if (array && offset === 0) return [];
    if (offset >= source.bytes.length) crateError("value offset");
    r.at = offset;
    if (!array) return scalar();
    const n = minor < 7 ? r.u32() : r.wide();
    source.budget.take(n * (16 + width * (matrix ? width : 1) * 8));
    if (compressed && n >= 16) {
      if (type === 5 || type === 6) return r.ints64(n, type === 5);
      let lut: number[] | undefined;
      if (type >= 7 && type <= 9) {
        const mode = r.u8();
        if (mode === 116) {
          const size = r.u32();
          source.budget.take(size * 8);
          lut = Array.from({ length: size }, () => readNumber(type));
        } else if (mode !== 105) crateError("array codec");
      } else if (type !== 3 && type !== 4)
        crateError("unsupported compressed array");
      return Array.from(r.ints(n), (v) =>
        lut ? tableItem(lut, v) : type === 4 ? v >>> 0 : v,
      );
    }
    return Array.from({ length: n }, scalar);
  }
  return decode;
}
