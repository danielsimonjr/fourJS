import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import * as T from "three";
import { Mesh, Texture } from "@fourjs/render";
import { StandardMaterial } from "@fourjs/materials";
import { BufferGeometry } from "@fourjs/geometry";
import { exportMeshSceneGltf } from "fourJS";

const canvas = document.createElement("canvas");
canvas.width = 8;
canvas.height = 2;
const ctx = canvas.getContext("2d");
ctx.fillStyle = "#2864b4";
ctx.fillRect(0, 0, 4, 2);
ctx.fillStyle = "#aac828";
ctx.fillRect(4, 0, 4, 2);
const upstream = new T.Mesh(
  new T.PlaneGeometry(),
  new T.MeshStandardMaterial({ map: new T.CanvasTexture(canvas) }),
);
const reference = await new GLTFExporter().parseAsync(upstream, {
  maxTextureSize: 4,
});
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
document.body.textContent = JSON.stringify({
  expected: await readImage(reference),
  actual: await readImage(native),
});
document.body.dataset.gltfImageSize = "ready";
