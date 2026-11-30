import { Euler, Quaternion, Vector3, type EulerOrder } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { PropertyBinding } from "./binding.js";
import {
  discreteAdapter,
  numberAdapter,
  vector3Adapter,
  type ValueAdapter,
} from "./values.js";

interface EulerState {
  angles: Euler;
  written: Quaternion;
  vector: Vector3;
}

const rotations = new WeakMap<Node, EulerState>();

function state(node: Node): EulerState {
  const q = node.transform.rotation;
  let s = rotations.get(node);
  if (!s) {
    s = {
      angles: new Euler().setFromQuaternion(q),
      written: q.clone(),
      vector: new Vector3(),
    };
    rotations.set(node, s);
  } else if (!s.written.equals(q)) {
    // Re-extract only after another writer changes the quaternion. Extracting
    // after our own writes would lose whole turns and change gimbal branches.
    s.angles.setFromQuaternion(q);
    s.written.copy(q);
  }
  return s;
}

function apply(node: Node, s: EulerState): void {
  s.written.copy(node.transform.rotation.setFromEuler(s.angles));
}

/** Sets authored intrinsic Euler angles and axis order for scene animation and updates the node quaternion. */
export function setAnimationEulerRotation(node: Node, rotation: Euler): void {
  const s = state(node);
  s.angles.copy(rotation);
  apply(node, s);
}

const orders: readonly EulerOrder[] = [
  "XYZ",
  "XZY",
  "YXZ",
  "YZX",
  "ZXY",
  "ZYX",
];

/** Resolves a whole Euler rotation, an angle component, or the authored axis order on a native node. */
export function eulerBinding(
  node: Node,
  path: string,
  segments: readonly string[],
  authored?: ValueAdapter<unknown>,
): PropertyBinding {
  const component = segments[1];
  if (
    segments.length > 2 ||
    (component !== undefined &&
      component !== "x" &&
      component !== "y" &&
      component !== "z" &&
      component !== "order")
  )
    throw new TypeError("Invalid Euler rotation property: " + path);
  const adapter =
    component === undefined
      ? vector3Adapter
      : component === "order"
        ? discreteAdapter
        : numberAdapter;
  if (authored && authored.kind !== adapter.kind)
    throw new TypeError(
      "Euler rotation track has the wrong value type: " + path,
    );
  const s = state(node);
  return {
    target: node,
    owner: s.angles,
    key: component ?? "rotation",
    path,
    adapter,
    get() {
      const angles = state(node).angles;
      return component === undefined
        ? s.vector.set(angles.x, angles.y, angles.z)
        : angles[component];
    },
    set(value) {
      const angles = state(node).angles;
      if (component === undefined) angles.setFromVector3(value as Vector3);
      else if (component === "order") {
        if (!orders.includes(value as EulerOrder))
          throw new RangeError("Invalid Euler axis order.");
        angles.order = value as EulerOrder;
      } else angles[component] = value as number;
      apply(node, s);
    },
  };
}
