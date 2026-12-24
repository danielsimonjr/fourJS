import {
  children,
  local,
  numbers,
  one,
  reject,
  type Element,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** One authored kinematic axis. Revolute positions are degrees, prismatic positions are document units. */
export interface ColladaJoint {
  id: string;
  name: string;
  kind: "revolute" | "prismatic";
  axis: readonly number[];
  min: number;
  max: number;
}
/** Connects a selected scene's visual transform SID to a joint axis. */
export interface ColladaJointBinding {
  joint: ColladaJoint;
  target: string;
  initial?: number;
}
/** Read joint axes and follow scoped parameter bindings through articulated systems. */
export function readColladaKinematics(root: Element, budget: ModelBudget) {
  const joints = new Map<string, ColladaJoint>();
  const refs = new Map<string, string | number>();
  const models = new Map<string, string>();
  const scenes = new Set<string>();
  function visit(el: Element, scope: string, model: string) {
    scope = el.attrs.id || scope;
    if (el.name === "kinematics_scene") scenes.add(scope);
    if (el.name === "kinematics_model") model = scope;
    if (el.name === "instance_kinematics_model")
      models.set(scope + "/" + el.attrs.sid, local(el.attrs.url));
    if (el.name === "bind" || el.name === "newparam") {
      const key = el.attrs.symbol || el.attrs.sid;
      const child = el.children[0];
      if (key && child) {
        if (child.name === "float") refs.set(scope + "/" + key, scalar(child));
        else if (child.name === "param" || child.name === "SIDREF")
          refs.set(scope + "/" + key, child.attrs.ref || child.text.trim());
      }
    }
    if (el.name === "joint" && model) {
      for (const joint of el.children) {
        if (joint.name !== "revolute" && joint.name !== "prismatic") continue;
        const axis = numbers(one(joint, "axis"), budget);
        const limits = children(joint, "limits")[0];
        const lo = limits && children(limits, "min")[0],
          hi = limits && children(limits, "max")[0];
        const min = lo ? scalar(lo) : -Infinity,
          max = hi ? scalar(hi) : Infinity;
        const length = Math.hypot(axis[0], axis[1], axis[2]);
        if (axis.length !== 3 || min > max || (!length && min !== max))
          reject("Invalid COLLADA joint axis or limits.");
        const id = [model, el.attrs.sid, joint.attrs.sid].join("/");
        if (!el.attrs.sid || !joint.attrs.sid || joints.has(id))
          reject("Missing or duplicate COLLADA joint SID.");
        joints.set(id, {
          id,
          name: el.attrs.name || el.attrs.sid,
          kind: joint.name,
          axis: axis.map((n) => (length ? n / length : 0)),
          min,
          max,
        });
      }
    }
    for (const child of el.children) visit(child, scope, model);
  }
  function scalar(el: Element) {
    const v = numbers(el, budget);
    if (v.length !== 1) reject("Expected scalar COLLADA joint parameter.");
    return v[0];
  }
  for (const lib of root.children)
    if (
      [
        "library_articulated_systems",
        "library_kinematics_models",
        "library_kinematics_scenes",
      ].includes(lib.name)
    )
      visit(lib, "", "");
  const settled = new Map<string, string | number>();
  function resolve(el: Element, scope: string) {
    if (el.name === "float") return scalar(el);
    const path = el.attrs.ref || el.text.trim();
    let value: string | number = path.includes("/") ? path : scope + "/" + path;
    const visited = new Set<string>();
    while (typeof value === "string" && refs.has(value)) {
      const known = settled.get(value);
      if (known !== undefined) {
        value = known;
        break;
      }
      if (visited.has(value)) reject("Cyclic COLLADA kinematic parameter.");
      visited.add(value);
      value = refs.get(value)!;
    }
    // Every parameter on the chain ends at the same value, so later bindings
    // that reach any of them stop there instead of walking the chain again.
    for (const key of visited) settled.set(key, value);
    if (typeof value === "string") {
      const parts = value.split("/");
      const model = models.get(parts.slice(0, 2).join("/"));
      if (model) value = [model, ...parts.slice(2)].join("/");
    }
    return value;
  }
  const bindings: ColladaJointBinding[] = [];
  for (const scene of children(root, "scene"))
    for (const instance of children(scene, "instance_kinematics_scene")) {
      const scope = local(instance.attrs.url);
      if (!scenes.has(scope)) reject("Unknown COLLADA kinematics scene.");
      for (const bind of children(instance, "bind_joint_axis")) {
        const axis = one(bind, "axis"),
          path = resolve(axis.children[0] ?? axis, scope);
        const joint = typeof path === "string" && joints.get(path);
        if (!joint || !bind.attrs.target)
          reject("Unknown COLLADA joint binding.");
        const value = children(bind, "value")[0];
        const initial = value && resolve(value.children[0] ?? value, scope);
        if (
          initial !== undefined &&
          (typeof initial !== "number" ||
            initial < joint.min ||
            initial > joint.max)
        )
          reject("Invalid initial COLLADA joint position.");
        bindings.push({ joint, target: bind.attrs.target, initial });
      }
    }
  return { joints, bindings };
}
