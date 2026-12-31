import { checkCurves, cubicVector, cutTangents } from "./transform-curves.js";
import { Euler, Quaternion, linearToSrgb, srgbToLinear } from "fourJS/math";
import type { Item, Keyframe, KeyModes, Vec } from "./types.js";

/** Locate the left key of a half-open interval, switching at the exact timestamp. */
function segment(frames: readonly Keyframe[], time: number): number {
  let low = 0,
    high = frames.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

/** Copy the interpolation on the source interval when cutting or inserting keys. */
export function outgoing(item: Item, time: number) {
  const frames = item.keyframes;
  const mode = frames?.length && frames[segment(frames, time)].interpolation;
  return mode ? { interpolation: { ...mode } } : {};
}

/** Preserve independent derivatives at a key or split a cubic interval exactly. */
export function keyTangents(item: Item, time: number) {
  const frames = item.keyframes;
  if (!frames?.length) return {};
  const i = segment(frames, time);
  const tangents = cutTangents(frames[i], frames[i + 1], time);
  return tangents ? { tangents } : {};
}

const rad = Math.PI / 180;

/** Last distinct float32 timestamp before a jump, when one fits in the interval. */
export function previousKeyTime(
  start: number,
  end: number,
): number | undefined {
  const f32 = new Float32Array([end]);
  if (!(f32[0] > 0)) return;
  const bits = new Uint32Array(f32.buffer);
  bits[0]--;
  if (f32[0] > start && f32[0] > Math.fround(start)) return f32[0];
}
/** Convert a keyed XYZ rotation in degrees to the native unit quaternion. */
export function rotationQuaternion([x, y, z]: Vec) {
  return new Quaternion().setFromEuler({
    x: x * rad,
    y: y * rad,
    z: z * rad,
    order: "XYZ",
  });
}

/** Apply a weighted rotation delta in the current local frame. */
export function addLocalRotation(
  base: Vec,
  reference: Vec,
  sample: Vec,
  weight: number,
  frames?: readonly Keyframe[],
  sourceStart = 0,
): Vec {
  if (reference.every((v, i) => v === sample[i]) || !weight) return base;
  // Pick one convention for the entire source. Reducing an authored Euler turn
  // to the shortest arc on each frame would reverse it halfway through.
  const shortest =
    !frames?.length ||
    frames[segment(frames, sourceStart)].interpolation?.rotation ===
      "spherical";
  const target = shortest
    ? sample
    : (reference.map((a, i) => a + (sample[i] - a) * weight) as Vec);
  const delta = rotationQuaternion(reference)
    .invert()
    .multiply(rotationQuaternion(target));
  const result = rotationQuaternion(base).multiply(
    shortest ? new Quaternion().slerp(delta, weight) : delta,
  );
  const { x, y, z } = new Euler().setFromQuaternion(result, "XYZ");
  return [x, y, z].map((angle, i) => {
    const degrees = angle / rad;
    const guide = shortest
      ? base[i]
      : base[i] + (sample[i] - reference[i]) * weight;
    const lifted = degrees + 360 * Math.round((guide - degrees) / 360);
    return Math.abs(lifted) <= 36000 ? lifted : lifted % 360;
  }) as Vec;
}

/** Keep authored multi-turn Euler tracks separate from imported shortest-arc rotation. */
export function spherical(a: Vec, b: Vec, u: number): Vec {
  if (u === 0 || u === 1) return [...(u === 0 ? a : b)];
  const q = rotationQuaternion(a).slerp(rotationQuaternion(b), u);
  const { x, y, z } = new Euler().setFromQuaternion(q, "XYZ");
  return [x, y, z].map((angle, i) => {
    const reference = a[i] + (b[i] - a[i]) * u;
    const value = angle / rad;
    return value + 360 * Math.round((reference - value) / 360);
  }) as Vec;
}

/** Whether one transform axis or morph slot holds its outgoing value. */
export function held(mode: KeyModes[keyof KeyModes], component: number) {
  return mode === "step" || (Array.isArray(mode) && mode.includes(component));
}

/** Material animation targets a single editable draw, not a multi-finish assembly. */
export function hasPaint(item: Item) {
  return (
    item.kind !== "Group" &&
    !item.kind.endsWith(" Camera") &&
    !item.kind.endsWith(" Light") &&
    !["Body", "Wheels", "Cabin", "Antenna", "Sprite"].includes(item.kind)
  );
}

/** Read the exact sampled linear RGB, or decode the static swatch. */
export function paintRGB(item: Item): Vec {
  return (
    item.sampledAppearance?.rgb ??
    ([1, 3, 5].map((i) =>
      srgbToLinear(parseInt(item.color.slice(i, i + 2), 16) / 255),
    ) as Vec)
  );
}

/** Map a bounded linear preview to the inspector’s sRGB swatch. */
export function paintHex(channels: Vec) {
  return (
    "#" +
    channels
      .map((v) =>
        Math.round(255 * linearToSrgb(v))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

/** Capture only the appearance channels that were explicitly enabled. */
export function appearanceKey(item: Item) {
  const first = item.keyframes?.[0]?.appearance;
  if (!first) return {};
  return {
    appearance: {
      ...(first.visible !== undefined && { visible: item.visible }),
      ...(first.opacity !== undefined && { opacity: item.opacity ?? 1 }),
      ...(first.color && { color: paintRGB(item) }),
    },
  };
}

/** Restore static appearance without modifying the preview or its shared geometry. */
export function restoreAppearance(item: Item): Item {
  if (!item.sampledAppearance) return item;
  const { sampledAppearance, ...authored } = item;
  return { ...authored, ...sampledAppearance.base };
}

/** Evaluate transforms and blend weights without copying mesh buffers or changing history. */
export function pose(item: Item, time: number): Item {
  const frames = item.keyframes;
  if (!frames?.length) return item;
  const index = segment(frames, time);
  const a = frames[index],
    b = frames[index + 1] ?? a;
  const u =
    b.time === a.time
      ? 0
      : Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
  const mix = (prop: "position" | "rotation" | "scale"): Vec => {
    const mode = a.interpolation?.[prop];
    if (prop === "rotation" && a.interpolation?.rotation === "spherical")
      return spherical(a.rotation, b.rotation, u);
    if (prop !== "rotation") {
      const left = a.tangents?.[prop]?.out;
      const right = b.tangents?.[prop]?.in;
      if (left && right)
        return cubicVector(a[prop], b[prop], left, right, b.time - a.time, u);
    }
    return a[prop].map((n, i) =>
      held(mode, i) ? n : n + (b[prop][i] - n) * u,
    ) as Vec;
  };
  const result: Item = {
    ...item,
    position: mix("position"),
    rotation: mix("rotation"),
    scale: mix("scale"),
  };
  if (a.appearance) {
    const start = a.appearance,
      end = b.appearance!;
    const { visible, opacity, color } = item;
    result.sampledAppearance = {
      base: item.sampledAppearance?.base ?? { visible, opacity, color },
    };
    if (start.visible !== undefined) result.visible = start.visible;
    if (start.opacity !== undefined)
      result.opacity =
        a.interpolation?.opacity === "step"
          ? start.opacity
          : start.opacity + (end.opacity! - start.opacity) * u;
    if (start.color) {
      const channels = start.color.map((v, i) =>
        a.interpolation?.color === "step" ? v : v + (end.color![i] - v) * u,
      ) as Vec;
      result.sampledAppearance.rgb = channels;
      result.color = paintHex(channels);
    }
  }
  // A transform-only key in an older project retains the authored blend.
  if ((a.weights || b.weights) && item.mesh?.morphs) {
    result.sampledWeights = item.mesh.morphs.map(({ weight }, i) => {
      const start = a.weights?.[i] ?? weight;
      if (held(a.interpolation?.weights, i)) return start;
      const end = b.weights?.[i] ?? weight;
      return u === 1 ? end : start + (end - start) * u;
    });
  } else delete result.sampledWeights;
  return result;
}

/** Commit a preview edit as the current pose while keeping target streams shared. */
export function authoredPose(item: Item): Item {
  item = restoreAppearance(item);
  const weights = item.sampledWeights;
  if (!weights) return item;
  const next = { ...item };
  delete next.sampledWeights;
  if (item.mesh?.morphs?.some((m, i) => m.weight !== weights[i])) {
    next.mesh = {
      ...item.mesh,
      morphs: item.mesh.morphs.map((m, i) => ({ ...m, weight: weights[i] })),
    };
  }
  return next;
}

/** Preserve exact imported timestamps, rounding only newly authored keys to milliseconds. */
export function keyTime(item: Item, time: number): number {
  return item.keyframes?.some((frame) => frame.time === time)
    ? time
    : Math.round(time * 1000) / 1000;
}

/** Capture a complete pose and leave the bind weights untouched when keying a preview. */
export function keyed(item: Item, time: number, exact = false): Item {
  const at = exact ? time : keyTime(item, time);
  const { position, rotation, scale } = item;
  const frame: Keyframe = {
    time: at,
    position,
    rotation,
    scale,
    ...outgoing(item, at),
    ...keyTangents(item, at),
    ...(item.keyframes?.[0]?.appearance &&
      appearanceKey(item.sampledAppearance ? item : pose(item, at))),
  };
  if (item.mesh?.morphs)
    frame.weights =
      item.sampledWeights?.slice() ?? item.mesh.morphs.map((m) => m.weight);
  const rest = item.keyframes?.filter((k) => k.time !== at) ?? [];
  const next = {
    ...restoreAppearance(item),
    keyframes: [...rest, frame].sort((a, b) => a.time - b.time),
  };
  delete next.sampledWeights;
  checkCurves(next.keyframes);
  return next;
}

/** Appearance edits are opt-in per item. Only the edited channel gets a new value. */
export type AppearanceEdit =
  | { channel: "color" | "opacity" | "visible"; enable: boolean }
  | { channel: "color" | "opacity"; hold: boolean }
  | { channel: "color"; value: string }
  | { channel: "opacity"; value: number }
  | { channel: "visible"; value: boolean };

/** Apply one inspector command without baking the paused transform as the rest pose. */
export function editAppearance(
  item: Item,
  at: number,
  edit: AppearanceEdit,
): Item {
  const key = edit.channel;
  if (key !== "visible" && !hasPaint(item))
    throw Error("Select an object with one material.");
  if ("enable" in edit) {
    const keys = item.keyframes?.length
      ? item.keyframes
      : keyed(item, at, true).keyframes!;
    return {
      ...item,
      keyframes: keys.map((frame) => {
        const next: Keyframe = {
          ...frame,
          appearance: { ...frame.appearance },
        };
        const values = next.appearance!;
        if (edit.enable) {
          if (key === "color") values.color ??= paintRGB(item);
          else if (key === "opacity") values.opacity ??= item.opacity ?? 1;
          else values.visible ??= item.visible;
        } else {
          delete values[key];
          if (!Object.keys(values).length) delete next.appearance;
          if (key !== "visible" && frame.interpolation?.[key]) {
            next.interpolation = { ...frame.interpolation };
            delete next.interpolation[key];
            if (!Object.keys(next.interpolation).length)
              delete next.interpolation;
          }
        }
        return next;
      }),
    };
  }
  if (item.keyframes?.[0]?.appearance?.[key] === undefined)
    throw Error("Enable the channel before editing its keys.");
  const keys = item.keyframes.some((k) => k.time === at)
    ? item.keyframes.map((k) => (k.time === at ? { ...k } : k))
    : keyed(pose(item, at), at, true).keyframes!;
  const frame = keys.find((k) => k.time === at)!;
  frame.appearance = { ...frame.appearance };
  if ("hold" in edit) {
    const modes = { ...frame.interpolation };
    if (edit.hold) modes[edit.channel] = "step";
    else delete modes[edit.channel];
    if (Object.keys(modes).length) frame.interpolation = modes;
    else delete frame.interpolation;
  } else if (edit.channel === "color") {
    if (!/^#[\da-f]{6}$/i.test(edit.value)) throw Error("Invalid color.");
    frame.appearance.color = paintRGB({
      ...item,
      color: edit.value,
      sampledAppearance: undefined,
    });
  } else if (edit.channel === "opacity") {
    if (!(edit.value >= 0 && edit.value <= 1)) throw Error("Invalid opacity.");
    frame.appearance.opacity = edit.value;
  } else frame.appearance.visible = edit.value;
  return { ...item, keyframes: keys };
}
