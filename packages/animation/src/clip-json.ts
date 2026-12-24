import { parseUntrustedJson } from "@fourjs/core";
import { Quaternion, Vector2, Vector3, Vector4 } from "@fourjs/math";
import { AnimationClip, type AnimationEvent } from "./clip.js";
import { BezierKeyframeTrack } from "./bezier-track.js";
import { AnimationTrack, type AnimationTrackLike } from "./track.js";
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
  type ValueKind,
} from "./values.js";

/** An application-defined wire representation for tracks with custom interpolation or value adapters. */
export interface AnimationTrackCodec {
  /** Selects the track instances handled by this codec when writing a clip. */
  matches(track: AnimationTrackLike): boolean;
  /** Returns acyclic JSON data that fully describes this track. */
  encode(track: AnimationTrackLike): unknown;
  /** Reconstructs a runnable track from the codec's own wire data. */
  decode(data: unknown): AnimationTrackLike;
}

const adapters: Record<ValueKind, ValueAdapter<unknown>> = {
  boolean: booleanAdapter,
  color: colorAdapter,
  discrete: discreteAdapter,
  number: numberAdapter,
  quaternion: quaternionAdapter,
  vector2: vector2Adapter,
  vector3: vector3Adapter,
  vector4: vector4Adapter,
};
function invalid(message: string): never {
  throw new TypeError("Animation clip JSON: " + message);
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("expected a record.");
  return value as Record<string, unknown>;
}
function numeric(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    invalid("expected a finite number.");
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) invalid("expected an array.");
  return value;
}
function numbers(value: unknown): number[] {
  return list(value).map(numeric);
}
function text(value: unknown): string {
  if (typeof value !== "string") invalid("expected a string.");
  return value;
}
function jsonData(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") return numeric(value);
  if (!value || typeof value !== "object" || ancestors.has(value))
    invalid(
      "expected acyclic JSON data for discrete values and event payloads.",
    );
  ancestors.add(value);
  let data: unknown;
  if (Array.isArray(value))
    data = Array.from(value, (x) => jsonData(x, ancestors));
  else {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype)
      invalid("opaque payloads require an application codec.");
    data = Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        jsonData(item, ancestors),
      ]),
    );
  }
  ancestors.delete(value);
  return data;
}
function components(kind: ValueKind): number {
  return kind === "vector2" ? 2 : kind === "vector3" ? 3 : 4;
}
function encodeValue(kind: ValueKind, value: unknown): unknown {
  switch (kind) {
    case "number":
      return numeric(value);
    case "boolean":
      if (typeof value !== "boolean") invalid("expected a boolean key.");
      return value;
    case "discrete":
      return jsonData(value);
    case "color":
      return tuple(value, 4);
    default: {
      const v = record(value);
      return ["x", "y", "z", "w"]
        .slice(0, components(kind))
        .map((k) => numeric(v[k]));
    }
  }
}
function tuple(value: unknown, length: number): number[] {
  const v = numbers(value);
  if (v.length !== length) invalid("incorrect component count.");
  return v;
}
function decodeValue(kind: ValueKind, value: unknown): unknown {
  if (
    kind === "number" ||
    kind === "boolean" ||
    kind === "discrete" ||
    kind === "color"
  )
    return encodeValue(kind, value);
  const [x, y, z, w] = tuple(value, components(kind));
  switch (kind) {
    case "vector2":
      return new Vector2(x, y);
    case "vector3":
      return new Vector3(x, y, z);
    case "vector4":
      return new Vector4(x, y, z, w);
    case "quaternion":
      return new Quaternion(x, y, z, w);
  }
}
function encodeTrack(track: AnimationTrackLike) {
  const prototype: unknown = Object.getPrototypeOf(track);
  if (
    prototype !== AnimationTrack.prototype &&
    prototype !== BezierKeyframeTrack.prototype
  )
    invalid("procedural samplers require authored keys before serialization.");
  const kind = track.adapter.kind;
  if (track.adapter !== adapters[kind])
    invalid("custom value adapters require an application codec.");
  const base = {
    path: track.path,
    kind,
    interpolation: track.interpolation,
    times: track.times.map(numeric),
    values: track.values.map((v) => encodeValue(kind, v)),
  };
  if (track instanceof BezierKeyframeTrack)
    return {
      ...base,
      inHandles: Array.from(track.inHandles, numeric),
      outHandles: Array.from(track.outHandles, numeric),
    };
  if (track instanceof AnimationTrack && track.interpolation === "hermite")
    return {
      ...base,
      inTangents: track.inTangents.map((v: unknown) => encodeValue(kind, v)),
      outTangents: track.outTangents.map((v: unknown) => encodeValue(kind, v)),
    };
  return base;
}
function decodeTrack(data: unknown): AnimationTrackLike {
  const t = record(data);
  if (typeof t.kind !== "string" || !Object.hasOwn(adapters, t.kind))
    invalid("unknown value kind.");
  const kind = t.kind as ValueKind;
  const base = {
    path: text(t.path),
    adapter: adapters[kind],
    times: numbers(t.times),
    values: list(t.values).map((v) => decodeValue(kind, v)),
  };
  switch (t.interpolation) {
    case "bezier":
      return new BezierKeyframeTrack({
        ...base,
        inHandles: numbers(t.inHandles),
        outHandles: numbers(t.outHandles),
      });
    case "hermite":
      return new AnimationTrack({
        ...base,
        interpolation: "hermite",
        inTangents: list(t.inTangents).map((v) => decodeValue(kind, v)),
        outTangents: list(t.outTangents).map((v) => decodeValue(kind, v)),
      });
    case "cubic":
    case "step":
    case "linear":
      return new AnimationTrack({ ...base, interpolation: t.interpolation });
    default:
      return invalid("unknown interpolation mode.");
  }
}

/** Encodes authored native tracks, explicit clip duration and JSON-compatible markers as versioned JSON text. */
export function serializeAnimationClip(
  clip: AnimationClip,
  codecs?: ReadonlyMap<string, AnimationTrackCodec>,
): string {
  const events = clip.events.map(({ name, time, payload }) => ({
    name,
    time: numeric(time),
    ...(payload === undefined ? {} : { payload: jsonData(payload) }),
  }));
  return JSON.stringify({
    format: "fourjs-animation",
    version: 1,
    name: clip.name,
    ...(clip.userData === undefined
      ? {}
      : { userData: jsonData(clip.userData) }),
    ...(clip.blendMode === "additive" ? { blendMode: clip.blendMode } : {}),
    duration: numeric(clip.duration),
    tracks: clip.tracks.map((track) => {
      if (codecs) {
        for (const [codec, handler] of codecs) {
          if (handler.matches(track))
            return { codec, data: jsonData(handler.encode(track)) };
        }
      }
      return encodeTrack(track);
    }),
    events,
  });
}

/** Reads a versioned native clip, checking track data and rebuilding independent typed keys and derivatives. */
export function parseAnimationClip(
  source: string,
  codecs?: ReadonlyMap<string, AnimationTrackCodec>,
): AnimationClip {
  const input = parseUntrustedJson(source, "Animation clip JSON");
  const data = record(input);
  if (data.format !== "fourjs-animation" || data.version !== 1)
    invalid("unsupported clip format or version.");
  const events: AnimationEvent[] = list(data.events).map((v) => {
    const e = record(v);
    return {
      name: text(e.name),
      time: numeric(e.time),
      ...(Object.hasOwn(e, "payload") ? { payload: jsonData(e.payload) } : {}),
    };
  });
  if (
    data.blendMode !== undefined &&
    data.blendMode !== "normal" &&
    data.blendMode !== "additive"
  )
    invalid("unsupported clip blend mode.");
  return new AnimationClip({
    blendMode: data.blendMode,
    userData: data.userData,
    name: text(data.name),
    duration: numeric(data.duration),
    events,
    tracks: list(data.tracks).map((entry) => {
      const track = record(entry);
      if (!Object.hasOwn(track, "codec")) return decodeTrack(track);
      const id = text(track.codec);
      const handler = codecs?.get(id);
      if (!handler) invalid("unregistered animation track codec " + id);
      return handler.decode(track.data);
    }),
  });
}
