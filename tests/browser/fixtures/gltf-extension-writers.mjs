import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { StandardMaterial } from "@fourjs/materials";
import { exportMeshSceneGltfAsync } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/gltf-extension-writers.json" with { type: "json" };

const recorded = recordedPage(recording);

const pixels = new Uint8Array([12, 23, 34, 255]);
const meshName = "VENDOR_mesh";
const textureName = "VENDOR_pixels";
const nativeGeometry = new BufferGeometry({
  positions: new Float32Array(18),
  uvs: new Float32Array(12),
});
const nativeTexture = new Texture({
  width: 1,
  height: 1,
  data: pixels,
  colorSpace: "srgb",
});
const nativeMaterial = new StandardMaterial({
  map: nativeTexture,
  emissiveMap: nativeTexture,
});
const root = new Group();
nativeGeometry.addGroup(0, 3, 0);
nativeGeometry.addGroup(3, 3, 1);
const first = new Mesh(nativeGeometry, [nativeMaterial, nativeMaterial]);
root.add(first, new Mesh(nativeGeometry, [nativeMaterial, nativeMaterial]));
const calls = [];
const actual = JSON.parse(
  await exportMeshSceneGltfAsync(root, {
    materialExtensionWriters: new Map([
      [
        "VENDOR_surface",
        async (source) => {
          await Promise.resolve();
          calls.push("material");
          return { roughness: source.roughness };
        },
      ],
    ]),
    materials: true,
    meshExtensionWriters: new Map([
      [
        meshName,
        (mesh) => {
          calls.push("mesh");
          return { first: mesh === first };
        },
      ],
    ]),
    textureExtensionWriters: new Map([
      [
        textureName,
        async (map) => {
          await Promise.resolve();
          calls.push("texture");
          return { height: map.height };
        },
      ],
      ["VENDOR_absent", () => undefined],
    ]),
  }),
);
function records(doc, calls) {
  return {
    calls: [...calls].sort((a, b) => a.localeCompare(b)),
    materials: doc.materials.map((m) => m.extensions),
    meshes: doc.meshes.map((m) => m.extensions),
    textures: doc.textures.map((t) => t.extensions),
    used: doc.extensionsUsed.filter((n) => n.startsWith("VENDOR_")).sort(),
    refs: doc.nodes.flatMap((n) => (n.mesh === undefined ? [] : [n.mesh])),
  };
}
document.body.textContent = JSON.stringify({
  expected: recorded("records"),
  actual: records(actual, calls),
});
document.body.dataset.resourceHooks = "ready";
