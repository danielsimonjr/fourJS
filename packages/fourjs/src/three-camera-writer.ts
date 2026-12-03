import type { Vector3 } from "@fourjs/math";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  type CameraViewOffset,
  type Node,
} from "@fourjs/scene";

/** ObjectLoader camera or grouping-node record in a camera hierarchy. */
export interface ThreeCameraRecord {
  uuid: string;
  type: "PerspectiveCamera" | "OrthographicCamera" | "Group";
  name: string;
  visible: boolean;
  layers: number;
  matrixAutoUpdate: boolean;
  matrix: number[];
  up?: [number, number, number];
  userData?: Record<string, unknown>;
  children?: ThreeCameraRecord[];
  near?: number;
  far?: number;
  zoom?: number;
  view?: CameraViewOffset;
  fov?: number;
  aspect?: number;
  filmGauge?: number;
  filmOffset?: number;
  focus?: number;
  left?: number;
  right?: number;
  bottom?: number;
  top?: number;
}

/** Encodes Object3D's explicit up so loading is independent of Three's current DEFAULT_UP. */
export function threeNodeUp(node: Node): [number, number, number] {
  return threeUpDirection(node.hasCustomUp ? node.up : undefined);
}

/** Writes the finite world-space up of a scene node or a light's private shadow camera. */
export function threeUpDirection(up?: Vector3): [number, number, number] {
  if (!up) return [0, 1, 0];
  const { x, y, z } = up;
  const values: [number, number, number] = [x, y, z];
  if (!values.every(Number.isFinite))
    throw new RangeError(
      "Three node up direction must have finite components.",
    );
  return values;
}

/** Exports finite lens parameters, local poses and camera/group descendants as Three.js ObjectLoader JSON. Native node IDs provide stable object keys unless a resolver supplies asset UUIDs. */
export function writeThreeCamera(
  camera: PerspectiveCamera | OrthographicCamera,
  uuidForNode: (node: Node) => string = (node) => node.id,
): {
  metadata: { version: number; type: string; generator: string };
  object: ThreeCameraRecord;
} {
  const ids = new Set<string>();
  function encode(node: Node): ThreeCameraRecord {
    const type =
      node instanceof PerspectiveCamera
        ? "PerspectiveCamera"
        : node instanceof OrthographicCamera
          ? "OrthographicCamera"
          : node.constructor === Group
            ? "Group"
            : undefined;
    if (!type)
      throw new TypeError(
        "Three camera export supports camera and Group descendants.",
      );
    const uuid = uuidForNode(node);
    if (!uuid || ids.has(uuid))
      throw new RangeError(
        "Three camera hierarchy identifiers must be nonempty and unique.",
      );
    ids.add(uuid);
    node.transform.updateLocalMatrix();
    const data: ThreeCameraRecord = {
      uuid,
      type,
      name: node.name,
      visible: node.visible,
      layers: node.layers,
      matrixAutoUpdate: node.transform.matrixAutoUpdate,
      matrix: Array.from(node.transform.localMatrix.elements),
      up: threeNodeUp(node),
    };
    if (Object.keys(node.metadata).length)
      data.userData = structuredClone(node.metadata);
    if (
      node instanceof PerspectiveCamera ||
      node instanceof OrthographicCamera
    ) {
      Object.assign(data, threeCameraLens(node));
    }
    if (node.children.length) data.children = node.children.map(encode);
    return data;
  }
  return {
    metadata: { version: 4.7, type: "Object", generator: "fourJS" },
    object: encode(camera),
  };
}

/** Encodes authored perspective or orthographic lens parameters for Three ObjectLoader. */
export function threeCameraLens(node: PerspectiveCamera | OrthographicCamera) {
  const data: Partial<ThreeCameraRecord> = {};
  // JSON cannot represent Infinity/NaN (stringify emits null). r187's in-memory
  // cameras accept those values, but Object JSON must stay finite. Default
  // focus (10) and default far (2000 on r187, 1000 on fourJS) are finite and
  // pass; Infinity far is refused rather than written as null.
  if (
    !Number.isFinite(node.near) ||
    !Number.isFinite(node.far) ||
    !Number.isFinite(node.zoom)
  )
    throw new RangeError(
      "Three camera JSON requires finite near, far, and zoom.",
    );
  if (node instanceof PerspectiveCamera) {
    if (
      !Number.isFinite(node.focus) ||
      !Number.isFinite(node.aspect) ||
      !Number.isFinite(node.fieldOfView) ||
      !Number.isFinite(node.filmGauge) ||
      !Number.isFinite(node.filmOffset)
    )
      throw new RangeError(
        "Three camera JSON requires finite focus, aspect, field of view, film gauge, and film offset.",
      );
  } else if (!(
    Number.isFinite(node.left) &&
    Number.isFinite(node.right) &&
    Number.isFinite(node.top) &&
    Number.isFinite(node.bottom)
  ))
    throw new RangeError(
      "Three camera JSON requires finite orthographic bounds.",
    );
  Object.assign(data, { near: node.near, far: node.far, zoom: node.zoom });
  if (node.view) data.view = { ...node.view };
  if (node instanceof PerspectiveCamera)
    Object.assign(data, {
      fov: (node.fieldOfView * 180) / Math.PI,
      focus: node.focus,
      aspect: node.aspect,
      filmGauge: node.filmGauge,
      filmOffset: node.filmOffset,
    });
  else
    Object.assign(data, {
      left: node.left,
      right: node.right,
      bottom: node.bottom,
      top: node.top,
    });
  return data;
}
