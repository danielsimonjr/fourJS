import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { StandardMaterial } from "@fourjs/materials";
import { exportMeshSceneGltfAsync } from "fourJS";

const pixels = new Uint8Array([12, 23, 34, 255]);
const meshName = "VENDOR_mesh";
const textureName = "VENDOR_pixels";
const geometry = new T.PlaneGeometry();
const texture = new T.DataTexture(pixels, 1, 1);
const material = new T.MeshStandardMaterial({
  map: texture,
  emissiveMap: texture,
});
const upstream = new T.Group();
geometry.addGroup(0, 3, 0);
geometry.addGroup(3, 3, 1);
upstream.add(
  new T.Mesh(geometry, [material, material]),
  new T.Mesh(geometry, [material, material]),
);
const exporter = new GLTFExporter();
const referenceCalls = [];
exporter.register((writer) => ({
  async writeTexture(source, def) {
    await Promise.resolve();
    referenceCalls.push("texture");
    def.extensions = { [textureName]: { height: source.image.height } };
    writer.extensionsUsed[textureName] = true;
  },
  async writeMaterialAsync(source, def) {
    await Promise.resolve();
    referenceCalls.push("material");
    (def.extensions ??= {}).VENDOR_surface = { roughness: source.roughness };
    writer.extensionsUsed.VENDOR_surface = true;
  },
  writeMesh(source, def) {
    referenceCalls.push("mesh");
    def.extensions = { [meshName]: { first: source === upstream.children[0] } };
    writer.extensionsUsed[meshName] = true;
  },
}));
const expected = await exporter.parseAsync(upstream);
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
  expected: records(expected, referenceCalls),
  actual: records(actual, calls),
});
document.body.dataset.resourceHooks = "ready";
