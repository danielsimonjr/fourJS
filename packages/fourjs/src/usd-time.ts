import type { UsdPrim, UsdValue } from "@fourjs/assets";
import { Matrix4, Quaternion } from "@fourjs/math";
import { usdNumbers } from "./usd-geometry.js";
/** Authored USD time range and a seconds-based native stage playback handle. */
export interface UsdTimeline {
  readonly startTime: number;
  readonly endTime: number;
  readonly timeCodesPerSecond: number;
  /** Applies sampled stage time in seconds; samples clamp outside their authored range. */
  setTime(seconds: number): void;
}
/** Evaluates an ordered USD transform at its authored or sampled values. */
export function usdTransform(
  prim: UsdPrim,
  sampled?: ReadonlyMap<string, UsdValue>,
) {
  const order = prim.properties.get("xformOpOrder")?.value ?? [];
  if (!Array.isArray(order)) throw new Error("Invalid USD xformOpOrder.");
  const local = new Matrix4();
  const reset = order.lastIndexOf("!resetXformStack!");
  for (let i = reset + 1; i < order.length; i++) {
    const raw = order[i];
    if (typeof raw !== "string") throw new Error("Invalid USD transform name.");
    const name = raw.replace(/^!invert!/, ""),
      op = name.split(":")[1],
      value = sampled?.get(name) ?? prim.properties.get(name)?.value;
    if (value === undefined && prim.properties.has(name + ".timeSamples"))
      continue;
    const m = new Matrix4();
    if (op === "translate" || op === "scale") {
      const [x, y, z] = usdNumbers(value, 3);
      if (op === "translate") m.makeTranslation(x, y, z);
      else m.makeScale(x, y, z);
    } else if (op === "transform" && Array.isArray(value))
      m.fromArray(
        usdNumbers(
          value.flatMap((row) => usdNumbers(row, 4)),
          16,
        ),
      );
    else if (op === "orient") {
      const [w, x, y, z] = usdNumbers(value, 4);
      m.makeRotationFromQuaternion(new Quaternion(x, y, z, w).normalize());
    } else if (/^rotate(?:[XYZ]|XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(op)) {
      const axes = op.slice(6),
        angles =
          axes.length === 1
            ? [usdNumbers([value ?? 0], 1)[0]]
            : usdNumbers(value, 3);
      for (const axis of axes) {
        const angle =
            (angles[axes.length === 1 ? 0 : "XYZ".indexOf(axis)] * Math.PI) /
            180,
          rot = new Matrix4();
        if (axis === "X") rot.makeRotationX(angle);
        else if (axis === "Y") rot.makeRotationY(angle);
        else rot.makeRotationZ(angle);
        m.premultiply(rot);
      }
    } else throw new Error("Unsupported USD transform " + name);
    local.multiply(raw !== name ? m.invert() : m);
  }
  return { local, reset: reset !== -1 };
}

/** Compiles ordered attribute time samples once for repeated scene playback. */
export function usdSamples(prim: UsdPrim) {
  const tracks = new Map<
    string,
    { times: number[]; values: UsdValue[]; type: string }
  >();
  for (const [name, prop] of prim.properties) {
    if (!name.endsWith(".timeSamples")) continue;
    if (!(prop.value instanceof Map))
      throw new Error("Invalid USD time samples.");
    const entries = Array.from(
      prop.value as ReadonlyMap<string, UsdValue>,
      ([key, value]) => ({ time: Number(key), value }),
    ).sort((a, b) => a.time - b.time);
    if (
      !entries.length ||
      entries.some(
        (e, i) =>
          !Number.isFinite(e.time) || (i > 0 && e.time === entries[i - 1].time),
      )
    )
      throw new Error("Invalid USD sample time.");
    tracks.set(name.slice(0, -12), {
      times: entries.map((e) => e.time),
      values: entries.map((e) => e.value),
      type: prop.typeName,
    });
  }
  function mix(a: UsdValue, b: UsdValue, t: number, type: string): UsdValue {
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      if (/^quat[fdh]$/.test(type)) {
        const [aw, ax, ay, az] = usdNumbers(a, 4),
          [bw, bx, by, bz] = usdNumbers(b, 4);
        const q = new Quaternion(ax, ay, az, aw).slerp(
          new Quaternion(bx, by, bz, bw),
          t,
        );
        return [q.w, q.x, q.y, q.z];
      }
      return a.map((v, i) => mix(v, b[i], t, type.replace(/\[\]$/, "")));
    }
    return typeof a === "number" &&
      typeof b === "number" &&
      !/^(u?int|uchar|bool)/.test(type)
      ? a + (b - a) * t
      : a;
  }
  const result = new Map<string, UsdValue>();
  return {
    tracks,
    at(time: number) {
      for (const [key, { times, values, type }] of tracks) {
        let low = 0,
          high = times.length;
        while (low < high) {
          const middle = Math.floor((low + high) / 2);
          if (times[middle] <= time) low = middle + 1;
          else high = middle;
        }
        const before = Math.max(0, low - 1);
        result.set(
          key,
          low === 0 || low === times.length || times[before] === time
            ? values[before]
            : mix(
                values[before],
                values[low],
                (time - times[before]) / (times[low] - times[before]),
                type,
              ),
        );
      }
      return result;
    },
  };
}
