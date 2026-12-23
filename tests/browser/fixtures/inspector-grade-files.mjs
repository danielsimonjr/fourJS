import { ColorGradingInspector } from "fourJS/diagnostics";
import { parseCubeLut, parseImageLut } from "@fourjs/assets";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-grade-files.json" with { type: "json" };

const recorded = recordedPage(recording);

const size = 5;
const panel = new ColorGradingInspector(
  document.body,
  [
    { kind: "brightness", params: { brightness: -0.11 } },
    { kind: "offset", params: { red: 0.36, blue: -0.12 } },
  ],
  size,
);
const table = panel.exportLut().rgb;
const expected = new Float32Array(size ** 3 * 4);
for (let i = 0; i < table.length; i += 3) {
  const target = (i / 3) * 4;
  expected.set(table.subarray(i, i + 3), target);
  expected[target + 3] = 1;
}
window.compareGradeFiles = async () => {
  const nativeCube = panel.exportCube("Mixed grade");
  const referenceCube = recorded("cube");
  const cube = parseCubeLut(nativeCube);
  const reference = parseCubeLut(referenceCube);
  const png = await panel.exportPng();
  const bitmap = await createImageBitmap(png, { colorSpaceConversion: "none" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const strip = recorded("strip");
    const imported = parseImageLut(image.data, bitmap.width, bitmap.height);
    return {
      sameCube: cube.rgb.every((v, i) => v === reference.rgb[i]),
      title: cube.title,
      image: [bitmap.width, bitmap.height, png.type],
      sameStrip: image.data.every((v, i) => v === strip[i]),
      imported: imported.data.every(
        (v, i) => v === Math.round(255 * expected[i]),
      ),
      defaultCube: panel.exportCube(),
      pngBytes: Array.from(new Uint8Array(await png.arrayBuffer())),
    };
  } finally {
    bitmap.close();
  }
};
window.savedGradeProject = () => panel.exportProject();
document.body.dataset.gradeFiles = "ready";
