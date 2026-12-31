import type {
  ColladaMeshDraw,
  ColladaScene,
  ColladaSceneNode,
} from "@fourjs/assets";
import {
  AnimationClip,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Scene,
} from "../../../three.js";
import { parseId, type ParsedColladaDocument } from "./ColladaParser.js";

/** Result returned by {@link ColladaComposer.compose}. */
export interface ComposedColladaResult {
  /** Root Three.js-compatible {@link Scene}. */
  scene: Scene;
  /** Extracted {@link AnimationClip} entries. */
  animations: AnimationClip[];
  /** Native COLLADA kinematics payload, if authored. */
  kinematics: ColladaScene["kinematics"];
}

function toAttributeSize(width: number): 1 | 2 | 3 | 4 {
  if (width === 1 || width === 2 || width === 4) return width;
  return 3;
}

function buildDrawMesh(
  draw: ColladaMeshDraw,
): Mesh<BufferGeometry, MeshStandardMaterial> | null {
  const position = draw.attributes.get("POSITION");
  if (!position || position.array.length === 0) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(position.array, toAttributeSize(position.width)),
  );
  const normal = draw.attributes.get("NORMAL");
  if (normal && normal.array.length > 0) {
    geometry.setAttribute(
      "normal",
      new Float32BufferAttribute(normal.array, toAttributeSize(normal.width)),
    );
  } else {
    geometry.computeVertexNormals();
  }
  const uv = draw.attributes.get("TEXCOORD_0");
  if (uv && uv.array.length > 0) {
    geometry.setAttribute(
      "uv",
      new Float32BufferAttribute(uv.array, toAttributeSize(uv.width)),
    );
  }
  const mesh = new Mesh(geometry, new MeshStandardMaterial());
  mesh.name = draw.geometry;
  return mesh;
}

/** Composes parsed COLLADA documents into Three.js-compatible scenes and animations. */
export class ColladaComposer {
  /** Strips a leading `#` from a COLLADA reference id. */
  parseId(value: string): string {
    return parseId(value);
  }

  /** Returns `true` when `object` has no own enumerable keys. */
  isEmpty(object: Record<string, unknown>): boolean {
    return Object.keys(object).length === 0;
  }

  /** Linearly interpolates between `a` and `b` by factor `t`. */
  interpolate(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }

  /** Composes a {@link ParsedColladaDocument} or native {@link ColladaScene} into a {@link Scene}. */
  compose(input: ParsedColladaDocument | ColladaScene): ComposedColladaResult {
    const nativeScene: ColladaScene = "draws" in input ? input : input.scene;
    const drawsByGeometry = new Map<string, ColladaMeshDraw[]>();
    for (const draw of nativeScene.draws) {
      const bucket = drawsByGeometry.get(draw.geometry) ?? [];
      bucket.push(draw);
      drawsByGeometry.set(draw.geometry, bucket);
    }

    const root = new Scene();
    root.name = nativeScene.scene || "ColladaScene";

    const visit = (node: ColladaSceneNode, parent: Object3D): void => {
      const group = new Object3D();
      group.name = node.name ?? node.id ?? "";
      if (node.matrix && node.matrix.length === 16) {
        const m = new Matrix4().fromArray(Array.from(node.matrix));
        m.decompose(group.position, group.quaternion, group.scale);
        group.updateMatrix();
      }
      for (const inst of node.geometries) {
        for (const draw of drawsByGeometry.get(inst.geometry) ?? []) {
          const mesh = buildDrawMesh(draw);
          if (mesh) group.add(mesh);
        }
      }
      parent.add(group);
      for (const child of node.children) visit(child, group);
    };

    for (const node of nativeScene.nodes) visit(node, root);

    const animations = nativeScene.animations.map(
      (clip, idx) => new AnimationClip(clip.name || `clip_${idx}`, -1, []),
    );

    return {
      scene: root,
      animations,
      kinematics: nativeScene.kinematics,
    };
  }
}
