/**
 * 3D transform inspector widget for `@fourjs/ui`: edits position, rotation
 * (synchronized intrinsic XYZ Euler angles and normalized quaternion), and
 * scale (with optional uniform-scale lock and per-channel snapping), and
 * binds directly to `@fourjs/scene` {@link Node} transforms.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { SceneKeyEvent } from "@fourjs/input";
import { Quaternion, type Vector2 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import { requireFinite } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Editable transform channel in {@link TransformInspectorWidget}. */
export type TransformChannel = "position" | "rotation" | "scale";

/** Coordinate axis identifier for {@link TransformInspectorWidget}. */
export type TransformInspectorAxis = "x" | "y" | "z";

/** Angle display unit for Euler rotation fields. */
export type TransformRotationUnit = "degrees" | "radians";

/** Active rotation editing representation. */
export type TransformRotationMode = "euler" | "quaternion";

/** Coordinate space toggle for {@link TransformInspectorWidget} edits. */
export type TransformInspectorSpace = "local" | "world";

/** Immutable 3-component vector tuple. */
export type Vec3Tuple = readonly [number, number, number];

/** Immutable 4-component quaternion tuple `[x, y, z, w]`. */
export type QuatTuple = readonly [number, number, number, number];

/** Serializable snapshot of {@link TransformInspectorWidget} state. */
export interface TransformInspectorSnapshot {
  readonly position: Vec3Tuple;
  readonly rotationEulerRad: Vec3Tuple;
  readonly quaternion: QuatTuple;
  readonly scale: Vec3Tuple;
  readonly rotationUnit: TransformRotationUnit;
  readonly rotationMode: TransformRotationMode;
  readonly space: TransformInspectorSpace;
  readonly uniformScale: boolean;
}

/** Event payload emitted when a transform value or inspector setting changes. */
export interface TransformInspectorChangeEvent {
  readonly widget: TransformInspectorWidget;
  readonly channel: TransformChannel | "settings" | "all";
  readonly snapshot: TransformInspectorSnapshot;
}

/** Configuration options for {@link TransformInspectorWidget}. */
export interface TransformInspectorOptions extends UIWidgetOptions {
  readonly position?: Vec3Tuple;
  readonly rotationEuler?: Vec3Tuple;
  readonly scale?: Vec3Tuple;
  readonly rotationUnit?: TransformRotationUnit;
  readonly rotationMode?: TransformRotationMode;
  readonly space?: TransformInspectorSpace;
  readonly uniformScale?: boolean;
  readonly positionSnap?: number;
  readonly rotationSnap?: number;
  readonly scaleSnap?: number;
  readonly onChange?: (event: TransformInspectorChangeEvent) => void;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function axisIndex(axis: TransformInspectorAxis): 0 | 1 | 2 {
  return axis === "x" ? 0 : axis === "y" ? 1 : 2;
}

function snapValue(value: number, step: number): number {
  if (step <= 0) return value;
  return Math.round(value / step) * step;
}

function eulerXYZToQuat(
  x: number,
  y: number,
  z: number,
): [number, number, number, number] {
  const c1 = Math.cos(x * 0.5);
  const s1 = Math.sin(x * 0.5);
  const c2 = Math.cos(y * 0.5);
  const s2 = Math.sin(y * 0.5);
  const c3 = Math.cos(z * 0.5);
  const s3 = Math.sin(z * 0.5);
  const qx = s1 * c2 * c3 + c1 * s2 * s3;
  const qy = c1 * s2 * c3 - s1 * c2 * s3;
  const qz = c1 * c2 * s3 + s1 * s2 * c3;
  const qw = c1 * c2 * c3 - s1 * s2 * s3;
  const q = new Quaternion(qx, qy, qz, qw);
  q.normalize();
  return [q.x, q.y, q.z, q.w];
}

function quatToEulerXYZ(
  x: number,
  y: number,
  z: number,
  w: number,
): [number, number, number] {
  // Intrinsic XYZ rotation matrix elements from unit quaternion
  const r02 = 2 * (x * z + w * y);
  const clamped = Math.max(-1, Math.min(1, r02));
  const ey = Math.asin(clamped);
  let ex: number;
  let ez: number;
  if (Math.abs(clamped) < 0.999999) {
    ex = Math.atan2(-2 * (y * z - w * x), 1 - 2 * (x * x + y * y));
    ez = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (y * y + z * z));
  } else {
    ex = Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + z * z));
    ez = 0;
  }
  return [ex, ey, ez];
}

/**
 * Retained-mode 3D transform inspector widget exposing position, Euler &
 * quaternion rotation, and uniform/non-uniform scale controls.
 */
export class TransformInspectorWidget extends UIWidget {
  #position: [number, number, number] = [0, 0, 0];
  #eulerRad: [number, number, number] = [0, 0, 0];
  #quat: [number, number, number, number] = [0, 0, 0, 1];
  #scale: [number, number, number] = [1, 1, 1];
  #rotationUnit: TransformRotationUnit;
  #rotationMode: TransformRotationMode;
  #space: TransformInspectorSpace;
  #uniformScale: boolean;
  #positionSnap: number;
  #rotationSnap: number;
  #scaleSnap: number;
  #focusedChannel: TransformChannel = "position";
  #focusedAxis: TransformInspectorAxis = "x";
  readonly #listeners = new Set<
    (event: TransformInspectorChangeEvent) => void
  >();

  constructor(options: TransformInspectorOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Transform Inspector",
      },
    });
    this.#rotationUnit = options.rotationUnit ?? "degrees";
    this.#rotationMode = options.rotationMode ?? "euler";
    this.#space = options.space ?? "local";
    this.#uniformScale = options.uniformScale ?? false;
    this.#positionSnap = Math.max(
      0,
      requireFinite(
        "TransformInspectorWidget",
        "positionSnap",
        options.positionSnap ?? 0,
      ),
    );
    this.#rotationSnap = Math.max(
      0,
      requireFinite(
        "TransformInspectorWidget",
        "rotationSnap",
        options.rotationSnap ?? 0,
      ),
    );
    this.#scaleSnap = Math.max(
      0,
      requireFinite(
        "TransformInspectorWidget",
        "scaleSnap",
        options.scaleSnap ?? 0,
      ),
    );

    if (options.position) {
      this.#position = [
        requireFinite(
          "TransformInspectorWidget",
          "position.x",
          options.position[0],
        ),
        requireFinite(
          "TransformInspectorWidget",
          "position.y",
          options.position[1],
        ),
        requireFinite(
          "TransformInspectorWidget",
          "position.z",
          options.position[2],
        ),
      ];
    }
    if (options.rotationEuler) {
      const factor = this.#rotationUnit === "degrees" ? DEG_TO_RAD : 1;
      this.#eulerRad = [
        requireFinite(
          "TransformInspectorWidget",
          "rotation.x",
          options.rotationEuler[0],
        ) * factor,
        requireFinite(
          "TransformInspectorWidget",
          "rotation.y",
          options.rotationEuler[1],
        ) * factor,
        requireFinite(
          "TransformInspectorWidget",
          "rotation.z",
          options.rotationEuler[2],
        ) * factor,
      ];
      this.#quat = eulerXYZToQuat(
        this.#eulerRad[0],
        this.#eulerRad[1],
        this.#eulerRad[2],
      );
    }
    if (options.scale) {
      this.#scale = [
        requireFinite("TransformInspectorWidget", "scale.x", options.scale[0]),
        requireFinite("TransformInspectorWidget", "scale.y", options.scale[1]),
        requireFinite("TransformInspectorWidget", "scale.z", options.scale[2]),
      ];
    }
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }

    this.on("keydown", (event: SceneKeyEvent) => {
      if (!this.interactive) return;
      if (event.key === "ArrowUp") {
        this.nudgeAxis(
          this.#focusedChannel,
          this.#focusedAxis,
          event.modifiers.shift ? 10 : 1,
        );
      } else if (event.key === "ArrowDown") {
        this.nudgeAxis(
          this.#focusedChannel,
          this.#focusedAxis,
          event.modifiers.shift ? -10 : -1,
        );
      } else if (event.key === "r" || event.key === "R") {
        this.resetChannel(this.#focusedChannel);
      }
    });
  }

  /** Inspected target position `[x, y, z]`. */
  get inspectedPosition(): Vec3Tuple {
    return [this.#position[0], this.#position[1], this.#position[2]];
  }

  /** Inspected XYZ Euler angles in the active {@link rotationUnit}. */
  get inspectedRotationEuler(): Vec3Tuple {
    const scale = this.#rotationUnit === "degrees" ? RAD_TO_DEG : 1;
    return [
      this.#eulerRad[0] * scale,
      this.#eulerRad[1] * scale,
      this.#eulerRad[2] * scale,
    ];
  }

  /** Inspected normalized rotation quaternion `[x, y, z, w]`. */
  get inspectedQuaternion(): QuatTuple {
    return [this.#quat[0], this.#quat[1], this.#quat[2], this.#quat[3]];
  }

  /** Inspected target scale `[x, y, z]`. */
  get inspectedScale(): Vec3Tuple {
    return [this.#scale[0], this.#scale[1], this.#scale[2]];
  }

  /** Active Euler angle display unit. */
  get rotationUnit(): TransformRotationUnit {
    return this.#rotationUnit;
  }

  /** Active rotation editing representation. */
  get rotationMode(): TransformRotationMode {
    return this.#rotationMode;
  }

  /** Active coordinate space (`"local" | "world"`). */
  get space(): TransformInspectorSpace {
    return this.#space;
  }

  /** Whether editing one scale axis scales all three axes proportionally. */
  get uniformScale(): boolean {
    return this.#uniformScale;
  }

  /** Subscribes to transform or settings change events. */
  subscribe(
    listener: (event: TransformInspectorChangeEvent) => void,
  ): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Selects which channel and axis keyboard arrow nudges affect. */
  setFocusedField(
    channel: TransformChannel,
    axis: TransformInspectorAxis,
  ): void {
    this.#focusedChannel = channel;
    this.#focusedAxis = axis;
  }

  /** Sets position with optional {@link positionSnap} quantization. */
  setPosition(x: number, y: number, z: number): void {
    const nx = snapValue(
      requireFinite("TransformInspectorWidget", "x", x),
      this.#positionSnap,
    );
    const ny = snapValue(
      requireFinite("TransformInspectorWidget", "y", y),
      this.#positionSnap,
    );
    const nz = snapValue(
      requireFinite("TransformInspectorWidget", "z", z),
      this.#positionSnap,
    );
    this.#position = [nx, ny, nz];
    this.#emit("position");
  }

  /** Sets Euler rotation in the active {@link rotationUnit} and synchronizes the quaternion. */
  setRotationEuler(x: number, y: number, z: number): void {
    const ux = snapValue(
      requireFinite("TransformInspectorWidget", "rx", x),
      this.#rotationSnap,
    );
    const uy = snapValue(
      requireFinite("TransformInspectorWidget", "ry", y),
      this.#rotationSnap,
    );
    const uz = snapValue(
      requireFinite("TransformInspectorWidget", "rz", z),
      this.#rotationSnap,
    );
    const factor = this.#rotationUnit === "degrees" ? DEG_TO_RAD : 1;
    this.#eulerRad = [ux * factor, uy * factor, uz * factor];
    this.#quat = eulerXYZToQuat(
      this.#eulerRad[0],
      this.#eulerRad[1],
      this.#eulerRad[2],
    );
    this.#emit("rotation");
  }

  /** Sets rotation from a quaternion (normalized) and synchronizes Euler angles. */
  setRotationQuaternion(x: number, y: number, z: number, w: number): void {
    const q = new Quaternion(
      requireFinite("TransformInspectorWidget", "qx", x),
      requireFinite("TransformInspectorWidget", "qy", y),
      requireFinite("TransformInspectorWidget", "qz", z),
      requireFinite("TransformInspectorWidget", "qw", w),
    );
    q.normalize();
    this.#quat = [q.x, q.y, q.z, q.w];
    this.#eulerRad = quatToEulerXYZ(q.x, q.y, q.z, q.w);
    this.#emit("rotation");
  }

  /** Sets scale with optional {@link scaleSnap} quantization. */
  setScale(x: number, y: number, z: number): void {
    const nx = snapValue(
      requireFinite("TransformInspectorWidget", "sx", x),
      this.#scaleSnap,
    );
    const ny = snapValue(
      requireFinite("TransformInspectorWidget", "sy", y),
      this.#scaleSnap,
    );
    const nz = snapValue(
      requireFinite("TransformInspectorWidget", "sz", z),
      this.#scaleSnap,
    );
    this.#scale = [nx, ny, nz];
    this.#emit("scale");
  }

  /** Edits a single axis on a transform channel, honoring snapping and uniform scale lock. */
  setAxis(
    channel: TransformChannel,
    axis: TransformInspectorAxis,
    value: number,
  ): void {
    const idx = axisIndex(axis);
    if (channel === "position") {
      const next: [number, number, number] = [...this.#position];
      next[idx] = value;
      this.setPosition(next[0], next[1], next[2]);
    } else if (channel === "rotation") {
      const cur = [...this.inspectedRotationEuler] as [number, number, number];
      cur[idx] = value;
      this.setRotationEuler(cur[0], cur[1], cur[2]);
    } else {
      const snapped = snapValue(
        requireFinite("TransformInspectorWidget", "scale", value),
        this.#scaleSnap,
      );
      if (this.#uniformScale) {
        const prev = this.#scale[idx];
        if (Math.abs(prev) > 1e-9) {
          const ratio = snapped / prev;
          this.#scale = [
            this.#scale[0] * ratio,
            this.#scale[1] * ratio,
            this.#scale[2] * ratio,
          ];
        } else {
          this.#scale = [snapped, snapped, snapped];
        }
        this.#emit("scale");
      } else {
        const next: [number, number, number] = [...this.#scale];
        next[idx] = snapped;
        this.#scale = next;
        this.#emit("scale");
      }
    }
  }

  /** Increments a single axis by `steps` times the active snap (or default) increment. */
  nudgeAxis(
    channel: TransformChannel,
    axis: TransformInspectorAxis,
    steps: number,
  ): void {
    const idx = axisIndex(axis);
    if (channel === "position") {
      const step = this.#positionSnap > 0 ? this.#positionSnap : 0.1;
      this.setAxis("position", axis, this.#position[idx] + steps * step);
    } else if (channel === "rotation") {
      const defaultStep = this.#rotationUnit === "degrees" ? 5 : 0.1;
      const step = this.#rotationSnap > 0 ? this.#rotationSnap : defaultStep;
      this.setAxis(
        "rotation",
        axis,
        this.inspectedRotationEuler[idx] + steps * step,
      );
    } else {
      const step = this.#scaleSnap > 0 ? this.#scaleSnap : 0.1;
      this.setAxis("scale", axis, this.#scale[idx] + steps * step);
    }
  }

  /** Resets a single channel to identity (`0`, identity quat, or `1`). */
  resetChannel(channel: TransformChannel): void {
    if (channel === "position") {
      this.#position = [0, 0, 0];
      this.#emit("position");
    } else if (channel === "rotation") {
      this.#eulerRad = [0, 0, 0];
      this.#quat = [0, 0, 0, 1];
      this.#emit("rotation");
    } else {
      this.#scale = [1, 1, 1];
      this.#emit("scale");
    }
  }

  /** Resets position, rotation, and scale back to identity. */
  resetAll(): void {
    this.#position = [0, 0, 0];
    this.#eulerRad = [0, 0, 0];
    this.#quat = [0, 0, 0, 1];
    this.#scale = [1, 1, 1];
    this.#emit("all");
  }

  /** Switches Euler display between degrees and radians. */
  setRotationUnit(unit: TransformRotationUnit): void {
    if (this.#rotationUnit === unit) return;
    this.#rotationUnit = unit;
    this.#emit("settings");
  }

  /** Switches rotation editor mode between Euler and quaternion. */
  setRotationMode(mode: TransformRotationMode): void {
    if (this.#rotationMode === mode) return;
    this.#rotationMode = mode;
    this.#emit("settings");
  }

  /** Switches active editing coordinate space. */
  setSpace(space: TransformInspectorSpace): void {
    if (this.#space === space) return;
    this.#space = space;
    this.#emit("settings");
  }

  /** Enables or disables proportional uniform scale locking. */
  setUniformScale(locked: boolean): void {
    if (this.#uniformScale === locked) return;
    this.#uniformScale = locked;
    this.#emit("settings");
  }

  /** Writes the inspector's current TRS values onto a `@fourjs/scene` {@link Node}. */
  applyToNode(node: Node): void {
    node.transform.position.set(
      this.#position[0],
      this.#position[1],
      this.#position[2],
    );
    node.transform.rotation.set(
      this.#quat[0],
      this.#quat[1],
      this.#quat[2],
      this.#quat[3],
    );
    node.transform.scale.set(this.#scale[0], this.#scale[1], this.#scale[2]);
    node.transform.markDirty();
  }

  /** Reads TRS values from a `@fourjs/scene` {@link Node} into the inspector. */
  syncFromNode(node: Node): void {
    const { position, rotation, scale } = node.transform;
    this.#position = [position.x, position.y, position.z];
    this.#quat = [rotation.x, rotation.y, rotation.z, rotation.w];
    this.#eulerRad = quatToEulerXYZ(
      rotation.x,
      rotation.y,
      rotation.z,
      rotation.w,
    );
    this.#scale = [scale.x, scale.y, scale.z];
    this.#emit("all");
  }

  /** Captures an immutable snapshot of the widget's full state. */
  getSnapshot(): TransformInspectorSnapshot {
    return {
      position: this.inspectedPosition,
      rotationEulerRad: [
        this.#eulerRad[0],
        this.#eulerRad[1],
        this.#eulerRad[2],
      ],
      quaternion: this.inspectedQuaternion,
      scale: this.inspectedScale,
      rotationUnit: this.#rotationUnit,
      rotationMode: this.#rotationMode,
      space: this.#space,
      uniformScale: this.#uniformScale,
    };
  }

  /** Restores full state from a previously captured snapshot. */
  loadSnapshot(snapshot: TransformInspectorSnapshot): void {
    this.#position = [
      snapshot.position[0],
      snapshot.position[1],
      snapshot.position[2],
    ];
    this.#eulerRad = [
      snapshot.rotationEulerRad[0],
      snapshot.rotationEulerRad[1],
      snapshot.rotationEulerRad[2],
    ];
    this.#quat = [
      snapshot.quaternion[0],
      snapshot.quaternion[1],
      snapshot.quaternion[2],
      snapshot.quaternion[3],
    ];
    this.#scale = [snapshot.scale[0], snapshot.scale[1], snapshot.scale[2]];
    this.#rotationUnit = snapshot.rotationUnit;
    this.#rotationMode = snapshot.rotationMode;
    this.#space = snapshot.space;
    this.#uniformScale = snapshot.uniformScale;
    this.#emit("all");
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(240, 128);
  }

  #emit(channel: TransformChannel | "settings" | "all"): void {
    this.notifyContentChange();
    const event: TransformInspectorChangeEvent = {
      widget: this,
      channel,
      snapshot: this.getSnapshot(),
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
