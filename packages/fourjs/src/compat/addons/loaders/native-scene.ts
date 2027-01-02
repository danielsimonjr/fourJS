import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import {
  Material as NativeMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  Line as NativeLine,
  Mesh as NativeMesh,
  PointCloud as NativePointCloud,
} from "@fourjs/render";
import {
  Bone as NativeBone,
  DirectionalLight as NativeDirectional,
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
  PointLight as NativePoint,
  SpotLight as NativeSpot,
  type Node,
} from "@fourjs/scene";
import { Color, MeshBasicMaterial } from "../../basic.js";
import { OrthographicCamera, PerspectiveCamera } from "../../cameras.js";
import { BufferGeometry } from "../../geometry.js";
import { DirectionalLight, PointLight, SpotLight } from "../../lights.js";
import { DoubleSide, FrontSide, BackSide } from "../../material.js";
import { Mesh } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";
import {
  LineBasicMaterial,
  PointsMaterial,
} from "../../primitive-materials.js";
import { LineSegments, Points } from "../../primitives.js";
import { Bone } from "../../skinning.js";
import { MeshStandardMaterial } from "../../standard.js";
import { DataTexture, RGBAFormat, UnsignedByteType } from "../../texture.js";
import { geometryWithVertexColors } from "./geometry-loader.js";

function mapSide(side: "front" | "back" | "double" | undefined) {
  if (side === "double") return DoubleSide;
  if (side === "back") return BackSide;
  return FrontSide;
}

function convertTexture(
  native: { width: number; height: number; data?: unknown } | null | undefined,
  cache: Map<object, DataTexture>,
): DataTexture | null {
  if (!native) return null;
  const cached = cache.get(native);
  if (cached) return cached;
  const data =
    native.data instanceof Uint8Array
      ? native.data.slice()
      : new Uint8Array(Math.max(4, native.width * native.height * 4));
  const tex = new DataTexture(
    data,
    native.width,
    native.height,
    RGBAFormat,
    UnsignedByteType,
  );
  tex.needsUpdate = true;
  cache.set(native, tex);
  return tex;
}

function convertMaterial(
  native: NativeMaterial,
  materials: Map<NativeMaterial, MeshStandardMaterial | MeshBasicMaterial>,
  textures: Map<object, DataTexture>,
  hasVertexColors: boolean,
): MeshStandardMaterial | MeshBasicMaterial {
  const existing = materials.get(native);
  if (existing) return existing;
  if (native instanceof UnlitMaterial) {
    const [r, g, b, a] = native.color;
    const mat = new MeshBasicMaterial({
      color: new Color(r, g, b),
      opacity: a * native.opacity,
      transparent: native.transparent || a * native.opacity < 1,
      side: mapSide(native.side),
      vertexColors: hasVertexColors || native.vertexColors,
      map: convertTexture(native.map, textures),
    });
    materials.set(native, mat);
    return mat;
  }
  if (native instanceof StandardMaterial) {
    const [r, g, b, a] = native.baseColor;
    const mat = new MeshStandardMaterial({
      color: new Color(r, g, b),
      opacity: a * native.opacity,
      transparent: native.transparent || a * native.opacity < 1,
      roughness: native.roughness,
      metalness: native.metalness,
      emissive: native.emissive
        ? new Color(native.emissive[0], native.emissive[1], native.emissive[2])
        : new Color(0),
      side: mapSide(native.side),
      vertexColors: hasVertexColors || native.vertexColors,
      map: convertTexture(native.map, textures),
    });
    materials.set(native, mat);
    return mat;
  }
  const fallback = new MeshStandardMaterial({
    opacity: native.opacity,
    transparent: native.transparent,
    side: mapSide(native.side),
    vertexColors: hasVertexColors,
  });
  materials.set(native, fallback);
  return fallback;
}

function copyTransform(source: Node, target: Object3D): void {
  target.name = source.name;
  target.visible = source.visible;
  target.position.set(source.position.x, source.position.y, source.position.z);
  target.quaternion.set(
    source.rotation.x,
    source.rotation.y,
    source.rotation.z,
    source.rotation.w,
  );
  target.scale.set(source.scale.x, source.scale.y, source.scale.z);
  if (!source.transform.matrixAutoUpdate) {
    target.matrixAutoUpdate = false;
    target.native.transform.setLocalMatrix(source.transform.localMatrix);
  }
}

function cloneNativeGeometry(
  source: NativeGeometry,
  cache: Map<NativeGeometry, BufferGeometry>,
): BufferGeometry {
  const existing = cache.get(source);
  if (existing) return existing;
  const copy = geometryWithVertexColors(source.clone());
  cache.set(source, copy);
  return copy;
}

/**
 * Convert an instantiated native fourJS scene tree into an editable
 * compatibility Group hierarchy without retaining references to the native tree.
 */
export function convertNativeScene(root: Node): Group {
  const geometries = new Map<NativeGeometry, BufferGeometry>();
  const materials = new Map<
    NativeMaterial,
    MeshStandardMaterial | MeshBasicMaterial
  >();
  const textures = new Map<object, DataTexture>();

  function visit(node: Node): Object3D {
    let target: Object3D;
    if (node instanceof NativeMesh) {
      const geom = cloneNativeGeometry(node.bindGeometry, geometries);
      const rawMaterial: unknown = node.material;
      const mat =
        rawMaterial instanceof NativeMaterial
          ? convertMaterial(
              rawMaterial,
              materials,
              textures,
              !!node.bindGeometry.colors,
            )
          : new MeshStandardMaterial({
              vertexColors: !!node.bindGeometry.colors,
            });
      target = new Mesh(geom, mat);
    } else if (node instanceof NativeLine) {
      const geom = cloneNativeGeometry(node.geometry, geometries);
      const mat = new LineBasicMaterial({
        vertexColors: !!node.geometry.colors,
      });
      target = new LineSegments(geom, mat);
    } else if (node instanceof NativePointCloud) {
      const geom = cloneNativeGeometry(node.geometry, geometries);
      const mat = new PointsMaterial({
        vertexColors: !!node.geometry.colors,
      });
      target = new Points(geom, mat);
    } else if (node instanceof NativeBone) {
      target = new Bone();
    } else if (node instanceof NativePerspective) {
      target = new PerspectiveCamera(
        (node.fieldOfView * 180) / Math.PI,
        node.aspect,
        node.near,
        node.far,
      );
    } else if (node instanceof NativeOrtho) {
      target = new OrthographicCamera(
        node.left,
        node.right,
        node.top,
        node.bottom,
        node.near,
        node.far,
      );
    } else if (node instanceof NativePoint) {
      target = new PointLight(
        new Color(...node.color),
        node.intensity,
        node.range,
      );
    } else if (node instanceof NativeDirectional) {
      target = new DirectionalLight(new Color(...node.color), node.intensity);
    } else if (node instanceof NativeSpot) {
      target = new SpotLight(
        new Color(...node.color),
        node.intensity,
        node.range,
        node.outerConeAngle,
        1 - node.innerConeAngle / Math.max(1e-6, node.outerConeAngle),
      );
    } else {
      target = new Group();
    }
    copyTransform(node, target);
    for (const child of node.children) target.add(visit(child));
    return target;
  }

  const converted = visit(root);
  if (converted instanceof Group) return converted;
  const wrapper = new Group();
  wrapper.add(converted);
  return wrapper;
}

interface DisposableResource {
  dispose(): void;
}
interface DisposableMaterial extends DisposableResource {
  map?: DisposableResource | null;
}

function isDisposable(value: unknown): value is DisposableMaterial {
  return (
    value !== null &&
    typeof value === "object" &&
    "dispose" in value &&
    typeof (value as { dispose?: unknown }).dispose === "function"
  );
}

/** Release geometries, materials, and textures owned by a compatibility subtree. */
export function disposeCompatTree(root: Object3D): void {
  const seen = new Set<DisposableResource>();
  root.traverse((obj) => {
    if (
      obj instanceof Mesh ||
      obj instanceof LineSegments ||
      obj instanceof Points
    ) {
      const geom: unknown = obj.geometry;
      if (isDisposable(geom) && !seen.has(geom)) {
        seen.add(geom);
        geom.dispose();
      }
      const rawMat: unknown = obj.material;
      const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
      for (const mat of mats) {
        if (isDisposable(mat) && !seen.has(mat)) {
          seen.add(mat);
          if (isDisposable(mat.map) && !seen.has(mat.map)) {
            seen.add(mat.map);
            mat.map.dispose();
          }
          mat.dispose();
        }
      }
    }
    obj.dispose();
  });
}

/** Convert a string or ArrayBufferView into a clean ArrayBuffer for native Response loaders. */
export function toResponseBody(
  input: string | ArrayBuffer | ArrayBufferView,
): ArrayBuffer {
  if (typeof input === "string") {
    const encoded = new TextEncoder().encode(input);
    return encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength,
    );
  }
  if (ArrayBuffer.isView(input)) {
    const copy = new Uint8Array(input.byteLength);
    copy.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
    return copy.buffer;
  }
  return input;
}
