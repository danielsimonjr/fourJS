/**
 * Animation tracks (§17).
 *
 * A track is a **typed keyframe sequence over clip-local time** (§9: animation
 * time is clip-local and lives on players and clips, never in the global
 * `TimeState`). It is pure data plus one pure function:
 * {@link AnimationTrack.sample} maps a time in seconds to a value, and the same
 * time always yields the same value (§16 "value tracks are a pure function of
 * timeline time", §33 determinism).
 *
 * ## Tracks hold no binding
 *
 * A track carries a **property path string** and nothing else about its target.
 * Resolving that path to a live property is the mixer's job (WP-4.6), done once
 * per target through `createBinding` (§16: "string-path convenience forms are
 * resolved once, at creation time"). Keeping the binding out of the track is
 * what lets one clip drive many targets, be serialized, and be compared for
 * equality without dragging a scene graph along.
 *
 * ## Track types (§17)
 *
 * §17 lists scalar, vector, quaternion, color, Boolean, discrete, morph weight,
 * skeletal joint, and custom property. The first six and the last are covered
 * here by supplying the matching {@link ValueAdapter} from `./values.js`:
 *
 * | §17 track type    | adapter                                     |
 * | ----------------- | ------------------------------------------- |
 * | scalar            | `numberAdapter`                             |
 * | vector            | `vector2Adapter` / `vector3Adapter` / `vector4Adapter` |
 * | quaternion        | `quaternionAdapter` (slerp — see below)     |
 * | color             | `colorAdapter` (RGBA 4-tuple, plan P4-2)    |
 * | Boolean           | `booleanAdapter`                            |
 * | discrete          | `discreteAdapterFor<T>()`                   |
 * | custom property   | any caller-supplied `ValueAdapter<T>`       |
 *
 * The track takes the adapter directly rather than a second track-type
 * discriminant: {@link ValueAdapter.kind} already *is* that discriminant, and a
 * parallel enum would only have to be kept in sync with it.
 *
 * **Morph-weight and skeletal-joint tracks are binding forms, not track
 * types** — §17's list is 9 of 9 as of RFC 0003 (2026-08-28), and this
 * paragraph corrects the staged note that used to stand here (P4-3 promised
 * the two would "add their kinds to `ValueKind`"; read against the shipped
 * design, that is not what they need, and §17's amendment records why —
 * duplicate discriminants for values the adapters already represent). A
 * *skeletal joint* track animates a bone's translation/rotation/scale: those
 * are `vector3` and `quaternion` values, the `quaternionAdapter` already
 * slerps (§17's fifth interpolation entry), and a bone is addressed through
 * `Skeleton.bones` — `"bones.3.transform.rotation"`, insertion order being
 * the ABI (§33). A *morph weight* track animates a `number` into one element
 * of the `MorphWeights` component's array — `"weights.0"`. Both resolve
 * through the indexed-array binding form `./binding.js` documents; no new
 * `ValueKind`, adapter, or track type exists.
 *
 * ## Interpolation modes (§17)
 *
 * `"step" | "linear" | "cubic" | "hermite"`, plus §17's fifth entry — "spherical
 * linear interpolation for quaternions" — which is not a separate mode here but
 * a property of the quaternion *adapter*: `quaternionAdapter.lerp` is
 * `Quaternion.slerp`, shortest-arc. A quaternion track in `"linear"` mode
 * therefore slerps, which is exactly what §17 asks for, without letting a caller
 * select a nonsensical component-wise lerp of a rotation.
 *
 * `"cubic"` and `"hermite"` need more than an adapter can express — they take
 * weighted sums of four values, not a two-point mix — so they read a value's
 * numeric components directly, chosen by {@link ValueAdapter.kind}. They are
 * available for `number`, `vector2`, `vector3`, `vector4`, and `color`, and are
 * rejected for `boolean` and `discrete`. Quaternion tracks support explicit
 * Hermite tangents as defined by glTF: interpolate four signed components, then
 * normalize the result. Automatic cubic tangents are unavailable for rotations. A custom adapter
 * inherits the rules of the `kind` it declares, so it must use a kind whose
 * runtime shape matches — `number` → a number, `vector3` → an object with
 * `x`/`y`/`z`, `color` → a 4-element array — or stay on `"step"`/`"linear"`.
 *
 * ## Allocation (§7b, plan D7)
 *
 * Construction allocates (it copies its input arrays). {@link
 * AnimationTrack.sample} allocates nothing, ever: the span search is integer
 * arithmetic, the two-point modes delegate to the adapter's `out` path, and the
 * cubic and Hermite modes work in a per-instance `Float64Array` sized once at
 * construction.
 *
 * `sample` honours the same return-value contract as the adapters: it **returns
 * the effective value**, which is the mutated `out` for in-place kinds and the
 * value itself for primitives and discrete values (see `./values.js`). `out`
 * must not alias any of the track's keyframe values.
 */

import { FourError } from "@fourjs/core";
import type { Quaternion, Vector2, Vector3, Vector4 } from "@fourjs/math";
import {
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  type Transform,
} from "@fourjs/scene";

import {
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
  type ColorRGBA,
  type ValueAdapter,
  type ValueKind,
} from "./values.js";

/**
 * §17's interpolation modes.
 *
 * - `"step"` — hold the left keyframe's value until the next keyframe is
 *   reached. The only honest mode for Boolean and discrete tracks.
 * - `"linear"` — straight two-point mix through {@link ValueAdapter.lerp}; for
 *   a quaternion track that mix is shortest-arc slerp (§17's fifth mode).
 * - `"cubic"` — Catmull-Rom: tangents derived from each key's neighbours.
 * - `"hermite"` — cubic with explicit per-key in/out tangents.
 */
export type InterpolationMode = "step" | "linear" | "cubic" | "hermite";

/** Shared empty scratch for tracks that never evaluate a cubic. */
const NO_SCRATCH = new Float64Array(0);

/** Shared empty tangent array for tracks that are not Hermite. */
const NO_TANGENTS: readonly never[] = [];

/** Matches `Quaternion.slerpQuaternions` nlerp cutoff (`packages/math/src/quaternion.ts`). */
const SLERP_LINEAR_THRESHOLD = 0.9995;

/**
 * Package-internal packed sampling state for `AnimationTrack` instances with
 * built-in `vector3` or `quaternion` adapters (non-Hermite). Enables direct
 * field writes into `Transform` members with coalesced `markDirty()` and
 * shared time-grid span caching without altering the public `AnimationTrack`
 * interface.
 */
export interface RawTrackState {
  readonly times: Float64Array;
  readonly packed: Float64Array;
  readonly quatSpans: Float64Array;
  readonly cubicTangents: Float64Array;
  /** 0 = step, 1 = linear, 2 = cubic. */
  readonly mode: number;
  /** 1 = vector3, 2 = quaternion. */
  readonly fastAdapter: number;
  readonly startTime: number;
  readonly endTime: number;
  readonly lastIndex: number;
  readonly uniformInvStep: number;
  lastSpan: number;
}

/** Reusable span lookup output for {@link resolveRawSpan}. */
export interface SpanCursor {
  /** `-1` = clamped to first key, `1` = clamped to last key, `0` = interior span. */
  clamped: number;
  index: number;
  spanSeconds: number;
  u: number;
}

const rawTrackStates = new WeakMap<AnimationTrackLike, RawTrackState>();

/** @internal Returns packed raw sampling state for eligible `AnimationTrack` instances. */
export function getRawTrackState(
  track: AnimationTrackLike,
): RawTrackState | undefined {
  return rawTrackStates.get(track);
}

/** @internal Exact element-wise equality of two keyframe time arrays. */
export function trackTimesEqual(a: Float64Array, b: Float64Array): boolean {
  const len = a.length;
  if (len !== b.length) {
    return false;
  }
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** @internal Resolves the span and local parameter `u` into `cursor`. */
export function resolveRawSpan(
  raw: RawTrackState,
  timeSeconds: number,
  cursor: SpanCursor,
): void {
  const lastIndex = raw.lastIndex;
  const startTime = raw.startTime;
  if (lastIndex === 0 || timeSeconds <= startTime) {
    cursor.clamped = -1;
    return;
  }
  if (timeSeconds >= raw.endTime) {
    cursor.clamped = 1;
    return;
  }
  cursor.clamped = 0;
  const times = raw.times;
  let index: number;
  if (lastIndex === 1) {
    index = 0;
  } else if (raw.uniformInvStep > 0) {
    index = ((timeSeconds - startTime) * raw.uniformInvStep) | 0;
    if (index >= lastIndex) {
      index = lastIndex - 1;
    }
    if (times[index] > timeSeconds) {
      index -= 1;
    } else if (times[index + 1] <= timeSeconds) {
      index += 1;
    }
  } else {
    index = raw.lastSpan;
    if (times[index] <= timeSeconds) {
      if (timeSeconds >= times[index + 1]) {
        if (index + 2 <= lastIndex && timeSeconds < times[index + 2]) {
          index += 1;
          raw.lastSpan = index;
        } else {
          let low = index + 1;
          let high = lastIndex - 1;
          while (low < high) {
            const middle = (low + high + 1) >>> 1;
            if (times[middle] <= timeSeconds) low = middle;
            else high = middle - 1;
          }
          index = low;
          raw.lastSpan = index;
        }
      }
    } else {
      let low = 0;
      let high = index - 1;
      while (low < high) {
        const middle = (low + high + 1) >>> 1;
        if (times[middle] <= timeSeconds) low = middle;
        else high = middle - 1;
      }
      index = low;
      raw.lastSpan = index;
    }
  }
  const spanStart = times[index];
  const spanSeconds = times[index + 1] - spanStart;
  cursor.index = index;
  cursor.spanSeconds = spanSeconds;
  cursor.u = (timeSeconds - spanStart) / spanSeconds;
}

/**
 * @internal Evaluates `raw` at `cursor` and writes directly to `Vector3` or
 * `Quaternion` fields without invoking `onChanged` (caller coalesces
 * `Transform.markDirty()`).
 */
export function applyRawSample(
  raw: RawTrackState,
  cursor: SpanCursor,
  out: unknown,
): void {
  const fast = raw.fastAdapter;
  const clamped = cursor.clamped;
  if (clamped !== 0) {
    const keyIndex = clamped < 0 ? 0 : raw.lastIndex;
    const packed = raw.packed;
    if (fast === 1) {
      const o = keyIndex * 3;
      const v = out as Vector3;
      v.x = packed[o];
      v.y = packed[o + 1];
      v.z = packed[o + 2];
    } else {
      const o = keyIndex * 4;
      const q = out as Quaternion;
      q.x = packed[o];
      q.y = packed[o + 1];
      q.z = packed[o + 2];
      q.w = packed[o + 3];
    }
    return;
  }

  const index = cursor.index;
  const mode = raw.mode;
  if (mode === 1) {
    const u = cursor.u;
    if (fast === 1) {
      const packed = raw.packed;
      const o = index * 3;
      const ax = packed[o];
      const ay = packed[o + 1];
      const az = packed[o + 2];
      const v = out as Vector3;
      v.x = ax + (packed[o + 3] - ax) * u;
      v.y = ay + (packed[o + 4] - ay) * u;
      v.z = az + (packed[o + 5] - az) * u;
      return;
    }
    const spans = raw.quatSpans;
    const o = index * 10;
    const halfTheta = spans[o + 8];
    let scaleFrom: number;
    let scaleTo: number;
    if (halfTheta === 0) {
      scaleFrom = 1 - u;
      scaleTo = u;
    } else {
      const invSin = spans[o + 9];
      scaleFrom = Math.sin((1 - u) * halfTheta) * invSin;
      scaleTo = Math.sin(u * halfTheta) * invSin;
    }
    const x = spans[o] * scaleFrom + spans[o + 4] * scaleTo;
    const y = spans[o + 1] * scaleFrom + spans[o + 5] * scaleTo;
    const z = spans[o + 2] * scaleFrom + spans[o + 6] * scaleTo;
    const w = spans[o + 3] * scaleFrom + spans[o + 7] * scaleTo;
    const lenSq = x * x + y * y + z * z + w * w;
    const q = out as Quaternion;
    if (lenSq > 0) {
      const invLen = 1 / Math.sqrt(lenSq);
      q.x = x * invLen;
      q.y = y * invLen;
      q.z = z * invLen;
      q.w = w * invLen;
    } else {
      q.x = 0;
      q.y = 0;
      q.z = 0;
      q.w = 1;
    }
    return;
  }

  if (mode === 0) {
    const packed = raw.packed;
    if (fast === 1) {
      const o = index * 3;
      const v = out as Vector3;
      v.x = packed[o];
      v.y = packed[o + 1];
      v.z = packed[o + 2];
    } else {
      const o = index * 4;
      const q = out as Quaternion;
      q.x = packed[o];
      q.y = packed[o + 1];
      q.z = packed[o + 2];
      q.w = packed[o + 3];
    }
    return;
  }

  // mode === 2 (cubic Vector3; quaternion cubic is rejected at construction).
  const u = cursor.u;
  const spanSeconds = cursor.spanSeconds;
  const uu = u * u;
  const uuu = uu * u;
  const h00 = 2 * uuu - 3 * uu + 1;
  const h10 = uuu - 2 * uu + u;
  const h01 = -2 * uuu + 3 * uu;
  const h11 = uuu - uu;
  const packed = raw.packed;
  const tangents = raw.cubicTangents;
  const o = index * 3;
  const t0 = index * 6;
  const t1 = t0 + 3;
  const v = out as Vector3;
  v.x =
    h00 * packed[o] +
    h10 * tangents[t0] * spanSeconds +
    h01 * packed[o + 3] +
    h11 * tangents[t1] * spanSeconds;
  v.y =
    h00 * packed[o + 1] +
    h10 * tangents[t0 + 1] * spanSeconds +
    h01 * packed[o + 4] +
    h11 * tangents[t1 + 1] * spanSeconds;
  v.z =
    h00 * packed[o + 2] +
    h10 * tangents[t0 + 2] * spanSeconds +
    h01 * packed[o + 5] +
    h11 * tangents[t1 + 2] * spanSeconds;
}

/** Single-transform fast plan (common prop/node clip case: 1–4 TRS fields). */
export interface SingleTransformFastPlan {
  readonly single: true;
  readonly grid: RawTrackState;
  readonly transform: Transform;
  readonly hook: () => void;
  readonly pos: RawTrackState | undefined;
  readonly rot: RawTrackState | undefined;
  readonly scale: RawTrackState | undefined;
  readonly pivot: RawTrackState | undefined;
  readonly posPacked: Float64Array | undefined;
  readonly rotSpans: Float64Array | undefined;
  readonly scalePacked: Float64Array | undefined;
  readonly pivotPacked: Float64Array | undefined;
  readonly allLinear: boolean;
  revoked: boolean;
}

/** Multi-transform fast plan (skeletal rigs: N bones × up to 4 TRS fields). */
export interface MultiTransformFastPlan {
  readonly single: false;
  readonly grid: RawTrackState;
  readonly transforms: readonly Transform[];
  readonly hooks: readonly (() => void)[];
  readonly posRaws: readonly (RawTrackState | undefined)[];
  readonly rotRaws: readonly (RawTrackState | undefined)[];
  readonly scaleRaws: readonly (RawTrackState | undefined)[];
  readonly pivotRaws: readonly (RawTrackState | undefined)[];
  readonly posPacked: readonly (Float64Array | undefined)[];
  readonly rotSpans: readonly (Float64Array | undefined)[];
  readonly scalePacked: readonly (Float64Array | undefined)[];
  readonly pivotPacked: readonly (Float64Array | undefined)[];
  readonly allLinear: boolean;
  revoked: boolean;
}

/** Compiled fast pose plan over one shared time grid. */
export type TransformFastPlan =
  | SingleTransformFastPlan
  | MultiTransformFastPlan;

/** Structural claim shape for fast-plan revocation wiring. */
export interface RevocableClaim {
  onRevoke?: () => void;
}

/** One channel candidate handed to {@link buildTransformFastPlan}. */
export interface FastPlanSlot {
  readonly transform: Transform | undefined;
  readonly hook: (() => void) | undefined;
  readonly key: string;
  readonly raw: RawTrackState | undefined;
  readonly claim: RevocableClaim;
}

/**
 * Compiles a flat, cache-compact TRS fast plan when every slot is a raw
 * `Transform` field (`position`/`rotation`/`scale`/`pivot`) sharing one
 * identical keyframe time grid, with no duplicate `(transform, key)` pairs.
 * Returns `undefined` when any slot requires the general path.
 */
export function buildTransformFastPlan(
  slots: readonly FastPlanSlot[],
  onRevokeOverride?: () => void,
): TransformFastPlan | undefined {
  const len = slots.length;
  if (len === 0) {
    return undefined;
  }
  const first = slots[0];
  if (
    first.transform === undefined ||
    first.hook === undefined ||
    first.raw === undefined
  ) {
    return undefined;
  }
  const grid = first.raw;
  const transforms: Transform[] = [];
  const hooks: (() => void)[] = [];
  const posRaws: (RawTrackState | undefined)[] = [];
  const rotRaws: (RawTrackState | undefined)[] = [];
  const scaleRaws: (RawTrackState | undefined)[] = [];
  const pivotRaws: (RawTrackState | undefined)[] = [];
  const indexByTransform = new Map<Transform, number>();
  let allLinear = true;

  for (let i = 0; i < len; i += 1) {
    const slot = slots[i];
    const tf = slot.transform;
    const hook = slot.hook;
    const raw = slot.raw;
    if (tf === undefined || hook === undefined || raw === undefined) {
      return undefined;
    }
    if (i > 0 && !trackTimesEqual(grid.times, raw.times)) {
      return undefined;
    }
    if (raw.mode !== 1) {
      allLinear = false;
    }
    let tfIdx = indexByTransform.get(tf);
    if (tfIdx === undefined) {
      tfIdx = transforms.length;
      indexByTransform.set(tf, tfIdx);
      transforms.push(tf);
      hooks.push(hook);
      posRaws.push(undefined);
      rotRaws.push(undefined);
      scaleRaws.push(undefined);
      pivotRaws.push(undefined);
    }
    switch (slot.key) {
      case "position":
        if (posRaws[tfIdx] !== undefined) return undefined;
        posRaws[tfIdx] = raw;
        break;
      case "rotation":
        if (rotRaws[tfIdx] !== undefined) return undefined;
        rotRaws[tfIdx] = raw;
        break;
      case "scale":
        if (scaleRaws[tfIdx] !== undefined) return undefined;
        scaleRaws[tfIdx] = raw;
        break;
      case "pivot":
        if (pivotRaws[tfIdx] !== undefined) return undefined;
        pivotRaws[tfIdx] = raw;
        break;
      default:
        return undefined;
    }
  }

  let plan: TransformFastPlan;
  if (transforms.length === 1) {
    const pos = posRaws[0];
    const rot = rotRaws[0];
    const scale = scaleRaws[0];
    const pivot = pivotRaws[0];
    plan = {
      single: true,
      grid,
      transform: transforms[0],
      hook: hooks[0],
      pos,
      rot,
      scale,
      pivot,
      posPacked: pos?.packed,
      rotSpans: rot?.quatSpans,
      scalePacked: scale?.packed,
      pivotPacked: pivot?.packed,
      allLinear,
      revoked: false,
    };
  } else {
    const count = transforms.length;
    const posPacked = new Array<Float64Array | undefined>(count);
    const rotSpans = new Array<Float64Array | undefined>(count);
    const scalePacked = new Array<Float64Array | undefined>(count);
    const pivotPacked = new Array<Float64Array | undefined>(count);
    for (let i = 0; i < count; i += 1) {
      posPacked[i] = posRaws[i]?.packed;
      rotSpans[i] = rotRaws[i]?.quatSpans;
      scalePacked[i] = scaleRaws[i]?.packed;
      pivotPacked[i] = pivotRaws[i]?.packed;
    }
    plan = {
      single: false,
      grid,
      transforms,
      hooks,
      posRaws,
      rotRaws,
      scaleRaws,
      pivotRaws,
      posPacked,
      rotSpans,
      scalePacked,
      pivotPacked,
      allLinear,
      revoked: false,
    };
  }
  const onRevoke =
    onRevokeOverride ??
    ((): void => {
      plan.revoked = true;
    });
  for (let i = 0; i < len; i += 1) {
    slots[i].claim.onRevoke = onRevoke;
  }
  return plan;
}

const planCursor: SpanCursor = { clamped: 0, index: 0, spanSeconds: 0, u: 0 };

/**
 * Evaluates a {@link SingleTransformFastPlan} at `local` seconds directly into
 * target `Transform` members with coalesced `markDirty()`.
 */
export function executeSingleTransformFastPlan(
  plan: SingleTransformFastPlan,
  local: number,
): boolean {
  const tf = plan.transform;
  const hook = plan.hook;
  const posPacked = plan.posPacked;
  const rotSpans = plan.rotSpans;
  const scalePacked = plan.scalePacked;
  const pivotPacked = plan.pivotPacked;

  if (
    (posPacked !== undefined && tf.position.onChanged !== hook) ||
    (rotSpans !== undefined && tf.rotation.onChanged !== hook) ||
    (scalePacked !== undefined && tf.scale.onChanged !== hook) ||
    (pivotPacked !== undefined && tf.pivot.onChanged !== hook)
  ) {
    return false;
  }

  const grid = plan.grid;
  const lastIndex = grid.lastIndex;
  const startTime = grid.startTime;
  let clamped = 0;
  let index = 0;
  let spanSeconds = 0;
  let u = 0;

  if (lastIndex === 0 || local <= startTime) {
    clamped = -1;
  } else if (local >= grid.endTime) {
    clamped = 1;
  } else {
    const times = grid.times;
    if (lastIndex === 1) {
      index = 0;
      const spanStart = times[0];
      spanSeconds = times[1] - spanStart;
      u = (local - spanStart) / spanSeconds;
    } else if (grid.uniformInvStep > 0) {
      index = ((local - startTime) * grid.uniformInvStep) | 0;
      if (index >= lastIndex) {
        index = lastIndex - 1;
      }
      if (times[index] > local) {
        index -= 1;
      } else if (times[index + 1] <= local) {
        index += 1;
      }
      const spanStart = times[index];
      spanSeconds = times[index + 1] - spanStart;
      u = (local - spanStart) / spanSeconds;
    } else {
      resolveRawSpan(grid, local, planCursor);
      clamped = planCursor.clamped;
      index = planCursor.index;
      spanSeconds = planCursor.spanSeconds;
      u = planCursor.u;
    }
  }

  if (plan.allLinear && clamped === 0) {
    const vOff = index * 3;
    if (posPacked !== undefined) {
      const ax = posPacked[vOff];
      const ay = posPacked[vOff + 1];
      const az = posPacked[vOff + 2];
      const v = tf.position;
      v.x = ax + (posPacked[vOff + 3] - ax) * u;
      v.y = ay + (posPacked[vOff + 4] - ay) * u;
      v.z = az + (posPacked[vOff + 5] - az) * u;
    }
    if (rotSpans !== undefined) {
      const qOff = index * 10;
      const oneMinusU = 1 - u;
      const halfTheta = rotSpans[qOff + 8];
      let scaleFrom: number;
      let scaleTo: number;
      if (halfTheta === 0) {
        scaleFrom = oneMinusU;
        scaleTo = u;
      } else {
        const invSin = rotSpans[qOff + 9];
        scaleFrom = Math.sin(oneMinusU * halfTheta) * invSin;
        scaleTo = Math.sin(u * halfTheta) * invSin;
      }
      const x = rotSpans[qOff] * scaleFrom + rotSpans[qOff + 4] * scaleTo;
      const y = rotSpans[qOff + 1] * scaleFrom + rotSpans[qOff + 5] * scaleTo;
      const z = rotSpans[qOff + 2] * scaleFrom + rotSpans[qOff + 6] * scaleTo;
      const w = rotSpans[qOff + 3] * scaleFrom + rotSpans[qOff + 7] * scaleTo;
      const lenSq = x * x + y * y + z * z + w * w;
      const q = tf.rotation;
      if (lenSq > 0) {
        const invLen = 1 / Math.sqrt(lenSq);
        q.x = x * invLen;
        q.y = y * invLen;
        q.z = z * invLen;
        q.w = w * invLen;
      } else {
        q.x = 0;
        q.y = 0;
        q.z = 0;
        q.w = 1;
      }
    }
    if (scalePacked !== undefined) {
      const ax = scalePacked[vOff];
      const ay = scalePacked[vOff + 1];
      const az = scalePacked[vOff + 2];
      const v = tf.scale;
      v.x = ax + (scalePacked[vOff + 3] - ax) * u;
      v.y = ay + (scalePacked[vOff + 4] - ay) * u;
      v.z = az + (scalePacked[vOff + 5] - az) * u;
    }
    if (pivotPacked !== undefined) {
      const ax = pivotPacked[vOff];
      const ay = pivotPacked[vOff + 1];
      const az = pivotPacked[vOff + 2];
      const v = tf.pivot;
      v.x = ax + (pivotPacked[vOff + 3] - ax) * u;
      v.y = ay + (pivotPacked[vOff + 4] - ay) * u;
      v.z = az + (pivotPacked[vOff + 5] - az) * u;
    }
  } else {
    planCursor.clamped = clamped;
    planCursor.index = index;
    planCursor.spanSeconds = spanSeconds;
    planCursor.u = u;
    if (plan.pos !== undefined) applyRawSample(plan.pos, planCursor, tf.position);
    if (plan.rot !== undefined) applyRawSample(plan.rot, planCursor, tf.rotation);
    if (plan.scale !== undefined) applyRawSample(plan.scale, planCursor, tf.scale);
    if (plan.pivot !== undefined) applyRawSample(plan.pivot, planCursor, tf.pivot);
  }

  beginOwnedTransformWrite();
  tf.markDirty();
  endOwnedTransformWrite();
  return true;
}

/**
 * Evaluates a {@link MultiTransformFastPlan} at `local` seconds directly into
 * target `Transform` members with coalesced `markDirty()`.
 */
export function executeMultiTransformFastPlan(
  plan: MultiTransformFastPlan,
  local: number,
): boolean {
  const grid = plan.grid;
  const lastIndex = grid.lastIndex;
  const startTime = grid.startTime;
  let clamped = 0;
  let index = 0;
  let spanSeconds = 0;
  let u = 0;

  if (lastIndex === 0 || local <= startTime) {
    clamped = -1;
  } else if (local >= grid.endTime) {
    clamped = 1;
  } else {
    const times = grid.times;
    if (lastIndex === 1) {
      index = 0;
      const spanStart = times[0];
      spanSeconds = times[1] - spanStart;
      u = (local - spanStart) / spanSeconds;
    } else if (grid.uniformInvStep > 0) {
      index = ((local - startTime) * grid.uniformInvStep) | 0;
      if (index >= lastIndex) {
        index = lastIndex - 1;
      }
      if (times[index] > local) {
        index -= 1;
      } else if (times[index + 1] <= local) {
        index += 1;
      }
      const spanStart = times[index];
      spanSeconds = times[index + 1] - spanStart;
      u = (local - spanStart) / spanSeconds;
    } else {
      resolveRawSpan(grid, local, planCursor);
      clamped = planCursor.clamped;
      index = planCursor.index;
      spanSeconds = planCursor.spanSeconds;
      u = planCursor.u;
    }
  }

  const transforms = plan.transforms;
  const hooks = plan.hooks;
  const count = transforms.length;

  beginOwnedTransformWrite();
  if (plan.allLinear && clamped === 0) {
    const posPackedArr = plan.posPacked;
    const rotSpansArr = plan.rotSpans;
    const scalePackedArr = plan.scalePacked;
    const pivotPackedArr = plan.pivotPacked;
    const vOff = index * 3;
    const qOff = index * 10;
    const oneMinusU = 1 - u;

    for (let i = 0; i < count; i += 1) {
      const tf = transforms[i];
      const hook = hooks[i];
      const posPacked = posPackedArr[i];
      const rotSpans = rotSpansArr[i];
      const scalePacked = scalePackedArr[i];
      const pivotPacked = pivotPackedArr[i];

      if (
        (posPacked !== undefined && tf.position.onChanged !== hook) ||
        (rotSpans !== undefined && tf.rotation.onChanged !== hook) ||
        (scalePacked !== undefined && tf.scale.onChanged !== hook) ||
        (pivotPacked !== undefined && tf.pivot.onChanged !== hook)
      ) {
        endOwnedTransformWrite();
        return false;
      }

      if (posPacked !== undefined) {
        const ax = posPacked[vOff];
        const ay = posPacked[vOff + 1];
        const az = posPacked[vOff + 2];
        const v = tf.position;
        v.x = ax + (posPacked[vOff + 3] - ax) * u;
        v.y = ay + (posPacked[vOff + 4] - ay) * u;
        v.z = az + (posPacked[vOff + 5] - az) * u;
      }
      if (rotSpans !== undefined) {
        const halfTheta = rotSpans[qOff + 8];
        let scaleFrom: number;
        let scaleTo: number;
        if (halfTheta === 0) {
          scaleFrom = oneMinusU;
          scaleTo = u;
        } else {
          const invSin = rotSpans[qOff + 9];
          scaleFrom = Math.sin(oneMinusU * halfTheta) * invSin;
          scaleTo = Math.sin(u * halfTheta) * invSin;
        }
        const x = rotSpans[qOff] * scaleFrom + rotSpans[qOff + 4] * scaleTo;
        const y = rotSpans[qOff + 1] * scaleFrom + rotSpans[qOff + 5] * scaleTo;
        const z = rotSpans[qOff + 2] * scaleFrom + rotSpans[qOff + 6] * scaleTo;
        const w = rotSpans[qOff + 3] * scaleFrom + rotSpans[qOff + 7] * scaleTo;
        const lenSq = x * x + y * y + z * z + w * w;
        const q = tf.rotation;
        if (lenSq > 0) {
          const invLen = 1 / Math.sqrt(lenSq);
          q.x = x * invLen;
          q.y = y * invLen;
          q.z = z * invLen;
          q.w = w * invLen;
        } else {
          q.x = 0;
          q.y = 0;
          q.z = 0;
          q.w = 1;
        }
      }
      if (scalePacked !== undefined) {
        const ax = scalePacked[vOff];
        const ay = scalePacked[vOff + 1];
        const az = scalePacked[vOff + 2];
        const v = tf.scale;
        v.x = ax + (scalePacked[vOff + 3] - ax) * u;
        v.y = ay + (scalePacked[vOff + 4] - ay) * u;
        v.z = az + (scalePacked[vOff + 5] - az) * u;
      }
      if (pivotPacked !== undefined) {
        const ax = pivotPacked[vOff];
        const ay = pivotPacked[vOff + 1];
        const az = pivotPacked[vOff + 2];
        const v = tf.pivot;
        v.x = ax + (pivotPacked[vOff + 3] - ax) * u;
        v.y = ay + (pivotPacked[vOff + 4] - ay) * u;
        v.z = az + (pivotPacked[vOff + 5] - az) * u;
      }
      tf.markDirty();
    }
  } else {
    const posRaws = plan.posRaws;
    const rotRaws = plan.rotRaws;
    const scaleRaws = plan.scaleRaws;
    const pivotRaws = plan.pivotRaws;
    planCursor.clamped = clamped;
    planCursor.index = index;
    planCursor.spanSeconds = spanSeconds;
    planCursor.u = u;
    for (let i = 0; i < count; i += 1) {
      const tf = transforms[i];
      const hook = hooks[i];
      const posRaw = posRaws[i];
      const rotRaw = rotRaws[i];
      const scaleRaw = scaleRaws[i];
      const pivotRaw = pivotRaws[i];

      if (
        (posRaw !== undefined && tf.position.onChanged !== hook) ||
        (rotRaw !== undefined && tf.rotation.onChanged !== hook) ||
        (scaleRaw !== undefined && tf.scale.onChanged !== hook) ||
        (pivotRaw !== undefined && tf.pivot.onChanged !== hook)
      ) {
        endOwnedTransformWrite();
        return false;
      }

      if (posRaw !== undefined) applyRawSample(posRaw, planCursor, tf.position);
      if (rotRaw !== undefined) applyRawSample(rotRaw, planCursor, tf.rotation);
      if (scaleRaw !== undefined) applyRawSample(scaleRaw, planCursor, tf.scale);
      if (pivotRaw !== undefined) applyRawSample(pivotRaw, planCursor, tf.pivot);
      tf.markDirty();
    }
  }
  endOwnedTransformWrite();
  return true;
}

/** Dispatches a {@link TransformFastPlan} to its single- or multi-transform executor. */
export function executeTransformFastPlan(
  plan: TransformFastPlan,
  local: number,
): boolean {
  return plan.single
    ? executeSingleTransformFastPlan(plan, local)
    : executeMultiTransformFastPlan(plan, local);
}

/**
 * How the components of one value kind are read out of a value and written back
 * into one — the extra capability `"cubic"` and `"hermite"` need and {@link
 * ValueAdapter} deliberately does not have.
 *
 * Implementations are stateless singletons, selected once per track by
 * {@link layoutFor}.
 */
export interface ComponentLayout {
  /** Number of scalar components in one value. */
  readonly size: number;
  /** Copies `value`'s components into `into` starting at `offset`. */
  read(this: void, value: unknown, into: Float64Array, offset: number): void;
  /**
   * Writes `size` components read from `from[offset…]` and returns the
   * effective value — the mutated `out` for reference kinds, the number itself
   * for `"number"`, mirroring {@link ValueAdapter.mutatesInPlace}.
   */
  write(from: Float64Array, offset: number, out: unknown): unknown;
}

/** Scalar layout: one component, returned by value (`out` is ignored). */
const numberLayout: ComponentLayout = {
  size: 1,
  read(value: unknown, into: Float64Array, offset: number): void {
    into[offset] = value as number;
  },
  write(from: Float64Array, offset: number): unknown {
    return from[offset];
  },
};

/** Vector2 layout over `x`, `y`. */
const vector2Layout: ComponentLayout = {
  size: 2,
  read(value: unknown, into: Float64Array, offset: number): void {
    const v = value as Vector2;
    into[offset] = v.x;
    into[offset + 1] = v.y;
  },
  write(from: Float64Array, offset: number, out: unknown): unknown {
    return (out as Vector2).set(from[offset], from[offset + 1]);
  },
};

/** Vector3 layout over `x`, `y`, `z`. */
const vector3Layout: ComponentLayout = {
  size: 3,
  read(value: unknown, into: Float64Array, offset: number): void {
    const v = value as Vector3;
    into[offset] = v.x;
    into[offset + 1] = v.y;
    into[offset + 2] = v.z;
  },
  write(from: Float64Array, offset: number, out: unknown): unknown {
    return (out as Vector3).set(
      from[offset],
      from[offset + 1],
      from[offset + 2],
    );
  },
};

/** Vector4 layout over `x`, `y`, `z`, `w`. */
const vector4Layout: ComponentLayout = {
  size: 4,
  read(value: unknown, into: Float64Array, offset: number): void {
    const v = value as Vector4;
    into[offset] = v.x;
    into[offset + 1] = v.y;
    into[offset + 2] = v.z;
    into[offset + 3] = v.w;
  },
  write(from: Float64Array, offset: number, out: unknown): unknown {
    return (out as Vector4).set(
      from[offset],
      from[offset + 1],
      from[offset + 2],
      from[offset + 3],
    );
  },
};

/** glTF Hermite rotations preserve the signs of authored keys and tangents. */
export const quaternionHermiteLayout: ComponentLayout = {
  size: 4,
  read: vector4Layout.read,
  /** Normalizes the four sampled rotation components before writing the output quaternion. */
  write(from, offset, out): Quaternion {
    const x = from[offset];
    const y = from[offset + 1];
    const z = from[offset + 2];
    const w = from[offset + 3];
    const length = Math.hypot(x, y, z, w);
    const q = out as Quaternion;
    return length === 0
      ? q.set(0, 0, 0, 1)
      : q.set(x / length, y / length, z / length, w / length);
  },
};

/**
 * Color layout over the RGBA 4-tuple (plan P4-2). No clamping anywhere — §60a
 * is a linear-light pipeline with extended range, and a cubic legitimately
 * overshoots (see {@link AnimationTrack} on overshoot).
 */
const colorLayout: ComponentLayout = {
  size: 4,
  read(value: unknown, into: Float64Array, offset: number): void {
    const c = value as ColorRGBA;
    into[offset] = c[0];
    into[offset + 1] = c[1];
    into[offset + 2] = c[2];
    into[offset + 3] = c[3];
  },
  write(from: Float64Array, offset: number, out: unknown): unknown {
    const c = out as ColorRGBA;
    c[0] = from[offset];
    c[1] = from[offset + 1];
    c[2] = from[offset + 2];
    c[3] = from[offset + 3];
    return c;
  },
};

/** The layout for `kind`, or `undefined` when the kind has no arithmetic. */
export function layoutFor(kind: ValueKind): ComponentLayout | undefined {
  switch (kind) {
    case "number":
      return numberLayout;
    case "vector2":
      return vector2Layout;
    case "vector3":
      return vector3Layout;
    case "vector4":
      return vector4Layout;
    case "color":
      return colorLayout;
    default:
      return undefined;
  }
}

/** Throws the §89 error used for every malformed track. */
function invalidTrack(
  message: string,
  context: Record<string, unknown>,
): never {
  throw new FourError("INVALID_APPLICATION_STATE", message, { context });
}

/** Construction inputs for {@link AnimationTrack}. */
export interface AnimationTrackOptions<T> {
  /**
   * Dot-separated property path relative to the mixer's target, resolved by the
   * mixer and never by the track (`"transform.position"`, `"opacity"`). Must be
   * non-empty; its *resolvability* is checked when it is bound, not here.
   */
  path: string;

  /**
   * Adapter for this track's value type — also the §17 track-type discriminant
   * (see the module header's table).
   */
  adapter: ValueAdapter<T>;

  /**
   * Keyframe times in **seconds**, clip-local, **strictly increasing** and
   * finite. At least one. Copied.
   */
  times: readonly number[];

  /**
   * Keyframe values, one per entry of {@link AnimationTrackOptions.times}. The
   * array is copied; the values themselves are held **by reference** and must
   * not be mutated afterwards.
   */
  values: readonly T[];

  /** Interpolation mode (§17). Defaults to `"linear"`. */
  interpolation?: InterpolationMode;

  /**
   * Incoming tangent per key, required by — and only used by — `"hermite"`.
   * Same length as `times`. Entry 0 is never read (no segment ends at the first
   * key) but is required so the arrays stay index-parallel. See {@link
   * AnimationTrackOptions.outTangents} for the units.
   */
  inTangents?: readonly T[];

  /**
   * Outgoing tangent per key, required by — and only used by — `"hermite"`.
   * Same length as `times`. The last entry is never read (no segment starts at
   * the last key).
   *
   * Tangents are **derivatives with respect to clip time**, i.e. value units
   * *per second*, matching the tangents `"cubic"` derives for itself. A segment
   * uses the left key's out tangent and the right key's in tangent.
   */
  outTangents?: readonly T[];
}

/**
 * A typed keyframe sequence over clip-local time (§17).
 *
 * ```ts
 * const track = new AnimationTrack({
 *   path: "transform.position",
 *   adapter: vector3Adapter,
 *   times: [0, 0.5, 1],                      // seconds (§7a)
 *   values: [new Vector3(0, 0, 0), new Vector3(0, 2, 0), new Vector3(0, 0, 0)],
 *   interpolation: "cubic",
 * });
 * track.sample(0.25, out);                   // → out, mutated
 * ```
 *
 * ## Sampling outside the key range
 *
 * **Clamped**, not extrapolated: below the first key the first value is
 * returned, at or above the last key the last one. This differs from §13's
 * trajectories, which extrapolate their closed forms, and the difference is
 * deliberate — a trajectory is a curve that happens to be parameterized by time,
 * while a clip track is authored content with a beginning and an end. Repeating,
 * ping-ponging, and holding past the end are the *player's* decisions (WP-4.6),
 * made by transforming the time it passes in; a track that extrapolated would
 * fight every one of them.
 *
 * Sampling time must be finite: nothing is validated on the sample path (it is
 * per-frame, per-track code), so a non-finite time propagates into the result
 * rather than throwing.
 *
 * ## Overshoot
 *
 * `"cubic"` and `"hermite"` can leave the interval spanned by their keyframes —
 * that is what makes them useful for anticipation and follow-through — and
 * nothing here clamps them back. A track whose values must stay in range uses
 * `"linear"` or `"step"`.
 *
 * @typeParam T The track's value type, matching its adapter.
 */
export class AnimationTrack<T> implements AnimationTrackLike {
  /** Property path, resolved by the mixer (see the module header). */
  readonly path: string;

  /** Adapter for this track's value type; also its §17 track type. */
  readonly adapter: ValueAdapter<T>;

  /** Interpolation mode (§17). */
  readonly interpolation: InterpolationMode;

  /** Keyframe times in seconds, strictly increasing. */
  readonly times: readonly number[];

  /** Keyframe values, index-parallel with {@link AnimationTrack.times}. */
  readonly values: readonly T[];

  /** Per-key incoming tangents; empty unless the mode is `"hermite"`. */
  readonly inTangents: readonly T[];

  /** Per-key outgoing tangents; empty unless the mode is `"hermite"`. */
  readonly outTangents: readonly T[];

  /** First keyframe time in seconds. */
  readonly startTime: number;

  /** Last keyframe time in seconds. */
  readonly endTime: number;

  /** Component layout for the cubic modes; a no-op stand-in otherwise. */
  readonly #layout: ComponentLayout;

  /**
   * Scratch for the cubic modes: five slots of `#layout.size` — the four
   * contributing values and the result — allocated once so sampling cannot.
   */
  /** Span hint for {@link AnimationTrack.#spanIndex}; always a valid span. */
  #lastSpan = 0;
  /** Unboxed keyframe times for fast span search. */
  readonly #times: Float64Array;
  /** Non-zero reciprocal step when interior keys lie within 0.9 of a uniform grid. */
  readonly #uniformInvStep: number;
  /** Integer interpolation mode: 0=step, 1=linear, 2=cubic, 3=hermite. */
  readonly #mode: number;
  /** Fast adapter tag: 1=vector3, 2=quaternion, 3=number, 0=generic. */
  readonly #fastAdapter: number;
  /** Flat packed keyframe scalars for built-in vector3/quaternion/number tracks. */
  readonly #packed: Float64Array;
  /** Precomputed quaternion slerp span constants: [ax,ay,az,aw, bx,by,bz,bw, halfTheta, invSin]. */
  readonly #quatSpans: Float64Array;
  /** Precomputed Catmull-Rom tangents; empty unless cubic. */
  readonly #cubicTangents: Float64Array;
  readonly #scratch: Float64Array;

  /**
   * @throws FourError `INVALID_APPLICATION_STATE` — empty path; no keyframes;
   * `values` not the same length as `times`; a non-finite or non-increasing
   * keyframe time; a cubic/Hermite mode on a value kind with no component
   * arithmetic; or missing/mismatched tangent arrays for `"hermite"`.
   */
  constructor(options: AnimationTrackOptions<T>) {
    const { path, adapter, times, values } = options;
    const interpolation = options.interpolation ?? "linear";

    if (path.length === 0) {
      invalidTrack("An animation track needs a non-empty property path.", {
        path,
      });
    }
    if (times.length === 0) {
      invalidTrack(`Animation track "${path}" needs at least one keyframe.`, {
        path,
      });
    }
    if (values.length !== times.length) {
      invalidTrack(
        `Animation track "${path}" has ${String(times.length)} keyframe times but ${String(values.length)} values.`,
        { path, times: times.length, values: values.length },
      );
    }
    for (let index = 0; index < times.length; index += 1) {
      const time = times[index];
      if (!Number.isFinite(time)) {
        invalidTrack(
          `Animation track "${path}" has a non-finite keyframe time at index ${String(index)}: ${String(time)}.`,
          { path, index, time },
        );
      }
      if (index > 0 && time <= times[index - 1]) {
        invalidTrack(
          `Animation track "${path}" keyframe times must be strictly increasing (§17); index ${String(index)} is ${String(time)} after ${String(times[index - 1])}.`,
          { path, index, time, previous: times[index - 1] },
        );
      }
    }

    const needsComponents =
      interpolation === "cubic" || interpolation === "hermite";
    const layout =
      interpolation === "hermite" && adapter.kind === "quaternion"
        ? quaternionHermiteLayout
        : needsComponents
          ? layoutFor(adapter.kind)
          : undefined;
    if (needsComponents && layout === undefined) {
      invalidTrack(
        `Animation track "${path}" cannot use "${interpolation}" interpolation with a "${adapter.kind}" value: this value kind does not support that interpolation mode. Use "step" or "linear".`,
        { path, interpolation, kind: adapter.kind },
      );
    }

    let inTangents: readonly T[] = NO_TANGENTS;
    let outTangents: readonly T[] = NO_TANGENTS;
    if (interpolation === "hermite") {
      const givenIn = options.inTangents;
      const givenOut = options.outTangents;
      if (givenIn === undefined || givenOut === undefined) {
        invalidTrack(
          `Animation track "${path}" uses "hermite" interpolation, which requires both inTangents and outTangents.`,
          { path },
        );
      }
      if (givenIn.length !== times.length || givenOut.length !== times.length) {
        invalidTrack(
          `Animation track "${path}" needs one in and one out tangent per keyframe: ${String(times.length)} times, ${String(givenIn.length)} in, ${String(givenOut.length)} out.`,
          {
            path,
            times: times.length,
            inTangents: givenIn.length,
            outTangents: givenOut.length,
          },
        );
      }
      inTangents = [...givenIn];
      outTangents = [...givenOut];
    }

    this.path = path;
    this.adapter = adapter;
    this.interpolation = interpolation;
    this.times = [...times];
    const timesArray = Float64Array.from(times);
    this.#times = timesArray;
    const lastIndex = times.length - 1;
    let uniformInvStep = 0;
    if (lastIndex >= 2) {
      const span = times[lastIndex] - times[0];
      if (span > 0) {
        const invStep = lastIndex / span;
        let nearlyUniform = true;
        for (let i = 1; i < lastIndex; i += 1) {
          if (Math.abs((times[i] - times[0]) * invStep - i) >= 0.9) {
            nearlyUniform = false;
            break;
          }
        }
        if (nearlyUniform) {
          uniformInvStep = invStep;
        }
      }
    }
    this.#uniformInvStep = uniformInvStep;

    const mode =
      interpolation === "linear"
        ? 1
        : interpolation === "step"
          ? 0
          : interpolation === "cubic"
            ? 2
            : 3;
    this.#mode = mode;
    const fastAdapter =
      (adapter as unknown) === vector3Adapter
        ? 1
        : (adapter as unknown) === quaternionAdapter
          ? 2
          : (adapter as unknown) === numberAdapter
            ? 3
            : 0;
    this.#fastAdapter = fastAdapter;
    this.values = [...values];
    this.inTangents = inTangents;
    this.outTangents = outTangents;
    this.startTime = times[0];
    this.endTime = times[lastIndex];
    this.#layout = layout ?? numberLayout;
    this.#scratch =
      layout === undefined ? NO_SCRATCH : new Float64Array(layout.size * 5);

    let packed = NO_SCRATCH;
    let quatSpans = NO_SCRATCH;
    if (fastAdapter === 1) {
      packed = new Float64Array(values.length * 3);
      for (let i = 0; i < values.length; i += 1) {
        const v = values[i] as unknown as Vector3;
        const o = i * 3;
        packed[o] = v.x;
        packed[o + 1] = v.y;
        packed[o + 2] = v.z;
      }
    } else if (fastAdapter === 2) {
      packed = new Float64Array(values.length * 4);
      for (let i = 0; i < values.length; i += 1) {
        const q = values[i] as unknown as Quaternion;
        const o = i * 4;
        packed[o] = q.x;
        packed[o + 1] = q.y;
        packed[o + 2] = q.z;
        packed[o + 3] = q.w;
      }
      if (mode === 1 && lastIndex > 0) {
        quatSpans = new Float64Array(lastIndex * 10);
        for (let i = 0; i < lastIndex; i += 1) {
          const ao = i * 4;
          const ax = packed[ao],
            ay = packed[ao + 1],
            az = packed[ao + 2],
            aw = packed[ao + 3];
          let bx = packed[ao + 4],
            by = packed[ao + 5],
            bz = packed[ao + 6],
            bw = packed[ao + 7];
          let cosHalfTheta = ax * bx + ay * by + az * bz + aw * bw;
          if (cosHalfTheta < 0) {
            bx = -bx;
            by = -by;
            bz = -bz;
            bw = -bw;
            cosHalfTheta = -cosHalfTheta;
          }
          let halfTheta: number;
          let invSin: number;
          if (cosHalfTheta > SLERP_LINEAR_THRESHOLD) {
            halfTheta = 0;
            invSin = 0;
          } else {
            halfTheta = Math.acos(cosHalfTheta);
            invSin = 1 / Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
          }
          const so = i * 10;
          quatSpans[so] = ax;
          quatSpans[so + 1] = ay;
          quatSpans[so + 2] = az;
          quatSpans[so + 3] = aw;
          quatSpans[so + 4] = bx;
          quatSpans[so + 5] = by;
          quatSpans[so + 6] = bz;
          quatSpans[so + 7] = bw;
          quatSpans[so + 8] = halfTheta;
          quatSpans[so + 9] = invSin;
        }
      }
    } else if (fastAdapter === 3) {
      packed = new Float64Array(values.length);
      for (let i = 0; i < values.length; i += 1) {
        packed[i] = values[i] as unknown as number;
      }
    }
    this.#packed = packed;
    this.#quatSpans = quatSpans;

    const cubicTangents =
      interpolation === "cubic" && layout !== undefined
        ? this.#buildCubicTangents(layout)
        : NO_SCRATCH;
    this.#cubicTangents = cubicTangents;

    if ((fastAdapter === 1 || fastAdapter === 2) && mode !== 3) {
      rawTrackStates.set(this, {
        times: timesArray,
        packed,
        quatSpans,
        cubicTangents,
        mode,
        fastAdapter,
        startTime: times[0],
        endTime: times[lastIndex],
        lastIndex,
        uniformInvStep,
        lastSpan: 0,
      });
    }
  }

  /** Makes an independent track with copied values and tangents, optionally targeting another property path. */
  clone(path = this.path): AnimationTrack<T> {
    return this.#copyKeys(path, 0, this.times.length, 1, 0);
  }

  /** Scales key times by a positive factor, then offsets them in seconds, preserving the sampled curve. */
  retime(scale: number, offset = 0): AnimationTrack<T> {
    if (!(scale > 0) || !Number.isFinite(scale) || !Number.isFinite(offset))
      invalidTrack(
        "Track retiming requires a finite positive scale and finite offset.",
        { scale, offset },
      );
    return this.#copyKeys(this.path, 0, this.times.length, scale, offset);
  }

  /** Copies keys in an inclusive interval, retaining the preceding key or first endpoint when empty. */
  trim(start: number, end: number): AnimationTrack<T> {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end)
      invalidTrack("Track trim requires finite ordered bounds.", {
        start,
        end,
      });
    let from = 0,
      to = this.times.length;
    while (from < to && this.times[from] < start) from++;
    while (to > 0 && this.times[to - 1] > end) to--;
    if (from >= to) {
      to = Math.max(1, to);
      from = to - 1;
    }
    return this.#copyKeys(this.path, from, to, 1, 0);
  }
  #copyKeys(
    path: string,
    from: number,
    to: number,
    scale: number,
    offset: number,
  ): AnimationTrack<T> {
    // Unlike quaternion samples, four-component derivatives must keep their magnitude.
    const layout =
      this.adapter.kind === "quaternion" ? vector4Layout : this.#layout;
    const scratch =
      scale !== 1 && this.interpolation === "hermite"
        ? new Float64Array(layout.size)
        : NO_SCRATCH;
    const copyTangent = (value: T): T => {
      const copy = this.adapter.clone(value);
      if (scratch.length === 0) return copy;
      layout.read(value, scratch, 0);
      for (let i = 0; i < scratch.length; i++) scratch[i] /= scale;
      return layout.write(scratch, 0, copy) as T;
    };
    return new AnimationTrack({
      path,
      adapter: this.adapter,
      interpolation: this.interpolation,
      times: this.times.slice(from, to).map((time) => time * scale + offset),
      values: this.values
        .slice(from, to)
        .map((value) => this.adapter.clone(value)),
      inTangents: this.inTangents.slice(from, to).map(copyTangent),
      outTangents: this.outTangents.slice(from, to).map(copyTangent),
    });
  }

  /**
   * Catmull-Rom tangents (per second) for every span, laid out
   * `[(span * 2 + end) * size + component]` (`end` 0 = start tangent, 1 = end
   * tangent). Stored per span, not per key, because the start tangent of span
   * `k` and the end tangent of span `k - 1` are algebraically equal but are
   * evaluated in different operation orders; per-span storage keeps samples
   * bit-identical to the original per-sample arithmetic.
   */
  #buildCubicTangents(layout: ComponentLayout): Float64Array {
    const { times, values } = this;
    const size = layout.size;
    const spans = times.length - 1;
    const tangents = new Float64Array(Math.max(spans, 0) * 2 * size);
    const read = new Float64Array(size * 4);
    const [previousSlot, startSlot, endSlot, nextSlot] = [
      0,
      size,
      size * 2,
      size * 3,
    ];
    for (let index = 0; index < spans; index += 1) {
      const hasPrevious = index > 0;
      const hasNext = index + 2 < times.length;
      layout.read(values[index], read, startSlot);
      layout.read(values[index + 1], read, endSlot);
      if (hasPrevious) {
        layout.read(values[index - 1], read, previousSlot);
      }
      if (hasNext) {
        layout.read(values[index + 2], read, nextSlot);
      }
      const startTime = times[index];
      const endTime = times[index + 1];
      const spanSeconds = endTime - startTime;
      const previousTime = hasPrevious ? times[index - 1] : startTime;
      const nextTime = hasNext ? times[index + 2] : endTime;
      for (let component = 0; component < size; component += 1) {
        const start = read[startSlot + component];
        const end = read[endSlot + component];
        const secant = (end - start) / spanSeconds;
        let startTangent = secant;
        if (hasPrevious) {
          const previous = read[previousSlot + component];
          startTangent =
            (start - previous) / (startTime - previousTime) -
            (end - previous) / (endTime - previousTime) +
            secant;
        }
        let endTangent = secant;
        if (hasNext) {
          const next = read[nextSlot + component];
          endTangent =
            secant -
            (next - start) / (nextTime - startTime) +
            (next - end) / (nextTime - endTime);
        }
        tangents[index * 2 * size + component] = startTangent;
        tangents[(index * 2 + 1) * size + component] = endTangent;
      }
    }
    return tangents;
  }

  /** Number of keyframes; always at least one. */
  get keyframeCount(): number {
    return this.times.length;
  }

  /**
   * Evaluates the track at `timeSeconds` (clip-local) and returns the effective
   * value: the mutated `out` for in-place value kinds, the computed value
   * itself for `number`, `boolean`, and discrete kinds. **Callers must use the
   * return value** — the same split as {@link ValueAdapter.lerp}, for the same
   * reason (a primitive has no storage to write through).
   *
   * Pure and allocation-free. `out` must not alias a keyframe value.
   */
  sample(timeSeconds: number, out: T): T {
    const times = this.#times;
    const lastIndex = times.length - 1;
    const startTime = this.startTime;

    if (
      lastIndex === 0 ||
      timeSeconds <= startTime ||
      timeSeconds >= this.endTime
    ) {
      const keyIndex = timeSeconds <= startTime ? 0 : lastIndex;
      if (this.#mode === 3 && this.#layout === quaternionHermiteLayout) {
        this.#layout.read(this.values[keyIndex], this.#scratch, 0);
        return this.#layout.write(this.#scratch, 0, out) as T;
      }
      const fast = this.#fastAdapter;
      if (fast === 1) {
        const packed = this.#packed;
        const o = keyIndex * 3;
        return (out as unknown as Vector3).set(
          packed[o],
          packed[o + 1],
          packed[o + 2],
        ) as unknown as T;
      }
      if (fast === 2) {
        const packed = this.#packed;
        const o = keyIndex * 4;
        return (out as unknown as Quaternion).set(
          packed[o],
          packed[o + 1],
          packed[o + 2],
          packed[o + 3],
        ) as unknown as T;
      }
      if (fast === 3) {
        return this.#packed[keyIndex] as unknown as T;
      }
      return this.adapter.copy(this.values[keyIndex], out);
    }

    // O(1) direct span index for uniform/nearly-uniform grids; otherwise
    // temporally-coherent hint + binary search over unboxed Float64Array.
    let index: number;
    if (lastIndex === 1) {
      index = 0;
    } else if (this.#uniformInvStep > 0) {
      index = ((timeSeconds - startTime) * this.#uniformInvStep) | 0;
      if (index >= lastIndex) {
        index = lastIndex - 1;
      }
      if (times[index] > timeSeconds) {
        index -= 1;
      } else if (times[index + 1] <= timeSeconds) {
        index += 1;
      }
    } else {
      index = this.#lastSpan;
      if (times[index] <= timeSeconds) {
        if (timeSeconds >= times[index + 1]) {
          if (index + 2 <= lastIndex && timeSeconds < times[index + 2]) {
            index += 1;
            this.#lastSpan = index;
          } else {
            let low = index + 1;
            let high = lastIndex - 1;
            while (low < high) {
              const middle = (low + high + 1) >>> 1;
              if (times[middle] <= timeSeconds) low = middle;
              else high = middle - 1;
            }
            index = low;
            this.#lastSpan = index;
          }
        }
      } else {
        let low = 0;
        let high = index - 1;
        while (low < high) {
          const middle = (low + high + 1) >>> 1;
          if (times[middle] <= timeSeconds) low = middle;
          else high = middle - 1;
        }
        index = low;
        this.#lastSpan = index;
      }
    }

    const spanStart = times[index];
    const spanSeconds = times[index + 1] - spanStart;
    const u = (timeSeconds - spanStart) / spanSeconds;

    const mode = this.#mode;
    const fast = this.#fastAdapter;
    if (mode === 1) {
      if (fast === 1) {
        const packed = this.#packed;
        const o = index * 3;
        const ax = packed[o];
        const ay = packed[o + 1];
        const az = packed[o + 2];
        return (out as unknown as Vector3).set(
          ax + (packed[o + 3] - ax) * u,
          ay + (packed[o + 4] - ay) * u,
          az + (packed[o + 5] - az) * u,
        ) as unknown as T;
      }
      if (fast === 2) {
        const spans = this.#quatSpans;
        const o = index * 10;
        const halfTheta = spans[o + 8];
        let scaleFrom: number;
        let scaleTo: number;
        if (halfTheta === 0) {
          scaleFrom = 1 - u;
          scaleTo = u;
        } else {
          const invSin = spans[o + 9];
          scaleFrom = Math.sin((1 - u) * halfTheta) * invSin;
          scaleTo = Math.sin(u * halfTheta) * invSin;
        }
        const x = spans[o] * scaleFrom + spans[o + 4] * scaleTo;
        const y = spans[o + 1] * scaleFrom + spans[o + 5] * scaleTo;
        const z = spans[o + 2] * scaleFrom + spans[o + 6] * scaleTo;
        const w = spans[o + 3] * scaleFrom + spans[o + 7] * scaleTo;
        const lenSq = x * x + y * y + z * z + w * w;
        const q = out as unknown as Quaternion;
        if (lenSq > 0) {
          const invLen = 1 / Math.sqrt(lenSq);
          return q.set(
            x * invLen,
            y * invLen,
            z * invLen,
            w * invLen,
          ) as unknown as T;
        }
        return q.set(0, 0, 0, 1) as unknown as T;
      }
      if (fast === 3) {
        const packed = this.#packed;
        const a = packed[index];
        return (a + (packed[index + 1] - a) * u) as unknown as T;
      }
      return this.adapter.lerp(
        this.values[index],
        this.values[index + 1],
        u,
        out,
      );
    }
    if (mode === 0) {
      if (fast === 1) {
        const packed = this.#packed;
        const o = index * 3;
        return (out as unknown as Vector3).set(
          packed[o],
          packed[o + 1],
          packed[o + 2],
        ) as unknown as T;
      }
      if (fast === 2) {
        const packed = this.#packed;
        const o = index * 4;
        return (out as unknown as Quaternion).set(
          packed[o],
          packed[o + 1],
          packed[o + 2],
          packed[o + 3],
        ) as unknown as T;
      }
      if (fast === 3) {
        return this.#packed[index] as unknown as T;
      }
      return this.adapter.copy(this.values[index], out);
    }
    if (mode === 2) {
      if (fast === 1) {
        const uu = u * u;
        const uuu = uu * u;
        const h00 = 2 * uuu - 3 * uu + 1;
        const h10 = uuu - 2 * uu + u;
        const h01 = -2 * uuu + 3 * uu;
        const h11 = uuu - uu;
        const packed = this.#packed;
        const tangents = this.#cubicTangents;
        const o = index * 3;
        const t0 = index * 6;
        const t1 = t0 + 3;
        return (out as unknown as Vector3).set(
          h00 * packed[o] +
            h10 * tangents[t0] * spanSeconds +
            h01 * packed[o + 3] +
            h11 * tangents[t1] * spanSeconds,
          h00 * packed[o + 1] +
            h10 * tangents[t0 + 1] * spanSeconds +
            h01 * packed[o + 4] +
            h11 * tangents[t1 + 1] * spanSeconds,
          h00 * packed[o + 2] +
            h10 * tangents[t0 + 2] * spanSeconds +
            h01 * packed[o + 5] +
            h11 * tangents[t1 + 2] * spanSeconds,
        ) as unknown as T;
      }
      if (fast === 3) {
        const uu = u * u;
        const uuu = uu * u;
        const h00 = 2 * uuu - 3 * uu + 1;
        const h10 = uuu - 2 * uu + u;
        const h01 = -2 * uuu + 3 * uu;
        const h11 = uuu - uu;
        const packed = this.#packed;
        const tangents = this.#cubicTangents;
        const t0 = index * 2;
        return (h00 * packed[index] +
          h10 * tangents[t0] * spanSeconds +
          h01 * packed[index + 1] +
          h11 * tangents[t0 + 1] * spanSeconds) as unknown as T;
      }
      return this.#sampleCubic(index, u, spanSeconds, out);
    }
    return this.#sampleHermite(index, u, spanSeconds, out);
  }

  /**
   * Catmull-Rom evaluation of span `index` at local parameter `u`.
   *
   * The tangent at a key is the **non-uniform Catmull-Rom finite difference**
   * used by `@fourjs/motion`'s `CatmullRomTrajectory` (§13), with keyframe times
   * standing in for its knots:
   *
   * ```text
   * d(pᵢ) = (pᵢ − pᵢ₋₁)/(tᵢ − tᵢ₋₁) − (pᵢ₊₁ − pᵢ₋₁)/(tᵢ₊₁ − tᵢ₋₁)
   *       + (pᵢ₊₁ − pᵢ)/(tᵢ₊₁ − tᵢ)
   * ```
   *
   * At the two ends the tangent is the **one-sided secant** of the adjacent
   * span. That is not a second convention: the trajectory gets its end
   * behaviour from a reflected virtual point `2·p₀ − p₁`, and substituting that
   * reflection into the formula above collapses it *exactly* to the one-sided
   * secant (the reflected knot spacing equals the first span's, and the three
   * terms cancel to `(p₁ − p₀)/(t₁ − t₀)`). Writing the secant directly avoids
   * inventing a virtual keyframe *time*, which a track — unlike a spline through
   * points — would have to make up.
   *
   * The tangents are then scaled by the span length to become Hermite tangents
   * in `u`, `mᵢ = d(pᵢ)·(tᵢ₊₁ − tᵢ)`, and mixed with the same Hermite basis the
   * trajectory uses:
   *
   * ```text
   * h₀₀ = 2u³ − 3u² + 1   h₁₀ = u³ − 2u² + u
   * h₀₁ = −2u³ + 3u²      h₁₁ = u³ − u²
   * ```
   *
   * With two keyframes both tangents are the same secant and the result is the
   * straight line between them, matching the trajectory's two-point case.
   */
  #sampleCubic(index: number, u: number, spanSeconds: number, out: T): T {
    const values = this.values;
    const layout = this.#layout;
    const scratch = this.#scratch;
    const size = layout.size;
    const startSlot = size;
    const endSlot = size * 2;
    const resultSlot = size * 4;

    layout.read(values[index], scratch, startSlot);
    layout.read(values[index + 1], scratch, endSlot);
    const tangents = this.#cubicTangents;

    const uu = u * u;
    const uuu = uu * u;
    const h00 = 2 * uuu - 3 * uu + 1;
    const h10 = uuu - 2 * uu + u;
    const h01 = -2 * uuu + 3 * uu;
    const h11 = uuu - uu;

    for (let component = 0; component < size; component += 1) {
      const start = scratch[startSlot + component];
      const end = scratch[endSlot + component];
      const startTangent = tangents[index * 2 * size + component];
      const endTangent = tangents[(index * 2 + 1) * size + component];

      scratch[resultSlot + component] =
        h00 * start +
        h10 * startTangent * spanSeconds +
        h01 * end +
        h11 * endTangent * spanSeconds;
    }

    return layout.write(scratch, resultSlot, out) as T;
  }

  /**
   * Hermite evaluation of span `index` at local parameter `u`, using the left
   * key's out tangent and the right key's in tangent.
   *
   * Same basis as {@link AnimationTrack.#sampleCubic}; the only difference is
   * where the tangents come from. Authored tangents are per *second*, so they
   * are scaled by the span length exactly like the derived ones — which means a
   * Hermite track whose tangents are the Catmull-Rom finite differences
   * reproduces the cubic track keyframe for keyframe.
   */
  #sampleHermite(index: number, u: number, spanSeconds: number, out: T): T {
    const layout = this.#layout;
    const scratch = this.#scratch;
    const size = layout.size;
    const startSlot = 0;
    const startTangentSlot = size;
    const endSlot = size * 2;
    const endTangentSlot = size * 3;
    const resultSlot = size * 4;

    layout.read(this.values[index], scratch, startSlot);
    layout.read(this.outTangents[index], scratch, startTangentSlot);
    layout.read(this.values[index + 1], scratch, endSlot);
    layout.read(this.inTangents[index + 1], scratch, endTangentSlot);

    const uu = u * u;
    const uuu = uu * u;
    const h00 = 2 * uuu - 3 * uu + 1;
    const h10 = uuu - 2 * uu + u;
    const h01 = -2 * uuu + 3 * uu;
    const h11 = uuu - uu;

    for (let component = 0; component < size; component += 1) {
      scratch[resultSlot + component] =
        h00 * scratch[startSlot + component] +
        h10 * scratch[startTangentSlot + component] * spanSeconds +
        h01 * scratch[endSlot + component] +
        h11 * scratch[endTangentSlot + component] * spanSeconds;
    }

    return layout.write(scratch, resultSlot, out) as T;
  }
}

/**
 * A track with its value type erased — what {@link AnimationClip} stores and
 * what the mixer consumes.
 *
 * A clip's tracks are heterogeneous (a position track next to a color track
 * next to a Boolean track), so the array element type cannot name one `T`. This
 * interface is the honest erasure: every `AnimationTrack<T>` satisfies it, and
 * a consumer holding one works through {@link AnimationTrackLike.adapter} —
 * whose {@link ValueAdapter.mutatesInPlace} tells it how to treat the value —
 * exactly as `PropertyBinding` does.
 */
export interface AnimationTrackLike {
  /** Copies authored key data when the sampler supports independent cloning. */
  clone?(path?: string): AnimationTrackLike;
  /** Copies the keys within an inclusive interval when the sampler has authored key data. */
  trim?(start: number, end: number): AnimationTrackLike;
  /** Copies keys on a scaled and shifted timeline when supported. */
  retime?(scale: number, offset?: number): AnimationTrackLike;

  /** Property path, resolved by the mixer. */
  readonly path: string;
  /** Adapter for the erased value type. */
  readonly adapter: ValueAdapter<unknown>;
  /** Interpolation mode (§17). */
  readonly interpolation: InterpolationMode | "bezier";
  /** Keyframe times in seconds, strictly increasing. */
  readonly times: readonly number[];
  /** Keyframe values. */
  readonly values: readonly unknown[];
  /** First keyframe time in seconds. */
  readonly startTime: number;
  /** Last keyframe time in seconds. */
  readonly endTime: number;
  /** Number of keyframes. */
  readonly keyframeCount: number;
  /** See {@link AnimationTrack.sample}: returns the effective value. */
  sample(timeSeconds: number, out: unknown): unknown;
}
