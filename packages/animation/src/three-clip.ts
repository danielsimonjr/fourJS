import { parseUntrustedJson } from "@fourjs/core";
import { Quaternion, Vector2, Vector3, Vector4 } from "@fourjs/math";
import { parseThreeTrackPath } from "./three-track-path.js";
import { bindingSegments } from "./binding.js";
import { AnimationClip } from "./clip.js";
import { AnimationTrack, type AnimationTrackLike } from "./track.js";
import { createSmoothTrack } from "./smooth-track.js";
import { BezierKeyframeTrack } from "./bezier-track.js";
import {
  booleanAdapter,
  colorAdapter,
  discreteAdapter,
  numberAdapter,
  quaternionAdapter,
  vector2Adapter,
  vector3Adapter,
  vector4Adapter,
  type ValueAdapter,
} from "./values.js";

/** Native clip with the source identity, blend mode and application metadata from Three.js. */
export interface ThreeAnimationClip extends AnimationClip {
  readonly uuid?: string;
  readonly blendMode: "normal" | "additive";
  readonly userData: unknown;
}

/** Maps a Three.js track name to a native binding path before a clip is constructed. */
export interface ThreeAnimationOptions {
  readonly mapPath?: (path: string) => string;
}

function invalid(reason: string): never {
  throw new TypeError("Three.js animation: " + reason);
}
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    invalid("expected an object");
  return v as Record<string, unknown>;
}
function list(v: unknown): unknown[] {
  if (!Array.isArray(v)) invalid("expected an array");
  return v;
}
function numeric(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v))
    invalid("expected a finite number");
  return v;
}
/** r187 stores numeric keys and Bézier handles in Float32Array before scaling. */
function trackFloat(value: unknown): number {
  return numeric(Math.fround(numeric(value)));
}
function text(v: unknown): string {
  if (typeof v !== "string") invalid("expected a string");
  return v;
}
function decodedPath(name: string, options: ThreeAnimationOptions) {
  let path = options.mapPath?.(name) ?? name;
  if (path === name) {
    // Three directory or namespace prefix segments only qualify the authored selector.
    // A slash inside a bracketed morph or bone name is part of that index.
    if (/^[^.[\]]+[/:]/.test(name)) {
      const parsed = parseThreeTrackPath(name);
      path =
        (parsed.nodeName ?? "") +
        (parsed.objectName ? "." + parsed.objectName : "") +
        (parsed.objectIndex === undefined
          ? ""
          : "[" + parsed.objectIndex + "]") +
        "." +
        parsed.propertyName +
        (parsed.propertyIndex === undefined
          ? ""
          : "[" + parsed.propertyIndex + "]");
    }
    path = path.replace(
      /(^|\.)rotation(?:\[([xyz012]|order)\]|\.([xyz]|order))?$/,
      (
        _,
        prefix: string,
        bracket: string | undefined,
        dot: string | undefined,
      ) => {
        const key = bracket ?? dot;
        return (
          prefix +
          "eulerRotation" +
          (key
            ? "[" + ("012".includes(key) ? "xyz"[Number(key)] : key) + "]"
            : "")
        );
      },
    );
    // Three permits dots in node names. Its final object/property suffix
    // distinguishes a node selector from material, bone and indexed slots.
    const matched =
      /^([^\][]*?)((?:\.(?:material|materials|bones|map)(?:\[[^\]]+\])?)?\.[^.\][]+(?:\[[^\]]+\])?)$/.exec(
        path,
      );
    if (matched && matched[1].includes("."))
      path = "[" + JSON.stringify(matched[1]) + "]" + matched[2];
    path = path.replace(
      /\b(position|scale|quaternion)\[([0123])\]$/,
      (_, property: string, index: string) =>
        property + "." + "xyzw"[Number(index)],
    );
  }
  const parts = bindingSegments(path.startsWith(".") ? path.slice(1) : path);
  if (
    !parts.length ||
    parts.some(
      (k) => !k || ["__proto__", "constructor", "prototype"].includes(k),
    )
  )
    invalid("invalid property path");
  return path;
}
/** Collects timed values from sparse Three JSON key records, flattening vector and color components in order. */
export function flattenThreeKeyframes(
  keys: readonly unknown[],
  property: string,
): { times: number[]; values: unknown[] } {
  const times: number[] = [],
    values: unknown[] = [];
  for (const input of keys) {
    const key = record(input),
      value = key[property];
    if (value === undefined) continue;
    times.push(numeric(key.time));
    if (Array.isArray(value)) {
      // Appended one at a time: spreading a list from a file into `push` puts
      // every entry on the call stack.
      for (const component of value as unknown[]) values.push(component);
    } else if (
      value &&
      typeof value === "object" &&
      "toArray" in value &&
      typeof value.toArray === "function"
    ) {
      (value.toArray as (into: unknown[], offset: number) => void)(
        values,
        values.length,
      );
    } else values.push(value);
  }
  return { times, values };
}
function parseTrack(
  data: unknown,
  fps: number,
  options: ThreeAnimationOptions,
  alpha: number,
): AnimationTrackLike[] {
  const t = record(data),
    name = text(t.name),
    type = text(t.type).toLowerCase();
  const path = decodedPath(name, options);
  const authored =
    t.times === undefined && t.keys !== undefined
      ? flattenThreeKeyframes(list(t.keys), "value")
      : t;
  const frameTime = 1 / fps;
  const seconds = (frame: unknown) =>
    Math.fround(trackFloat(frame) * frameTime);
  const times = list(authored.times).map(seconds);
  const inputs = list(authored.values),
    width = inputs.length / times.length;
  if (!Number.isSafeInteger(width) || width < 1)
    invalid("invalid track dimensions");
  const mode =
    t.interpolation ??
    (["bool", "boolean", "string"].includes(type) ? 2300 : 2301);
  const handles = t.settings === undefined ? undefined : record(t.settings);
  function build<T>(
    adapter: ValueAdapter<T>,
    values: T[],
    components: number[],
    binding = path,
  ) {
    const keys = { path: binding, times, values, adapter };
    if (mode === 2300 || mode === 2301)
      return new AnimationTrack({
        ...keys,
        interpolation: mode === 2300 ? "step" : "linear",
      });
    if (mode === 2302) return createSmoothTrack(keys);
    if (mode !== 2303) invalid("unknown interpolation mode");
    const gather = (v: unknown) => {
      const raw = list(v);
      if (raw.length !== times.length * width * 2)
        invalid("invalid Bézier tangent count");
      const result: number[] = [];
      for (let i = 0; i < times.length; i++)
        for (const c of components) {
          const base = (i * width + Math.max(c, 0)) * 2;
          result.push(
            seconds(raw[base]),
            c < 0 ? alpha : trackFloat(raw[base + 1]),
          );
        }
      return result;
    };
    return new BezierKeyframeTrack({
      ...keys,
      ...(handles
        ? {
            inHandles: gather(handles.inTangents),
            outHandles: gather(handles.outTangents),
          }
        : {}),
    });
  }
  if (type === "bool" || type === "boolean" || type === "string") {
    if (width !== 1 || mode !== 2300)
      invalid("discrete tracks require one stepped value per key");
    if (type === "string")
      return [build(discreteAdapter, inputs.map(text), [0])];
    return [
      build(
        booleanAdapter,
        inputs.map((v) =>
          typeof v === "boolean" ? v : invalid("expected a boolean"),
        ),
        [0],
      ),
    ];
  }
  const nums = inputs.map(trackFloat);
  const values = <T>(make: (x: number, y: number, z: number, w: number) => T) =>
    times.map((_, i) =>
      make(
        nums[i * width],
        nums[i * width + 1],
        nums[i * width + 2],
        nums[i * width + 3],
      ),
    );
  if (["number", "float", "double", "integer", "scalar"].includes(type)) {
    if (width === 1) return [build(numberAdapter, nums, [0])];
    if (!/(?:^|\.)morphTargetInfluences$/.test(name))
      invalid("packed number keys require a morph influence array");
    return Array.from({ length: width }, (_, c) =>
      build(
        numberAdapter,
        times.map((_, i) => nums[i * width + c]),
        [c],
        path + "[" + String(c) + "]",
      ),
    );
  }
  if (type === "quaternion" && width === 4)
    return [
      build(
        quaternionAdapter,
        values((x, y, z, w) => new Quaternion(x, y, z, w)),
        [0, 1, 2, 3],
      ),
    ];
  if (type === "color" && width === 3)
    return [
      build(
        colorAdapter,
        values(
          (x, y, z) => [x, y, z, alpha] as [number, number, number, number],
        ),
        [0, 1, 2, -1],
      ),
    ];
  if (/^vector[234]?$/.test(type)) {
    if (width === 2)
      return [
        build(
          vector2Adapter,
          values((x, y) => new Vector2(x, y)),
          [0, 1],
        ),
      ];
    if (width === 3)
      return [
        build(
          vector3Adapter,
          values((x, y, z) => new Vector3(x, y, z)),
          [0, 1, 2],
        ),
      ];
    if (width === 4)
      return [
        build(
          vector4Adapter,
          values((x, y, z, w) => new Vector4(x, y, z, w)),
          [0, 1, 2, 3],
        ),
      ];
  }
  return invalid("unsupported track type or width: " + type);
}

/** Imports a serialized Three.js AnimationClip as independently owned native tracks. */
export function parseThreeAnimationClip(
  input: unknown,
  options: ThreeAnimationOptions = {},
): ThreeAnimationClip {
  const c = record(input),
    fps = c.fps === undefined ? 1 : numeric(c.fps);
  if (fps <= 0) invalid("fps must be positive");
  const blend = c.blendMode ?? 2500;
  if (blend !== 2500 && blend !== 2501) invalid("unknown clip blend mode");
  const duration = c.duration === undefined ? -1 : numeric(c.duration);
  const clip = new AnimationClip({
    name: text(c.name),
    blendMode: blend === 2501 ? "additive" : "normal",
    duration: duration < 0 ? undefined : duration,
    tracks: list(c.tracks).flatMap((t) =>
      parseTrack(t, fps, options, blend === 2501 ? 0 : 1),
    ),
  });
  const userData: unknown =
    c.userData === undefined
      ? {}
      : parseUntrustedJson(text(c.userData), "Three animation clip userData");
  return Object.assign(clip, {
    uuid: c.uuid === undefined ? undefined : text(c.uuid),
    userData,
  });
}
