import { ScalarColorMap } from "@fourjs/math";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/scalar-canvas-legend-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares creation and painting over existing opaque pixels, including nonbinary interval sizes. */
window.scalarCanvasLegend = () => {
  const r187 = recorded.inOrder("legends");
  const stops = [
    [0, 0x101828],
    [0.125, 0xed7120],
    [0.6, 0x1067ae],
    [1, 0xfffc69],
  ];
  ScalarColorMap.registerPalette("thermal-test", stops);
  const map = new ScalarColorMap();
  const rows = [];
  for (const n of [1, 2, 7, 9, 10, 17, 32, 61]) {
    for (const name of [
      "rainbow",
      "cooltowarm",
      "blackbody",
      "grayscale",
      "thermal-test",
      "absent-test",
    ]) {
      map.setPalette(name, n);
      const { size, created, updated } = r187(`${name} ${n}`);
      const bytes = map.writeCanvasLegend();
      const equal = (a, b) =>
        a.length === b.length && a.every((v, i) => v === b[i]);
      const creation = size[0] === 1 && size[1] === n && equal(bytes, created);
      const canvas = document.createElement("canvas"),
        ctx = canvas.getContext("2d");
      canvas.width = 1;
      canvas.height = n;
      ctx.fillStyle = "rgb(75, 11, 98)";
      ctx.fillRect(0, 0, 1, n);
      const image = ctx.getImageData(0, 0, 1, n);
      const reused = map.writeCanvasLegend(image.data) === image.data;
      rows.push({
        name,
        n,
        creation,
        reused,
        repaint: equal(image.data, updated),
        retained:
          updated.at(-4) === 75 &&
          updated.at(-3) === 11 &&
          updated.at(-2) === 98,
      });
    }
  }
  return rows;
};
document.body.dataset.scalarCanvasLegend = "ready";
