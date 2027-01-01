import { MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry, SphereGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Joint object tracked by a WebXR hand controller. */
export interface XRHandJointLike extends Object3D {
  jointRadius?: number;
}

/** WebXR hand controller exposing named joint nodes. */
export interface XRHandControllerLike extends Object3D {
  joints?: Record<string, XRHandJointLike | undefined>;
}

/** Construction options for {@link XRHandPrimitiveModel}. */
export interface XRHandPrimitiveModelOptions {
  readonly primitive?: "box" | "sphere";
}

const STANDARD_HAND_JOINTS = [
  "wrist",
  "thumb-metacarpal",
  "thumb-phalanx-proximal",
  "thumb-phalanx-distal",
  "thumb-tip",
  "index-finger-metacarpal",
  "index-finger-phalanx-proximal",
  "index-finger-phalanx-intermediate",
  "index-finger-phalanx-distal",
  "index-finger-tip",
  "middle-finger-metacarpal",
  "middle-finger-phalanx-proximal",
  "middle-finger-phalanx-intermediate",
  "middle-finger-phalanx-distal",
  "middle-finger-tip",
  "ring-finger-metacarpal",
  "ring-finger-phalanx-proximal",
  "ring-finger-phalanx-intermediate",
  "ring-finger-phalanx-distal",
  "ring-finger-tip",
  "pinky-finger-metacarpal",
  "pinky-finger-phalanx-proximal",
  "pinky-finger-phalanx-intermediate",
  "pinky-finger-phalanx-distal",
  "pinky-finger-tip",
] as const;

/**
 * Primitive WebXR hand joint model rendering a box or sphere per tracked
 * XR hand joint.
 */
export class XRHandPrimitiveModel {
  readonly controller: XRHandControllerLike;
  readonly handModel: Object3D;
  readonly envMap: unknown;
  readonly handedness: string;
  readonly jointMeshes: Map<string, Mesh> = new Map();
  readonly #geometry: BoxGeometry | SphereGeometry;
  readonly #material: MeshBasicMaterial;

  constructor(
    handModel: Object3D,
    controller: XRHandControllerLike,
    _path: string | null,
    handedness: string,
    options: XRHandPrimitiveModelOptions = {},
  ) {
    this.controller = controller;
    this.handModel = handModel;
    this.envMap = null;
    this.handedness = handedness;

    this.#geometry =
      options.primitive === "box"
        ? new BoxGeometry(1, 1, 1)
        : new SphereGeometry(1, 8, 6);
    this.#material = new MeshBasicMaterial({ color: 0xdddddd });

    for (const jointName of STANDARD_HAND_JOINTS) {
      const jointMesh = new Mesh(this.#geometry, this.#material);
      jointMesh.name = jointName;
      jointMesh.visible = false;
      this.jointMeshes.set(jointName, jointMesh);
      this.handModel.add(jointMesh);
    }
  }

  /** Synchronizes every primitive joint mesh transform and scale from the controller. */
  updateMesh(): void {
    const joints = this.controller.joints;
    if (!joints) return;
    for (const [name, mesh] of this.jointMeshes) {
      const joint = joints[name];
      if (joint?.visible) {
        mesh.visible = true;
        mesh.position.copy(joint.position);
        mesh.quaternion.copy(joint.quaternion);
        const radius = joint.jointRadius ?? 0.008;
        mesh.scale.setScalar(radius);
      } else {
        mesh.visible = false;
      }
    }
  }

  /** Removes the joint meshes and releases their shared resources. */
  dispose(): void {
    if (this.jointMeshes.size === 0) return;
    for (const mesh of this.jointMeshes.values()) this.handModel.remove(mesh);
    this.jointMeshes.clear();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
