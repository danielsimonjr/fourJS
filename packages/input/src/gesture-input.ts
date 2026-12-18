import type { Node } from "@fourjs/scene";
import {
  SceneInputEvent,
  buildPropagationPath,
  dispatchThreePhase,
} from "./propagation.js";

/** Host data copied into §72 events. Wheel deltas retain the source's deltaMode. */
export interface GestureSamples {
  wheel: { deltaX: number; deltaY: number; deltaMode: number };
  dblclick: { button: number };
  gamepadconnection: { index: number; id: string; connected: boolean };
  gamepad: {
    index: number;
    axes: readonly number[];
    buttons: readonly number[];
  };
  pinch: { scale: number };
  rotate: { radians: number };
}

/** A scene event for a host-selected target or a two-contact gesture. */
export class SceneGestureEvent<
  K extends keyof GestureSamples,
> extends SceneInputEvent {
  constructor(
    target: Node,
    readonly type: K,
    readonly sample: GestureSamples[K],
  ) {
    super(target);
  }
}

declare module "@fourjs/scene" {
  interface NodeEventMap {
    wheel: SceneGestureEvent<"wheel">;
    "capture:wheel": SceneGestureEvent<"wheel">;
    dblclick: SceneGestureEvent<"dblclick">;
    "capture:dblclick": SceneGestureEvent<"dblclick">;
    gamepadconnection: SceneGestureEvent<"gamepadconnection">;
    "capture:gamepadconnection": SceneGestureEvent<"gamepadconnection">;
    gamepad: SceneGestureEvent<"gamepad">;
    "capture:gamepad": SceneGestureEvent<"gamepad">;
    pinch: SceneGestureEvent<"pinch">;
    "capture:pinch": SceneGestureEvent<"pinch">;
    rotate: SceneGestureEvent<"rotate">;
    "capture:rotate": SceneGestureEvent<"rotate">;
  }
}

/** Route an already targeted DOM wheel, e.g. from a host pick. */
export function routeWheel(
  target: Node,
  { deltaX, deltaY, deltaMode }: GestureSamples["wheel"],
): void {
  dispatchThreePhase(
    new SceneGestureEvent(target, "wheel", { deltaX, deltaY, deltaMode }),
    buildPropagationPath(target),
    "wheel",
    "capture:wheel",
  );
}

/** Forward the platform's double-click recognition, retaining its accessibility timing. */
export function routeDoubleClick(
  target: Node,
  { button }: GestureSamples["dblclick"],
): void {
  dispatchThreePhase(
    new SceneGestureEvent(target, "dblclick", { button }),
    buildPropagationPath(target),
    "dblclick",
    "capture:dblclick",
  );
}

type ConnectionType = "gamepadconnected" | "gamepaddisconnected";
type ConnectionListener = (event: {
  readonly gamepad: { readonly index: number; readonly id: string };
}) => void;

/** The subset of Window required for gamepad lifecycle events. */
export interface GamepadConnectionSource {
  addEventListener(type: ConnectionType, listener: ConnectionListener): void;
  removeEventListener(type: ConnectionType, listener: ConnectionListener): void;
}

/**
 * Forward browser connection changes through §72 propagation. Resolve focus at
 * delivery, or supply a stable root for application-wide state. Clear held
 * controls by index on disconnect because the next device may reuse the slot.
 * This does not poll already connected pads. Use routeGamepad for axis and
 * button samples. Call the returned function when detaching the host.
 */
export function bindGamepadConnections(
  source: GamepadConnectionSource,
  resolveTarget: () => Node | null,
): () => void {
  const listener =
    (connected: boolean): ConnectionListener =>
    ({ gamepad }) => {
      const target = resolveTarget();
      if (!target) return;
      const { index, id } = gamepad;
      dispatchThreePhase(
        new SceneGestureEvent(target, "gamepadconnection", {
          index,
          id,
          connected,
        }),
        buildPropagationPath(target),
        "gamepadconnection",
        "capture:gamepadconnection",
      );
    };
  const connect = listener(true);
  const disconnect = listener(false);
  source.addEventListener("gamepadconnected", connect);
  source.addEventListener("gamepaddisconnected", disconnect);
  return () => {
    source.removeEventListener("gamepadconnected", connect);
    source.removeEventListener("gamepaddisconnected", disconnect);
  };
}

/** Pass one sample from navigator.getGamepads() or a recorded input to the focused node. */
export function routeGamepad(
  target: Node,
  pad: {
    readonly index: number;
    readonly axes: readonly number[];
    readonly buttons: readonly { readonly value: number }[];
  },
): void {
  dispatchThreePhase(
    new SceneGestureEvent(target, "gamepad", {
      index: pad.index,
      axes: [...pad.axes],
      buttons: pad.buttons.map((button) => button.value),
    }),
    buildPropagationPath(target),
    "gamepad",
    "capture:gamepad",
  );
}

/**
 * Listen on a common ancestor for two contacts. Relative scale and signed angle
 * are measured since the previous move. Pass the viewport aspect ratio to
 * convert NDC to isotropic distances. Refresh the binding when it changes.
 * Capture pointers through PointerInput to continue outside the node.
 */
export function bindGestures(target: Node, aspect = 1): () => void {
  if (!Number.isFinite(aspect) || aspect <= 0)
    throw new RangeError("Gesture aspect must be positive and finite");
  const points = new Map<
    number,
    { x: number; y: number; detach: () => void }
  >();
  function forget(id: number) {
    points.get(id)?.detach();
    points.delete(id);
  }
  // Leave events are target-only. Follow the pressed leaf as the pointer
  // crosses siblings, ending the contact only when it exits this subtree.
  function watch(leaf: Node, id: number): () => void {
    return leaf.on("pointerleave", (e) => {
      if (e.pointerId !== id) return;
      const point = points.get(id);
      if (!point) return;
      const next = e.relatedTarget;
      if (next && buildPropagationPath(next).includes(target)) {
        point.detach();
        point.detach = watch(next, id);
      } else forget(id);
    });
  }
  function vector() {
    if (points.size !== 2) return;
    const [a, b] = points.values();
    return { x: b.x - a.x, y: b.y - a.y };
  }
  const off = [
    target.on("pointerdown", (e) => {
      forget(e.pointerId);
      points.set(e.pointerId, {
        x: e.ndcX * aspect,
        y: e.ndcY,
        detach: watch(e.target ?? target, e.pointerId),
      });
    }),
    target.on("pointerup", (e) => forget(e.pointerId)),
    target.on("pointercancel", (e) => forget(e.pointerId)),
    target.on("pointermove", (e) => {
      const point = points.get(e.pointerId);
      if (!point) return;
      const before = vector();
      point.x = e.ndcX * aspect;
      point.y = e.ndcY;
      const after = vector();
      if (!before || !after) return;
      const a = Math.hypot(before.x, before.y),
        b = Math.hypot(after.x, after.y);
      if (!a || !b) return;
      const path = buildPropagationPath(target);
      const radians = Math.atan2(
        before.x * after.y - before.y * after.x,
        before.x * after.x + before.y * after.y,
      );
      if (a !== b)
        dispatchThreePhase(
          new SceneGestureEvent(target, "pinch", { scale: b / a }),
          path,
          "pinch",
          "capture:pinch",
        );
      if (radians !== 0)
        dispatchThreePhase(
          new SceneGestureEvent(target, "rotate", { radians }),
          path,
          "rotate",
          "capture:rotate",
        );
    }),
  ];
  return () => {
    for (const remove of off) remove();
    for (const point of points.values()) point.detach();
    points.clear();
  };
}
