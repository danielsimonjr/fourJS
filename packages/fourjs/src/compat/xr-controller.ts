import { WebXRHand } from "../webxr-input.js";
import type {
  WebXRFrame,
  WebXRInputSource,
  WebXRTransform,
} from "../webxr-types.js";
import type { Event } from "./events.js";
import { Vector3 } from "./math.js";
import { Group } from "./object3d.js";

type Motion = { x: number; y: number; z: number };
interface TrackedPose {
  transform: WebXRTransform;
  linearVelocity?: Motion | null;
  angularVelocity?: Motion | null;
}

/** A controller ray or grip, in meters relative to its locomotion group. */
export class ControllerSpace extends Group {
  readonly linearVelocity = new Vector3();
  readonly angularVelocity = new Vector3();
  hasLinearVelocity = false;
  hasAngularVelocity = false;
  constructor() {
    super();
    this.visible = this.matrixAutoUpdate = false;
  }
}

class JointSpace extends Group {
  jointRadius: number | null = null;
  constructor() {
    super();
    this.visible = this.matrixAutoUpdate = false;
  }
}

/** A stable compatibility hand and named joint groups with native pinch hysteresis. */
export class HandSpace extends Group {
  readonly joints = Object.create(null) as Record<string, JointSpace>;
  readonly inputState = { pinching: false };
  constructor() {
    super();
    this.visible = this.matrixAutoUpdate = false;
  }
}

function velocity(target: Vector3, value?: Motion | null) {
  if (value) target.set(value.x, value.y, value.z);
  return !!value;
}

function pose(node: ControllerSpace, sample?: TrackedPose | null) {
  node.visible = !!sample;
  node.hasLinearVelocity = velocity(
    node.linearVelocity,
    sample?.linearVelocity,
  );
  node.hasAngularVelocity = velocity(
    node.angularVelocity,
    sample?.angularVelocity,
  );
  if (!sample) return;
  const transform = sample.transform as WebXRTransform & {
    matrix?: Float32Array;
  };
  if (transform.matrix) {
    node.matrix.fromArray(transform.matrix);
    node.matrix.decompose(node.position, node.quaternion, node.scale);
    node.matrixWorldNeedsUpdate = true;
  } else {
    const { position: p, orientation: q } = transform;
    node.position.set(p.x, p.y, p.z);
    node.quaternion.set(q.x, q.y, q.z, q.w);
    node.updateMatrix();
  }
  node.updateWorldMatrix(true, true);
}

/** A tracked controller slot. Child models and event listeners survive reconnection. */
export class WebXRController {
  readonly #ray = new ControllerSpace();
  readonly #grip = new ControllerSpace();
  readonly #hand = new HandSpace();
  #source?: WebXRInputSource;
  #tracker?: WebXRHand;
  getTargetRaySpace() {
    return this.#ray;
  }
  getGripSpace() {
    return this.#grip;
  }
  getHandSpace() {
    return this.#hand;
  }
  #prepare(source: WebXRInputSource) {
    this.#source = source;
    this.#tracker = source.hand ? new WebXRHand(source.hand) : undefined;
    if (!this.#tracker) return;
    for (const name of this.#tracker.joints.keys()) {
      if (this.#hand.joints[name]) continue;
      const joint = new JointSpace();
      joint.name = name;
      this.#hand.joints[name] = joint;
      this.#hand.add(joint);
    }
  }
  connect(inputSource: WebXRInputSource): this {
    if (this.#source === inputSource) return this;
    if (this.#source) this.disconnect(this.#source);
    this.#prepare(inputSource);
    return this.dispatchEvent({ type: "connected", data: inputSource });
  }
  disconnect(inputSource: WebXRInputSource): this {
    if (this.#source !== inputSource) return this;
    this.#source = undefined;
    this.#tracker = undefined;
    this.#hide();
    if (this.#hand.inputState.pinching) {
      this.#hand.inputState.pinching = false;
      this.dispatchEvent({
        type: "pinchend",
        handedness: inputSource.handedness,
      });
    }
    return this.dispatchEvent({ type: "disconnected", data: inputSource });
  }
  dispatchEvent(event: Event): this {
    const { type } = event;
    if (
      type === "disconnected" ||
      (this.#ray.visible &&
        (type === "move" ||
          type === "selectstart" ||
          type === "select" ||
          type === "selectend"))
    )
      this.#ray.native.emit("xrinteraction", type);
    this.#ray.dispatchEvent(event);
    this.#grip.dispatchEvent(event);
    this.#hand.dispatchEvent(event);
    return this;
  }
  #hide() {
    pose(this.#ray);
    pose(this.#grip);
    this.#hand.visible = false;
    for (const joint of Object.values(this.#hand.joints)) {
      joint.visible = false;
      joint.jointRadius = null;
    }
  }
  update(
    inputSource: WebXRInputSource | null,
    frame: WebXRFrame,
    referenceSpace: object,
  ): this {
    const state =
      frame.session && "visibilityState" in frame.session
        ? frame.session.visibilityState
        : undefined;
    if (!inputSource || state === "visible-blurred" || state === "hidden") {
      this.#hide();
      return this;
    }
    if (this.#source !== inputSource) this.connect(inputSource);
    const grip = inputSource.gripSpace
      ? frame.getPose?.(inputSource.gripSpace, referenceSpace)
      : null;
    const ray = frame.getPose?.(inputSource.targetRaySpace, referenceSpace);
    pose(this.#grip, grip);
    pose(this.#ray, ray ?? grip);
    const tracker = this.#tracker;
    if (tracker) {
      const transition = tracker.update(frame, referenceSpace);
      const hand = this.#hand;
      hand.visible = tracker.visible;
      hand.inputState.pinching = tracker.pinching;
      for (const [name, sample] of tracker.joints) {
        const joint = hand.joints[name];
        joint.visible = sample.visible;
        joint.jointRadius = sample.radius;
        if (!sample.visible) continue;
        joint.position.copy(sample.position);
        joint.quaternion.copy(sample.rotation);
        joint.updateMatrix();
      }
      hand.updateWorldMatrix(true, true, true);
      if (transition)
        this.dispatchEvent({
          type: transition,
          handedness: inputSource.handedness,
        });
    }
    if (this.#ray.visible)
      this.dispatchEvent({ type: "move", data: inputSource });
    return this;
  }
}
