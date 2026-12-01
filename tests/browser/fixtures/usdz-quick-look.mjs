import { solidBc1Blocks, decodeSolidBc1 } from "./solid-bc1.mjs";
import * as T from "three";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { unzipSync } from "three/addons/libs/fflate.module.js";
import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture, registerExtendedTextureFormats } from "@fourjs/render";
import { exportMeshSceneUsdz, exportMeshSceneUsdzAsync } from "fourJS";

function readStage(files) {
  return new TextDecoder().decode(
    Object.entries(files).find(([name]) => name.endsWith(".usda"))[1],
  );
}

function transform(bytes) {
  const stage = readStage(unzipSync(bytes));
  const shader = stage
    .split('uniform token info:id = "UsdTransform2d"')[1]
    .split("}")[0];
  const read = (name) =>
    shader
      .match(new RegExp("inputs:" + name + " = \\(([^)]+)\\)"))[1]
      .split(",")
      .map(Number);
  return [
    ...read("scale"),
    Number(shader.match(/inputs:rotation = ([-\d.e+]+)/)[1]),
    ...read("translation"),
  ];
}

const expected = [],
  actual = [];
for (const { repeat, offset, usdOffset, rotation } of [
  {
    repeat: [2, 3],
    offset: [0.5, 0.25],
    usdOffset: [2.5, 0.75],
    rotation: Math.PI / 2,
  },
  { repeat: [2, -0.5], offset: [0.25, 0.5], usdOffset: [0.25, 1], rotation: 0 },
]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const map = new T.CanvasTexture(canvas);
  map.repeat.fromArray(repeat);
  map.offset.fromArray(offset);
  map.rotation = rotation;
  const obj = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ map }),
  );
  const scene = new T.Scene();
  scene.add(obj);
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const geo = boxGeometry();
  const mat = new StandardMaterial({
    map: texture,
    textureTransforms: { map: { repeat, offset: usdOffset, rotation } },
  });
  try {
    for (const quickLookCompatible of [false, true]) {
      expected.push(
        transform(
          await new USDZExporter().parseAsync(scene, { quickLookCompatible }),
        ),
      );
      actual.push(
        transform(
          exportMeshSceneUsdz(new Mesh(geo, mat), { quickLookCompatible }),
        ),
      );
    }
  } finally {
    map.dispose();
    obj.geometry.dispose();
    obj.material.dispose();
    texture.dispose();
    mat.dispose();
    geo.dispose();
  }
}
async function readCompressedArchive(bytes) {
  const files = unzipSync(bytes);
  const stage = readStage(files);
  const path = stage.match(/asset inputs:file = @([^@]+)@/)[1];
  const bitmap = await createImageBitmap(
    new Blob([files[path]], { type: "image/png" }),
  );
  try {
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    return {
      imageCount: Object.keys(files).filter((name) =>
        name.startsWith("textures/"),
      ).length,
      width: c.width,
      height: c.height,
      pixels: Array.from(ctx.getImageData(0, 0, c.width, c.height).data),
      transform: transform(bytes),
      sampling: ["sourceColorSpace", "wrapS", "wrapT"].map(
        (key) =>
          stage.match(new RegExp("token inputs:" + key + ' = "([^"]+)"'))[1],
      ),
    };
  } finally {
    bitmap.close();
  }
}

registerExtendedTextureFormats();
const map = new Texture({
  width: 4,
  height: 8,
  format: "bc1-rgba-unorm",
  levels: [solidBc1Blocks],
  colorSpace: "srgb",
  wrapS: "repeat",
  wrapT: "mirrored-repeat",
});
const material = new StandardMaterial({
  map,
  emissiveMap: map,
  textureTransforms: { map: { repeat: [2, 1], offset: [0.5, -0.25] } },
});
const geometry = boxGeometry();
const source = new T.CompressedTexture(
  [{ data: solidBc1Blocks, width: 4, height: 8 }],
  4,
  8,
  T.RGB_S3TC_DXT1_Format,
);
source.colorSpace = T.SRGBColorSpace;
source.wrapS = T.RepeatWrapping;
source.wrapT = T.MirroredRepeatWrapping;
source.repeat.set(2, 1);
source.offset.set(0.5, 0.25);
const upstream = new T.Mesh(
  new T.BoxGeometry(),
  new T.MeshStandardMaterial({ map: source, emissiveMap: source }),
);
const calls = [],
  referenceCalls = [];
const exporter = new USDZExporter();
let sourceDisposed = false,
  outputDisposed = false,
  output;
source.addEventListener("dispose", () => {
  sourceDisposed = true;
});
exporter.setTextureUtils({
  async decompress(texture) {
    referenceCalls.push(texture === source);
    const { width, height, data } = decodeSolidBc1(
      texture.mipmaps[0].data,
      4,
      8,
    );
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    c.getContext("2d").putImageData(
      new ImageData(new Uint8ClampedArray(data), width, height),
      0,
      0,
    );
    output = new T.CanvasTexture(c);
    output.addEventListener("dispose", () => {
      outputDisposed = true;
    });
    return output;
  },
});
try {
  const options = { quickLookCompatible: true, maxTextureSize: 4 };
  const referenceArchive = await exporter.parseAsync(upstream, options);
  const archive = await exportMeshSceneUsdzAsync(new Mesh(geometry, material), {
    ...options,
    async decompressTexture(texture, limit) {
      calls.push([texture === map, limit]);
      return decodeSolidBc1(texture.levels[0], 4, 8);
    },
  });
  document.body.textContent = JSON.stringify({
    expected,
    actual,
    compressed: await readCompressedArchive(archive),
    referenceCompressed: await readCompressedArchive(referenceArchive),
    calls,
    referenceCalls,
    disposed: [map.disposed, sourceDisposed, outputDisposed],
  });
} finally {
  map.dispose();
  material.dispose();
  geometry.dispose();
  source.dispose();
  output?.dispose();
  upstream.geometry.dispose();
  upstream.material.dispose();
}
document.body.dataset.quickLook = "ready";
