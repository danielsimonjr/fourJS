import { pickFromNode, type Pickable, type PickHit } from "@fourjs/input";
import { Group } from "@fourjs/scene";
import type {
  WebXRFrame,
  WebXRSession,
  WebXRTransform,
  WebXRInputSource,
} from "./webxr-types.js";

/** The six WebXR action events relayed by the presentation. */
export type WebXRAction =
  | "selectstart"
  | "select"
  | "selectend"
  | "squeezestart"
  | "squeeze"
  | "squeezeend";

/** Stable native nodes for an input source. Parents and children may be assigned by the application.
 * A node is visible only while its space has a pose. */
export class WebXRController {
  readonly targetRay = new Group();
  readonly grip = new Group();
  constructor(readonly source: WebXRInputSource) {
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
  pose(
    controller.targetRay,
    frame.getPose?.(source.targetRaySpace, referenceSpace)?.transform,
  );
  pose(
    controller.grip,
    source.gripSpace
      ? frame.getPose?.(source.gripSpace, referenceSpace)?.transform
      : undefined,
  );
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
    for (const node of [controller.targetRay, controller.grip]) {
      node.visible = false;
      node.parent?.remove(node);
    }
    return controller;
  }
  function disconnect(sources: Iterable<WebXRInputSource>): void {
    const removed: WebXRController[] = [];
    for (const source of sources) {
      const controller = remove(source);
      if (controller) removed.push(controller);
    }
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
    updateController(controller, event.frame, referenceSpace);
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
      for (const controller of controllers.values())
        updateController(controller, frame, referenceSpace);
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
