import { solidBc1Blocks, decodeSolidBc1 } from "./solid-bc1.mjs";
import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture, registerExtendedTextureFormats } from "@fourjs/render";
import { exportMeshSceneUsdz, exportMeshSceneUsdzAsync } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/usdz-quick-look.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Read the stored entries of a USDZ archive. The format allows no compression. */
function readArchive(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  if (view.getUint32(end, true) !== 0x06054b50)
    throw new Error("Expected a ZIP directory at the end of the archive");
  const files = {};
  let entry = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const nameLength = view.getUint16(entry + 28, true);
    const name = new TextDecoder().decode(
      bytes.subarray(entry + 46, entry + 46 + nameLength),
    );
    if (view.getUint16(entry + 10, true) !== 0)
      throw new Error(`${name} is compressed`);
    const local = view.getUint32(entry + 42, true);
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    files[name] = bytes.slice(start, start + view.getUint32(entry + 24, true));
    entry +=
      46 +
      nameLength +
      view.getUint16(entry + 30, true) +
      view.getUint16(entry + 32, true);
  }
  return files;
}

function readStage(files) {
  return new TextDecoder().decode(
    Object.entries(files).find(([name]) => name.endsWith(".usda"))[1],
  );
}

function transform(bytes) {
  const stage = readStage(readArchive(bytes));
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

const r187 = recorded.inOrder("texture transforms");
const expected = [],
  actual = [];
for (const { repeat, usdOffset, rotation } of [
  {
    repeat: [2, 3],
    usdOffset: [2.5, 0.75],
    rotation: Math.PI / 2,
  },
  { repeat: [2, -0.5], usdOffset: [0.25, 1], rotation: 0 },
]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const geo = boxGeometry();
  const mat = new StandardMaterial({
    map: texture,
    textureTransforms: { map: { repeat, offset: usdOffset, rotation } },
  });
  try {
    for (const quickLookCompatible of [false, true]) {
      expected.push(r187("transform"));
      actual.push(
        transform(
          exportMeshSceneUsdz(new Mesh(geo, mat), { quickLookCompatible }),
        ),
      );
    }
  } finally {
    texture.dispose();
    mat.dispose();
    geo.dispose();
  }
}
async function readCompressedArchive(bytes) {
  const files = readArchive(bytes);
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
const calls = [];
try {
  const options = { quickLookCompatible: true, maxTextureSize: 4 };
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
    referenceCompressed: recorded("compressed archive"),
    calls,
    referenceCalls: recorded("decompress calls"),
    disposed: [map.disposed, ...recorded("disposed textures")],
  });
} finally {
  map.dispose();
  material.dispose();
  geometry.dispose();
}
document.body.dataset.quickLook = "ready";
