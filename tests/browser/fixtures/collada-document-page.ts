import { createKmzSceneLoader, createNativeColladaLoader } from "fourJS";
import { resolveWorldTransforms } from "@fourjs/scene";
import { type Mesh, type MeshPhongMaterial, Vector3 } from "three";
import { KMZLoader } from "three/addons/loaders/KMZLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";

/** Compare the transformed vertices and Phong channels of a DAE parsed directly from text. */
async function colladaDocument(xml: string, archive?: number[]) {
  const bytes = archive && Uint8Array.from(archive).buffer;
  const actual = bytes
    ? await createKmzSceneLoader().parse(bytes)
    : await createNativeColladaLoader().parse(xml);
  try {
    resolveWorldTransforms(actual.scene);
    const mesh = actual.meshes[0];
    const e = mesh.transform.worldMatrix.elements;
    const vertices: number[] = [];
    for (let i = 0; i < mesh.geometry.positions.length; i += 3) {
      const x = mesh.geometry.positions[i],
        y = mesh.geometry.positions[i + 1],
        z = mesh.geometry.positions[i + 2];
      for (let j = 0; j < 3; j++)
        vertices.push(e[j] * x + e[4 + j] * y + e[8 + j] * z + e[12 + j]);
    }
    const parsed = bytes
      ? new KMZLoader().parse(bytes)
      : new ColladaLoader().parse(xml, "");
    if (!parsed) throw new Error("Reference rejected the COLLADA document");
    const scene = parsed.scene;
    scene.updateMatrixWorld(true);
    const reference = scene.getObjectByProperty("isMesh", true) as Mesh;
    const position = reference.geometry.getAttribute("position");
    const referenceVertices: number[] = [];
    for (let i = 0; i < position.count; i++) {
      referenceVertices.push(
        ...new Vector3()
          .fromBufferAttribute(position, i)
          .applyMatrix4(reference.matrixWorld)
          .toArray(),
      );
    }
    const material = reference.material as MeshPhongMaterial;
    return {
      vertices,
      referenceVertices,
      color: [...mesh.material.baseColor].slice(0, 3),
      referenceColor: material.color.toArray(),
      specular: [...mesh.material.specularColor].slice(0, 3),
      referenceSpecular: material.specular.toArray(),
    };
  } finally {
    actual.dispose();
  }
}
declare global {
  interface Window {
    colladaDocument: typeof colladaDocument;
  }
}
window.colladaDocument = colladaDocument;
