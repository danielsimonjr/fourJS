import { parseThreeTrackPath } from "./three-track-path.js";
import { sampleUuid } from "@fourjs/math";
import { BezierKeyframeTrack } from "./bezier-track.js";
import type { AnimationClip } from "./clip.js";
import {
  layoutFor,
  quaternionHermiteLayout,
  type AnimationTrackLike,
} from "./track.js";
import type { ThreeAnimationClip } from "./three-clip.js";

/** Selects property names and identity for r187 animation interchange. */
export interface ThreeClipWriteOptions {
  mapPath?: (nativePath: string) => string;
  uuid?: string;
}
/** One track in the wire format accepted by Three.js AnimationClip.parse. */
export interface ThreeTrackRecord {
  name: string;
  times: number[];
  values: (number | boolean | string)[];
  type: string;
  interpolation?: number;
  settings?: { inTangents: number[]; outTangents: number[] };
}
const generatedIds = new WeakMap<AnimationClip, string>();
function clipUuid(clip: AnimationClip): string {
  let id = generatedIds.get(clip);
  if (!id) {
    const words = globalThis.crypto.getRandomValues(new Uint32Array(4));
    let cursor = 0;
    id = sampleUuid({ nextFloat01: () => words[cursor++] / 4294967296 });
    generatedIds.set(clip, id);
  }
  return id;
}
function targetName(path: string): string {
  // Imported dotted node names are single quoted keys in native binding paths.
  // Translate the property suffix by itself so transform aliases cannot rewrite the node name.
  const quotedNode = /^\[("(?:[^"\\]|\\.)*")\](?=\.)/.exec(path);
  const suffix = quotedNode ? path.slice(quotedNode[0].length) : path;
  const name = suffix
    .replace(
      /(^|\.)transform\.(position|rotation|scale)(?=\.|\[|$)/g,
      (_, p: string, k: string) => p + (k === "rotation" ? "quaternion" : k),
    )
    .replace(/(^|\.)eulerRotation(?=\.|\[|$)/g, "$1rotation")
    .replace(/\.(position|quaternion|scale|rotation)\.([xyzw])$/, ".$1[$2]")
    .replace(/^(position|quaternion|scale|rotation)\.([xyzw])$/, "$1[$2]");
  if (quotedNode) {
    const nodeName = JSON.parse(quotedNode[1]) as string;
    const target = nodeName + name;
    if (parseThreeTrackPath(target).nodeName !== nodeName)
      throw new RangeError(
        "Use mapPath to export this animation node selector: " + nodeName,
      );
    return target;
  }
  return name.includes(".") ? name : "." + name;
}
/** Writes a property track in Three.js keyframe JSON, preserving segment shapes and independent Bézier handles. */
export function writeThreeAnimationTrack(
  track: AnimationTrackLike,
  options: ThreeClipWriteOptions = {},
  blendMode: AnimationClip["blendMode"] = "normal",
): ThreeTrackRecord {
  const kind = track.adapter.kind,
    mode = track.interpolation,
    name = options.mapPath?.(track.path) ?? targetName(track.path);
  const discrete = kind === "boolean" || kind === "discrete";
  const type =
    kind === "boolean"
      ? "bool"
      : kind === "discrete"
        ? "string"
        : kind.startsWith("vector")
          ? "vector"
          : kind;
  const record: ThreeTrackRecord = {
    name,
    type,
    times: [...track.times],
    values: [],
  };
  if (discrete) {
    if (
      mode !== "step" ||
      !track.values.every(
        (v) => typeof v === (kind === "boolean" ? "boolean" : "string"),
      )
    )
      throw new TypeError(
        "Three discrete tracks require stepped Boolean or string values.",
      );
    record.values = Array.from(track.values as (string | boolean)[]);
    return record;
  }
  const layout =
    kind === "quaternion" ? quaternionHermiteLayout : layoutFor(kind)!;
  const alpha = blendMode === "additive" ? 0 : 1;
  const width = kind === "color" ? 3 : layout.size;
  const scratch = new Float64Array(layout.size);
  function components(value: unknown): number[] {
    layout.read(value, scratch, 0);
    if (kind === "color" && Math.abs(scratch[3] - alpha) > 1e-9)
      throw new RangeError(
        "Three RGB tracks cannot encode alpha. Export opacity separately.",
      );
    return Array.from(scratch.subarray(0, width));
  }
  for (const value of track.values) record.values.push(...components(value));
  if (mode === "step") record.interpolation = 2300;
  if (mode === "step" || mode === "linear") return record;
  if (kind === "quaternion")
    throw new RangeError(
      "Normalized quaternion splines cannot be represented by a componentwise Three Bézier track.",
    );
  record.interpolation = 2303;
  if (track instanceof BezierKeyframeTrack) {
    if (!track.inHandles.length) return record;
    const filter = (handles: Float64Array) =>
      Array.from(handles).filter((value, i) => {
        if (Math.floor(i / 2) % layout.size < width) return true;
        if (i % 2 && Math.abs(value - alpha) > 1e-9)
          throw new RangeError("Three RGB tracks cannot encode alpha handles.");
        return false;
      });
    record.settings = {
      inTangents: filter(track.inHandles),
      outTangents: filter(track.outHandles),
    };
    return record;
  }
  const ins: number[] = [],
    outs: number[] = [];
  for (const [key, time] of track.times.entries()) {
    for (let c = 0; c < width; c++) {
      const value = record.values[key * width + c] as number;
      ins.push(time, value);
      outs.push(time, value);
    }
  }
  // Two interior samples uniquely recover both controls of a cubic polynomial.
  const sample = track.adapter.clone(track.values[0]);
  for (let key = 0; key < track.times.length - 1; key++) {
    const start = track.times[key],
      end = track.times[key + 1],
      third = (end - start) / 3;
    const near = components(track.sample(start + third, sample)),
      far = components(track.sample(end - third, sample));
    for (let c = 0; c < width; c++) {
      const left = key * width + c,
        right = left + width;
      const a = record.values[left] as number,
        b = record.values[right] as number;
      const x = 27 * near[c] - 8 * a - b,
        y = 27 * far[c] - a - 8 * b;
      outs[2 * left] = start + third;
      outs[2 * left + 1] = (2 * x - y) / 18;
      ins[2 * right] = end - third;
      ins[2 * right + 1] = (2 * y - x) / 18;
    }
  }
  record.settings = { inTangents: ins, outTangents: outs };
  return record;
}

/** Serializes a native clip for Three.js, including optional source identity, user data and blend mode. */
export function writeThreeAnimationClip(
  clip: AnimationClip,
  options: ThreeClipWriteOptions = {},
) {
  if (clip.events.length)
    throw new RangeError(
      "Three clip JSON cannot encode native timeline events.",
    );
  const metadata = clip as Partial<ThreeAnimationClip>;
  const uuid = options.uuid ?? metadata.uuid ?? clipUuid(clip);
  return {
    name: clip.name,
    duration: clip.duration,
    tracks: clip.tracks.map((track) =>
      writeThreeAnimationTrack(track, options, clip.blendMode),
    ),
    uuid,
    blendMode: metadata.blendMode === "additive" ? 2501 : 2500,
    userData: JSON.stringify(
      metadata.userData === undefined ? {} : metadata.userData,
    ),
  };
}
