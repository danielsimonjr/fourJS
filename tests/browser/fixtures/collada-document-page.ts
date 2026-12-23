import { createKmzSceneLoader, createNativeColladaLoader } from "fourJS";
import { resolveWorldTransforms } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/collada-document-page.json" with { type: "json" };

const recorded = recordedPage(recording);

interface Appearance {
  vertices: number[];
  color: number[];
  specular: number[];
}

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
    const reference: Appearance = recorded(bytes ? "KMZ" : "DAE");
    return {
      vertices,
      referenceVertices: reference.vertices,
      color: [...mesh.material.baseColor].slice(0, 3),
      referenceColor: reference.color,
      specular: [...mesh.material.specularColor].slice(0, 3),
      referenceSpecular: reference.specular,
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
