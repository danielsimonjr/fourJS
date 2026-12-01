import { ScalarColorMap } from "@fourjs/math";
import { Lut } from "three/addons/math/Lut.js";

/** Compares creation and painting over existing opaque pixels, including nonbinary interval sizes. */
window.scalarCanvasLegend = () => {
  const stops = [
    [0, 0x101828],
    [0.125, 0xed7120],
    [0.6, 0x1067ae],
    [1, 0xfffc69],
  ];
  ScalarColorMap.registerPalette("thermal-test", stops);
  const reference = new Lut().addColorMap("thermal-test", stops);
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
      reference.setColorMap(name, n);
      const canvas = reference.createCanvas(),
        ctx = canvas.getContext("2d");
      const created = ctx.getImageData(0, 0, 1, n).data;
      const bytes = map.writeCanvasLegend();
      const equal = (a, b) => a.every((v, i) => v === b[i]);
      const creation =
        canvas.width === 1 && canvas.height === n && equal(bytes, created);
      ctx.fillStyle = "rgb(75, 11, 98)";
      ctx.fillRect(0, 0, 1, n);
      const image = ctx.getImageData(0, 0, 1, n);
      const reused = map.writeCanvasLegend(image.data) === image.data;
      reference.updateCanvas(canvas);
      const updated = ctx.getImageData(0, 0, 1, n).data;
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
