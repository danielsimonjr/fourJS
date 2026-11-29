import { Group } from "@fourjs/scene";
import type {
  WebXRFrame,
  WebXRHitResult,
  WebXRNativeAnchor,
  WebXRTransform,
} from "./webxr-types.js";
import type { WebXREnvironmentHit } from "./webxr-hits.js";

/** Create from a current environmental hit, or supply a rigid pose during an active XR frame. */
export type WebXRAnchorOptions =
  | { readonly hit: WebXREnvironmentHit }
  | {
      readonly frame: WebXRFrame;
      readonly pose: WebXRTransform;
      readonly space?: object;
    };

/** An independently tracked environmental anchor and its stable reference-space scene node. */
export interface WebXRAnchor {
  readonly node: Group;
  readonly active: boolean;
  delete(): void;
}

type ResetSpace = {
  addEventListener?(type: "reset", callback: () => void): void;
  removeEventListener?(type: "reset", callback: () => void): void;
};

/** Owns the anchors created by this presentation, including pending native requests. */
export function trackWebXRAnchors(
  session: object,
  referenceSpace: object,
  findHit: (hit: WebXREnvironmentHit) => WebXRHitResult | undefined,
) {
  const anchors = new Map<WebXRAnchor, WebXRNativeAnchor>();
  let active = true;
  const space = referenceSpace as ResetSpace;
  function hide(): void {
    for (const anchor of anchors.keys()) anchor.node.visible = false;
  }
  space.addEventListener?.("reset", hide);
  return {
    async create(options: WebXRAnchorOptions): Promise<WebXRAnchor> {
      if (!active) throw new Error("The XR presentation has ended.");
      let native: WebXRNativeAnchor;
      if ("hit" in options) {
        const hit = findHit(options.hit);
        if (!hit)
          throw new Error("Expected a current hit from this XR presentation.");
        if (!hit.createAnchor)
          throw new Error("This XR hit does not support anchors.");
        native = await hit.createAnchor();
      } else {
        const { frame, pose } = options;
        if (frame.session && frame.session !== session)
          throw new Error("This XR frame belongs to another session.");
        if (!frame.createAnchor)
          throw new Error("This XR frame does not support anchors.");
        const host = globalThis as {
          XRRigidTransform?: new (
            position: WebXRTransform["position"],
            orientation: WebXRTransform["orientation"],
          ) => WebXRTransform;
        };
        const transform = host.XRRigidTransform
          ? new host.XRRigidTransform(pose.position, pose.orientation)
          : pose;
        native = await frame.createAnchor(
          transform,
          options.space ?? referenceSpace,
        );
      }
      if (!active) {
        native.delete();
        throw new Error("The XR presentation ended while creating an anchor.");
      }
      const node = new Group();
      node.visible = false;
      const anchor: WebXRAnchor = {
        node,
        get active() {
          return anchors.has(anchor);
        },
        delete() {
          if (!anchors.delete(anchor)) return;
          node.visible = false;
          node.parent?.remove(node);
          native.delete();
        },
      };
      anchors.set(anchor, native);
      return anchor;
    },
    update(frame: WebXRFrame): void {
      const tracked = frame.trackedAnchors;
      for (const [anchor, native] of anchors) {
        const pose =
          !tracked || tracked.has(native)
            ? frame.getPose?.(native.anchorSpace, referenceSpace)
            : null;
        const { node } = anchor;
        node.visible = !!pose;
        if (!pose) continue;
        const { position: p, orientation: q } = pose.transform;
        node.transform.position.set(p.x, p.y, p.z);
        node.transform.rotation.set(q.x, q.y, q.z, q.w);
      }
    },
    end(): void {
      active = false;
      space.removeEventListener?.("reset", hide);
      const errors: unknown[] = [];
      for (const anchor of anchors.keys()) {
        try {
          anchor.delete();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, "Could not delete all XR anchors.");
    },
  };
}
