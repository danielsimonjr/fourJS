import {
  composeColladaJointMatrix,
  type ColladaJoint,
  type ColladaScene,
  type ColladaSceneNode,
} from "@fourjs/assets";
import { Matrix4 } from "@fourjs/math";
import type { Group } from "@fourjs/scene";

/** Independent native position control for a bound COLLADA joint axis. */
export interface ColladaJointControl {
  readonly joint: ColladaJoint;
  readonly position: number;
  setPosition(value: number): void;
}

/** Resolve scoped transform targets once and keep joint positions local to this native instance. */
export function bindColladaJoints(
  asset: ColladaScene,
  nodes: ReadonlyMap<ColladaSceneNode, Group>,
) {
  const joints = new Map<string, ColladaJointControl>();
  const overrides = new Map<ColladaSceneNode, Map<string, readonly number[]>>();
  function sync() {
    for (const [node, values] of overrides)
      nodes
        .get(node)!
        .transform.setLocalMatrix(
          new Matrix4().fromArray(composeColladaJointMatrix(node, values)),
        );
  }
  const targets = new Map<
    string,
    { node: ColladaSceneNode; sid: string; initial: number }[]
  >();
  for (const binding of asset.kinematics?.bindings ?? []) {
    const path = binding.target.split("/");
    const sid = path.pop()!;
    const parent = path.pop();
    const kind = binding.joint.kind === "revolute" ? "rotate" : "translate";
    // Robot exporters also emit paths relative to a link, with intermediate SIDs
    // from the kinematic tree. Resolve an unambiguous terminal visual link in that case.
    let candidates = [...nodes.keys()].filter(
      (n) =>
        (n.id === parent || n.sid === parent) &&
        n.transforms.some((op) => op.sid === sid && op.kind === kind),
    );
    if (candidates.length > 1 && path.length) {
      const match = (n: ColladaSceneNode, key: string) =>
        n.id === key || n.sid === key;
      let scoped = [...nodes.keys()].filter((n) => match(n, path[0]));
      for (const key of [...path.slice(1), parent!])
        scoped = scoped.flatMap((n) => n.children.filter((c) => match(c, key)));
      candidates = candidates.filter((n) => scoped.includes(n));
    }
    if (!candidates.length)
      throw new Error("Unknown COLLADA joint transform: " + binding.target);
    if (new Set(candidates.map((n) => n.id ?? n)).size > 1)
      throw new Error("Ambiguous COLLADA joint transform: " + binding.target);
    const entries = targets.get(binding.joint.id) ?? [];
    for (const node of candidates) {
      const op = node.transforms.find((o) => o.sid === sid && o.kind === kind)!;
      const initial =
        binding.initial ??
        (kind === "rotate"
          ? op.values[3]
          : binding.joint.axis.reduce(
              (sum, a, i) => sum + a * op.values[i],
              0,
            ));
      entries.push({ node, sid, initial });
    }
    targets.set(binding.joint.id, entries);
  }
  for (const [id, entries] of targets) {
    const joint = asset.kinematics!.joints.get(id)!;
    let position = entries[0].initial;
    const control: ColladaJointControl = {
      joint,
      get position() {
        return position;
      },
      setPosition(value) {
        if (!Number.isFinite(value) || value < joint.min || value > joint.max)
          throw new RangeError("Position outside COLLADA joint limits: " + id);
        const values =
          joint.kind === "revolute"
            ? [...joint.axis, value]
            : joint.axis.map((a) => a * value);
        const changed = new Map<
          ColladaSceneNode,
          Map<string, readonly number[]>
        >();
        for (const { node, sid } of entries) {
          const ops = changed.get(node) ?? new Map(overrides.get(node));
          ops.set(sid, values);
          changed.set(node, ops);
        }
        const updates = [...changed].map(([node, ops]) => {
          return {
            node,
            ops,
            matrix: new Matrix4().fromArray(
              composeColladaJointMatrix(node, ops),
            ),
          };
        });
        for (const { node, ops, matrix } of updates) {
          overrides.set(node, ops);
          nodes.get(node)!.transform.setLocalMatrix(matrix);
        }
        position = value;
      },
    };
    control.setPosition(position);
    joints.set(id, control);
  }
  return { joints, sync };
}
