import { solidBc1Blocks as blocks, decodeSolidBc1 } from "./solid-bc1.mjs";
import { Mesh, Texture, registerExtendedTextureFormats } from "@fourjs/render";
import { StandardMaterial } from "@fourjs/materials";
import { BufferGeometry } from "@fourjs/geometry";
import { exportMeshSceneGltf, exportMeshSceneGltfAsync } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/gltf-image-size.json" with { type: "json" };

const recorded = recordedPage(recording);

const canvas = document.createElement("canvas");
canvas.width = 8;
canvas.height = 2;
const ctx = canvas.getContext("2d");
ctx.fillStyle = "#2864b4";
ctx.fillRect(0, 0, 4, 2);
ctx.fillStyle = "#aac828";
ctx.fillRect(4, 0, 4, 2);
const texture = new Texture({
  width: 8,
  height: 2,
  data: new Uint8Array(ctx.getImageData(0, 0, 8, 2).data),
  colorSpace: "srgb",
});
const mesh = new Mesh(
  new BufferGeometry({
    positions: new Float32Array(9),
    uvs: new Float32Array(6),
  }),
  new StandardMaterial({ map: texture }),
);
const native = JSON.parse(
  exportMeshSceneGltf(mesh, { materials: true, maxTextureSize: 4 }),
);

async function readImage(doc) {
  const image = doc.images[0];
  let blob;
  if (image.uri) blob = await (await fetch(image.uri)).blob();
  else {
    const view = doc.bufferViews[image.bufferView];
    const buffer = await (
      await fetch(doc.buffers[view.buffer].uri)
    ).arrayBuffer();
    blob = new Blob(
      [buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)],
      { type: image.mimeType },
    );
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const surface = document.createElement("canvas");
    surface.width = bitmap.width;
    surface.height = bitmap.height;
    const c = surface.getContext("2d");
    c.drawImage(bitmap, 0, 0);
    return {
      width: bitmap.width,
      height: bitmap.height,
      pixels: Array.from(
        c.getImageData(0, 0, bitmap.width, bitmap.height).data,
      ),
    };
  } finally {
    bitmap.close();
  }
}
registerExtendedTextureFormats();
const compressed = new Texture({
  width: 8,
  height: 4,
  format: "bc1-rgba-unorm",
  levels: [blocks],
  colorSpace: "srgb",
  wrapS: "repeat",
  wrapT: "mirrored-repeat",
  filter: "nearest",
});
const material = new StandardMaterial({ map: compressed });
material.setTextureTransform("map", { offset: [0.25, 0], repeat: [2, 1] });
const compressedCalls = [];
const converted = JSON.parse(
  await exportMeshSceneGltfAsync(new Mesh(mesh.geometry, material), {
    materials: true,
    maxTextureSize: 4,
    async decompressTexture(source, limit) {
      compressedCalls.push([source === compressed, limit]);
      return decodeSolidBc1(source.levels[0], 8, 4);
    },
  }),
);
async function exportedTexture(doc, calls) {
  const binding = doc.materials[0].pbrMetallicRoughness.baseColorTexture;
  const transform = binding.extensions.KHR_texture_transform;
  const sampler = doc.samplers[doc.textures[binding.index].sampler];
  return {
    image: await readImage(doc),
    offset: transform.offset,
    scale: transform.scale,
    rotation: transform.rotation ?? 0,
    sampler: [
      sampler.magFilter,
      sampler.minFilter,
      sampler.wrapS,
      sampler.wrapT,
    ],
    calls,
  };
}
document.body.textContent = JSON.stringify({
  expected: recorded("image"),
  actual: await readImage(native),
  converted: await exportedTexture(converted, compressedCalls),
  convertedReference: recorded("converted image"),
});
document.body.dataset.gltfImageSize = "ready";
