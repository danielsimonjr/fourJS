import {
  children,
  integer,
  local,
  one,
  reject,
  type Element,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** Authored target path and sampler data in COLLADA component order (matrices are row-major). */
export interface ColladaAnimationTrack {
  target: string;
  times: Float64Array;
  values: Float32Array;
  width: number;
  interpolation: readonly ("LINEAR" | "STEP" | "BEZIER")[];
  /** Per-key, per-component (time, value) control points. */
  incoming?: Float64Array;
  outgoing?: Float64Array;
}
/** Channels belonging to a clip, with times expressed in document seconds. */
export interface ColladaAnimationClip {
  id: string;
  name: string;
  start: number;
  end: number;
  tracks: readonly ColladaAnimationTrack[];
}

function samples(el: Element, names: boolean, budget: ModelBudget) {
  const a = one(one(el, "technique_common"), "accessor"),
    id = local(a.attrs.source);
  const array = el.children.find(
    (c) =>
      c.attrs.id === id && c.name === (names ? "Name_array" : "float_array"),
  );
  if (!array) reject("Missing COLLADA animation array.");
  const count = integer(a.attrs.count),
    stride = integer(a.attrs.stride ?? "1"),
    offset = integer(a.attrs.offset ?? "0"),
    size = integer(array.attrs.count);
  const fields: number[] = [];
  let consumed = 0;
  for (const p of children(a, "param")) {
    const type = p.attrs.type?.toLowerCase() ?? "float";
    const shape = /^float([1-4])?(?:x([1-4]))?$/.exec(type);
    if (!shape && !(names && type === "name"))
      reject("Invalid COLLADA animation parameter.");
    const n = shape ? Number(shape[1] ?? 1) * Number(shape[2] ?? 1) : 1;
    if (p.attrs.name) for (let k = 0; k < n; k++) fields.push(consumed + k);
    consumed += n;
  }
  if (
    !count ||
    !fields.length ||
    consumed > stride ||
    offset + (count - 1) * stride + consumed > size
  )
    reject("Invalid COLLADA animation accessor.");
  const bytes = size * 8 + count * fields.length * 16;
  budget.take(bytes);
  const words = array.text.trim().split(/\s+/);
  if (words.length !== size) reject("Invalid COLLADA animation array count.");
  const data = Array.from(
    { length: count * fields.length },
    (_, i) =>
      words[
        offset +
          Math.floor(i / fields.length) * stride +
          fields[i % fields.length]
      ],
  );
  return { data, width: fields.length, count, bytes };
}

/** Resolve document animations and named clip membership. */
export function readColladaAnimations(
  root: Element,
  budget: ModelBudget,
): ColladaAnimationClip[] {
  const sources = new Map<string, Element>(),
    samplers = new Map<string, Element>(),
    animations = new Map<string, Element>();
  const roots = children(root, "library_animations").flatMap((e) =>
    children(e, "animation"),
  );
  function register(a: Element) {
    for (const e of [a, ...a.children]) {
      if (e !== a && e.name === "animation") {
        register(e);
        continue;
      }
      const map =
        e.name === "source"
          ? sources
          : e.name === "sampler"
            ? samplers
            : e === a
              ? animations
              : undefined;
      if (map && e.attrs.id) {
        if (map.has(e.attrs.id)) reject("Duplicate COLLADA animation ID.");
        map.set(e.attrs.id, e);
      }
    }
  }
  roots.forEach(register);
  const tracks = new Map<Element, ColladaAnimationTrack[]>();
  // Adjacent channels often share a sampler. Keep only its decoded fields,
  // charging each use as before and building separate arrays for each track.
  let previous: Element | undefined;
  const decoded = new Map<string, ReturnType<typeof samples>>();
  function collect(a: Element): ColladaAnimationTrack[] {
    const cached = tracks.get(a);
    if (cached) return cached;
    const result: ColladaAnimationTrack[] = [];
    for (const ch of a.children) {
      if (ch.name === "animation") {
        for (const t of collect(ch)) {
          budget.take(8);
          result.push(t);
        }
        continue;
      }
      if (ch.name !== "channel") continue;
      const sampler = samplers.get(local(ch.attrs.source));
      if (!sampler || !ch.attrs.target)
        reject("Missing COLLADA animation sampler or target.");
      if (sampler !== previous) {
        decoded.clear();
        previous = sampler;
      }
      const inputs = children(sampler, "input");
      function input(key: string) {
        const cached = decoded.get(key);
        if (cached) {
          budget.take(cached.bytes);
          return cached;
        }
        const ref = inputs.find((i) => i.attrs.semantic === key),
          src = sources.get(local(ref?.attrs.source));
        if (!src) reject("Missing COLLADA animation source.");
        const fields = samples(src, key === "INTERPOLATION", budget);
        decoded.set(key, fields);
        return fields;
      }
      const times = input("INPUT"),
        values = input("OUTPUT");
      if (times.width !== 1 || times.count !== values.count)
        reject("Incompatible COLLADA animation sampler.");
      const t = Float64Array.from(times.data, Number),
        v = Float32Array.from(values.data, Number);
      if (
        !t.every((n, i) => Number.isFinite(n) && (!i || n > t[i - 1])) ||
        !v.every(Number.isFinite)
      )
        reject("Invalid COLLADA animation key.");
      const modes: ("LINEAR" | "STEP" | "BEZIER")[] = [];
      if (inputs.some((i) => i.attrs.semantic === "INTERPOLATION")) {
        const m = input("INTERPOLATION");
        if (m.width !== 1 || m.count !== times.count)
          reject("Invalid COLLADA interpolation count.");
        for (const mode of m.data) {
          if (mode !== "LINEAR" && mode !== "STEP" && mode !== "BEZIER")
            reject("Unsupported COLLADA interpolation " + mode + ".");
          modes.push(mode);
        }
      }
      let incoming: Float64Array | undefined,
        outgoing: Float64Array | undefined;
      if (modes.slice(0, -1).includes("BEZIER")) {
        function controls(key: string) {
          const data = input(key),
            width = values.width;
          if (
            data.count !== t.length ||
            (data.width !== width * 2 && data.width !== width + 1)
          )
            reject("Incompatible COLLADA Bezier tangent dimensions.");
          budget.take(data.count * width * 16);
          const pairs = new Float64Array(data.count * width * 2);
          for (let i = 0; i < data.count; i++)
            for (let j = 0; j < width; j++) {
              const at = i * data.width,
                pair = (i * width + j) * 2;
              pairs[pair] = Number(
                data.data[at + (data.width === width * 2 ? 2 * j : 0)],
              );
              pairs[pair + 1] = Number(
                data.data[at + (data.width === width * 2 ? 2 * j + 1 : j + 1)],
              );
            }
          if (!pairs.every(Number.isFinite))
            reject("Invalid COLLADA Bezier control point.");
          return pairs;
        }
        incoming = controls("IN_TANGENT");
        outgoing = controls("OUT_TANGENT");
        for (let i = 0; i < t.length - 1; i++)
          if (modes[i] === "BEZIER") {
            for (let j = 0; j < values.width; j++) {
              const k = (i * values.width + j) * 2,
                a = outgoing[k],
                b = incoming[k + 2 * values.width];
              if (a < t[i] || a > t[i + 1] || b < t[i] || b > t[i + 1])
                reject("COLLADA Bezier tangent time outside key interval.");
            }
          }
      }
      result.push({
        target: ch.attrs.target,
        times: t,
        values: v,
        width: values.width,
        interpolation: modes,
        incoming,
        outgoing,
      });
    }
    tracks.set(a, result);
    return result;
  }
  const defs = children(root, "library_animation_clips").flatMap((e) =>
    children(e, "animation_clip"),
  );
  if (!roots.length && !defs.length) return [];
  function clip(
    id: string,
    name: string,
    tracks: ColladaAnimationTrack[],
    start?: string,
    end?: string,
  ): ColladaAnimationClip {
    if (!tracks.length) reject("Empty COLLADA animation clip.");
    const lo =
      start === undefined
        ? tracks.reduce((n, t) => Math.min(n, t.times[0]), Infinity)
        : Number(start);
    const hi =
      end === undefined
        ? tracks.reduce(
            (n, t) => Math.max(n, t.times[t.times.length - 1]),
            -Infinity,
          )
        : Number(end);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo)
      reject("Invalid COLLADA clip range.");
    return { id, name, start: lo, end: hi, tracks };
  }
  if (!defs.length) return [clip("default", "default", roots.flatMap(collect))];
  return defs.map((d) => {
    const channels = new Set<ColladaAnimationTrack>();
    for (const instance of children(d, "instance_animation")) {
      const a = animations.get(local(instance.attrs.url));
      if (!a) reject("Unknown COLLADA clip animation.");
      for (const t of collect(a)) {
        budget.take(8);
        channels.add(t);
      }
    }
    return clip(
      d.attrs.id,
      d.attrs.name ?? d.attrs.id,
      [...channels],
      d.attrs.start,
      d.attrs.end,
    );
  });
}

function cubic(a: number, b: number, c: number, d: number, u: number) {
  const t = 1 - u;
  return t * t * t * a + 3 * t * t * u * b + 3 * t * u * u * c + u * u * u * d;
}
/** Samples scalar, vector or matrix channels, clamping outside their authored keys. */
export function sampleColladaTrack(
  track: ColladaAnimationTrack,
  time: number,
): Float32Array {
  if (!Number.isFinite(time))
    throw new RangeError("Animation time must be finite.");
  const { times, values, width } = track;
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid] <= time) lo = mid + 1;
    else hi = mid;
  }
  const key = Math.max(0, lo - 1),
    out = values.slice(key * width, (key + 1) * width);
  if (lo === 0 || lo === times.length || time === times[key]) return out;
  if (track.interpolation[key] === "BEZIER") {
    if (!track.incoming || !track.outgoing)
      reject("Missing COLLADA Bezier controls.");
    for (let j = 0; j < width; j++) {
      const a = 2 * (key * width + j),
        b = a + 2 * width;
      let lower = 0,
        upper = 1;
      // Control times need not be uniformly spaced, so invert the time curve first.
      for (let step = 0; step < 52; step++) {
        const u = (lower + upper) / 2;
        if (
          cubic(
            times[key],
            track.outgoing[a],
            track.incoming[b],
            times[lo],
            u,
          ) < time
        )
          lower = u;
        else upper = u;
      }
      out[j] = cubic(
        out[j],
        track.outgoing[a + 1],
        track.incoming[b + 1],
        values[lo * width + j],
        (lower + upper) / 2,
      );
    }
  } else if (track.interpolation[key] !== "STEP") {
    const weight = (time - times[key]) / (times[lo] - times[key]);
    for (let j = 0; j < width; j++)
      out[j] += weight * (values[lo * width + j] - out[j]);
  }
  return out;
}
