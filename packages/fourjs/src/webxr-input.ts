import { pickFromNode, type Pickable, type PickHit } from "@fourjs/input";
import { Group } from "@fourjs/scene";
import type {
  WebXRFrame,
  WebXRSession,
  WebXRTransform,
  WebXRInputSource,
} from "./webxr-types.js";

/** Internal session ownership shared by native and compatibility presentation loops. */
export const presenting = /* @__PURE__ */ new WeakSet<object>();

/** The six WebXR action events relayed by the presentation. */
export type WebXRAction =
  | "selectstart"
  | "select"
  | "selectend"
  | "squeezestart"
  | "squeeze"
  | "squeezeend";

declare module "@fourjs/scene" {
  interface NodeEventMap {
    /** Tracked XR target-ray motion, primary actions and controller disconnection. */
    xrinteraction:
      "move" | "select" | "selectstart" | "selectend" | "disconnected";
  }
}

/** A native hand joint. Radius is in meters and is null while its pose is unavailable. */
export class WebXRHandJoint extends Group {
  radius: number | null = null;
}

/** Hand group with stable joints named by the XR runtime, in reference-space coordinates. */
export class WebXRHand extends Group {
  readonly joints: ReadonlyMap<string, WebXRHandJoint>;
  #pinching = false;
  readonly #spaces: { joint: WebXRHandJoint; space: object }[] = [];
  constructor(spaces: Iterable<readonly [string, object]>) {
    super();
    this.visible = false;
    const joints = new Map<string, WebXRHandJoint>();
    for (const [name, space] of spaces) {
      const joint = new WebXRHandJoint();
      joint.name = name;
      joint.visible = false;
      joints.set(name, joint);
      this.#spaces.push({ joint, space });
      this.add(joint);
    }
    this.joints = joints;
  }
  /** True after the thumb and index tip centers close within 15 mm, until they separate beyond 25 mm. */
  get pinching(): boolean {
    return this.#pinching;
  }
  /** Updates all joint poses and reports a pinch transition. A null frame invalidates the hand. */
  update(
    frame: WebXRFrame | null,
    referenceSpace: object,
  ): "pinchstart" | "pinchend" | undefined {
    this.visible = false;
    for (const { joint, space } of this.#spaces) {
      const jointPose = frame?.getJointPose?.(space, referenceSpace);
      pose(joint, jointPose?.transform);
      joint.radius = jointPose?.radius ?? null;
      if (joint.visible) this.visible = true;
    }
    const thumb = this.joints.get("thumb-tip"),
      index = this.joints.get("index-finger-tip");
    const distance =
      thumb?.visible && index?.visible
        ? thumb.transform.position.distanceTo(index.transform.position)
        : Infinity;
    const next = this.#pinching ? distance <= 0.025 : distance <= 0.015;
    if (next === this.#pinching) return;
    this.#pinching = next;
    return next ? "pinchstart" : "pinchend";
  }
}

/** Stable native nodes for an input source. Parents and children may be assigned by the application.
 * A node is visible only while its space has a pose. */
export class WebXRController {
  readonly hand: WebXRHand | null;
  readonly targetRay = new Group();
  readonly grip = new Group();
  constructor(readonly source: WebXRInputSource) {
    this.hand = source.hand ? new WebXRHand(source.hand) : null;
    this.targetRay.visible = this.grip.visible = false;
  }
  /** Intersects the tracked target ray against native pickable candidates. */
  pick(candidates: readonly Pickable[], out: PickHit[] = []): PickHit[] {
    if (this.targetRay.visible)
      return pickFromNode(this.targetRay, candidates, out);
    out.length = 0;
    return out;
  }
}

/** Action events include the runtime event frame with its current input poses. */
export type WebXRControllerEvent =
  | {
      readonly type: "pinchstart" | "pinchend";
      readonly controller: WebXRController;
      readonly frame: WebXRFrame | null;
    }
  | {
      readonly type: "connected" | "disconnected";
      readonly controller: WebXRController;
    }
  | {
      readonly type: WebXRAction;
      readonly controller: WebXRController;
      readonly frame: WebXRFrame;
    };

type RuntimeAction = {
  type: WebXRAction;
  inputSource: WebXRInputSource;
  frame: WebXRFrame;
};
type RuntimeChange = {
  added: readonly WebXRInputSource[];
  removed: readonly WebXRInputSource[];
};
type ListenerMap = { inputsourceschange: RuntimeChange } & Record<
  WebXRAction,
  RuntimeAction
>;

interface InputEvents {
  readonly inputSources: ArrayLike<WebXRInputSource>;
  addEventListener<K extends keyof ListenerMap>(
    type: K,
    listener: (event: ListenerMap[K]) => void,
  ): void;
  removeEventListener<K extends keyof ListenerMap>(
    type: K,
    listener: (event: ListenerMap[K]) => void,
  ): void;
}
const actions: readonly WebXRAction[] = [
  "selectstart",
  "select",
  "selectend",
  "squeezestart",
  "squeeze",
  "squeezeend",
];

function pose(node: Group, transform: WebXRTransform | undefined): void {
  node.visible = !!transform;
  if (!transform) return;
  const { position: p, orientation: q } = transform;
  node.transform.position.set(p.x, p.y, p.z);
  node.transform.rotation.set(q.x, q.y, q.z, q.w);
}
function updateController(
  controller: WebXRController,
  frame: WebXRFrame,
  referenceSpace: object,
): void {
  const { source } = controller;
  const grip = source.gripSpace
    ? frame.getPose?.(source.gripSpace, referenceSpace)
    : null;
  const ray = frame.getPose?.(source.targetRaySpace, referenceSpace);
  // Some OpenXR runtimes expose only the grip pose for a tracked controller.
  pose(controller.targetRay, (ray ?? grip)?.transform);
  pose(controller.grip, grip?.transform);
}

/** Tracks XR input sources by identity for one presentation. */
export function trackWebXRInputs(
  session: WebXRSession,
  referenceSpace: object,
  notify?: (event: WebXRControllerEvent) => void,
) {
  const controllers = new Map<WebXRInputSource, WebXRController>();
  const runtime = session as WebXRSession & InputEvents;
  let active = false;
  function update(controller: WebXRController, frame: WebXRFrame): void {
    // The system UI has focus. Do not poll stale poses or generate moves
    // until the runtime exposes input again.
    if (
      frame.session &&
      "visibilityState" in frame.session &&
      frame.session.visibilityState === "visible-blurred"
    ) {
      controller.targetRay.visible = false;
      controller.grip.visible = false;
      if (controller.hand) controller.hand.visible = false;
      return;
    }
    updateController(controller, frame, referenceSpace);
    const type = controller.hand?.update(frame, referenceSpace);
    if (type) notify?.({ type, controller, frame });
  }
  function add(source: WebXRInputSource): void {
    if (!active || controllers.has(source)) return;
    const controller = new WebXRController(source);
    controllers.set(source, controller);
    notify?.({ type: "connected", controller });
  }
  function remove(source: WebXRInputSource): WebXRController | undefined {
    const controller = controllers.get(source);
    if (!controller) return;
    controllers.delete(source);
    controller.targetRay.emit("xrinteraction", "disconnected");
    for (const node of [controller.targetRay, controller.grip]) {
      node.visible = false;
      node.parent?.remove(node);
    }
    return controller;
  }
  function disconnect(sources: Iterable<WebXRInputSource>): void {
    const removed: WebXRController[] = [];
    const pinches: WebXRController[] = [];
    for (const source of sources) {
      const controller = remove(source);
      if (controller) {
        if (controller.hand) {
          if (controller.hand.update(null, referenceSpace))
            pinches.push(controller);
          controller.hand.parent?.remove(controller.hand);
        }
        removed.push(controller);
      }
    }
    for (const controller of pinches)
      notify?.({ type: "pinchend", controller, frame: null });
    for (const controller of removed)
      notify?.({ type: "disconnected", controller });
  }
  function change(event: RuntimeChange): void {
    disconnect(event.removed);
    for (const source of event.added) add(source);
  }
  function action(event: RuntimeAction): void {
    const controller = controllers.get(event.inputSource);
    if (!controller) return;
    update(controller, event.frame);
    if (
      controller.targetRay.visible &&
      (event.type === "select" ||
        event.type === "selectstart" ||
        event.type === "selectend")
    )
      controller.targetRay.emit("xrinteraction", event.type);
    notify?.({ type: event.type, controller, frame: event.frame });
  }
  return {
    controllers,
    start(): void {
      if (!runtime.inputSources) return;
      active = true;
      runtime.addEventListener("inputsourceschange", change);
      for (const name of actions) runtime.addEventListener(name, action);
      for (const source of Array.from(runtime.inputSources)) add(source);
    },
    update(frame: WebXRFrame): void {
      for (const controller of controllers.values()) {
        update(controller, frame);
        if (controller.targetRay.visible)
          controller.targetRay.emit("xrinteraction", "move");
      }
    },
    end(): void {
      if (!active) return;
      active = false;
      runtime.removeEventListener("inputsourceschange", change);
      for (const name of actions) runtime.removeEventListener(name, action);
      disconnect(controllers.keys());
    },
  };
}
