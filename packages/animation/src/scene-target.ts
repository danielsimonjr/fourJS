import {
  Node,
  MorphWeights,
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  warnAuthorityConflict,
} from "@fourjs/scene";
import {
  animationBinding,
  assertBindingSegments,
  bindingSegments,
  bindPropertySegments,
  type PropertyBinding,
} from "./binding.js";
import { eulerBinding } from "./euler-binding.js";
import { isTransformOwner } from "./tween.js";
import type { ValueAdapter } from "./values.js";

// Inherited methods such as toString and traverse can also be node names.
// Keep inherited getters (including position) without reading them here.
function hasSceneProperty(node: Node, key: string): boolean {
  if (Object.hasOwn(node, key)) return true;
  let proto: object | null = Reflect.getPrototypeOf(node);
  while (proto && proto !== Object.prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, key);
    if (descriptor) return descriptor.get !== undefined;
    proto = Reflect.getPrototypeOf(proto);
  }
  return false;
}

function matches(node: Node, selector: string): boolean {
  return node.id === selector || node.name === selector;
}
/** Finds the root, a named bone, a descendant by name or native ID, or an explicit hierarchy path. */
export function findAnimationNode(
  root: Node,
  selector?: string | -1,
): Node | undefined {
  if (
    selector === undefined ||
    selector === -1 ||
    selector === "" ||
    selector === "." ||
    matches(root, selector)
  )
    return root;
  const skeleton = (root as Node & { skeleton?: { bones: readonly Node[] } })
    .skeleton;
  const bone = skeleton?.bones.find((b) => matches(b, selector));
  if (bone) return bone;
  if (!selector.includes("/")) {
    let found: Node | undefined;
    root.traverse((node) => {
      if (!found && matches(node, selector)) found = node;
    });
    return found;
  }
  const parts = selector.split("/");
  if (parts[0] === "" || matches(root, parts[0])) parts.shift();
  let node: Node | undefined = root;
  for (const name of parts)
    node = node?.children.find((child) => matches(child, name));
  return node;
}

/** Resolves authored node names, IDs, hierarchy paths, named bones and morph-weight slots for native animation players. */
export class SceneAnimationTarget {
  /** Creates a target rooted at a scene subtree. The optional callback maps authored morph names to native weight slots. */
  constructor(
    readonly root: Node,
    private readonly morphIndex?: (
      node: Node,
      name: string,
    ) => number | undefined,
  ) {}
  /** Resolves and retains the selected scene property, honoring the selected node's transform authority during playback. */
  [animationBinding](
    path: string,
    adapter?: ValueAdapter<unknown>,
  ): PropertyBinding {
    const rootRelative = path.startsWith(".");
    const segments = bindingSegments(rootRelative ? path.slice(1) : path);
    assertBindingSegments(path, segments);
    let node = this.root;
    if (
      !rootRelative &&
      segments.length > 1 &&
      !hasSceneProperty(node, segments[0]) &&
      ![
        "quaternion",
        "bones",
        "morphTargetInfluences",
        "eulerRotation",
      ].includes(segments[0])
    ) {
      const selector = segments.shift()!;
      const selected = findAnimationNode(node, selector);
      if (!selected) throw new Error("Animation node not found: " + selector);
      node = selected;
    }
    if (
      segments[0] === "bones" ||
      (segments[0] === "skeleton" && segments[1] === "bones")
    ) {
      const skip = segments[0] === "bones" ? 1 : 2;
      const key = segments[skip];
      const bones = (
        node as Node & { skeleton?: { bones: readonly Node[] } | null }
      ).skeleton?.bones;
      const bone =
        bones &&
        (/^\d+$/.test(key)
          ? bones[Number(key)]
          : bones.find((b) => matches(b, key)));
      if (!bone) throw new Error("Animation bone not found: " + String(key));
      segments.splice(0, skip + 1);
      node = bone;
    }
    const first = segments[0];
    if (
      first === "position" ||
      first === "rotation" ||
      first === "quaternion" ||
      first === "scale"
    ) {
      segments.splice(
        0,
        1,
        "transform",
        first === "quaternion" ? "rotation" : first,
      );
    } else if (
      first === "morphTargetInfluences" ||
      first === "morphTargetWeights"
    ) {
      segments[0] = "morphTargetWeights";
      const key = segments[1];
      if (key !== undefined) {
        const numeric = /^\d+$/.test(key);
        // Three looks up a named influence before falling back to its raw array index.
        if (!numeric || first === "morphTargetInfluences") {
          const slot =
            this.morphIndex?.(node, key) ??
            node.getComponent(MorphWeights)?.targetNames?.lastIndexOf(key);
          if (slot !== undefined && Number.isSafeInteger(slot) && slot >= 0)
            segments[1] = String(slot);
          else if (!numeric)
            throw new Error("Unknown animation morph weight: " + key);
        }
      }
    }
    if (!segments.length || segments.some((s) => !s))
      throw new Error("Animation path requires a property: " + path);
    const isEuler = first === "eulerRotation";
    const binding = isEuler
      ? eulerBinding(node, path, segments, adapter)
      : bindPropertySegments(node, path, segments, adapter);
    if (!isEuler && !isTransformOwner(node, binding.owner)) return binding;
    return {
      ...binding,
      set: (value) => {
        if (node.transformAuthority !== "animation") {
          warnAuthorityConflict(node, "animation");
          return;
        }
        beginOwnedTransformWrite();
        try {
          binding.set(value);
        } finally {
          endOwnedTransformWrite();
        }
      },
    };
  }
}
