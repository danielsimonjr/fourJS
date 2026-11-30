import { AsciiEffect } from "three/addons/effects/AsciiEffect.js";
import { RenderTarget } from "@fourjs/render";
import { renderTargetToAscii } from "../../../packages/fourjs/src/ascii-effect.js";

window.compareAscii = async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 3;
  canvas.height = 5;
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(3, 5);
  const bottomFirst = new Uint8Array(pixels.data.length);
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++) {
      const rgba = [x * 100, y * 55, 230 - y * 17, (x + y) % 4 === 0 ? 0 : 255];
      pixels.data.set(rgba, 4 * (3 * y + x));
      bottomFirst.set(rgba, 4 * (3 * (4 - y) + x));
    }
  ctx.putImageData(pixels, 0, 0);
  const target = new RenderTarget({ width: 3, height: 5, colorSpace: "srgb" });
  try {
    const result = [];
    for (const invert of [false, true]) {
      const options = {
        invert,
        color: true,
        alpha: true,
        block: true,
        resolution: 1,
      };
      const ref = new AsciiEffect(
        { domElement: canvas, setSize() {}, render() {} },
        " .+#",
        options,
      );
      ref.setSize(3, 5);
      ref.render();
      const out = document.createElement("div");
      out.innerHTML = await renderTargetToAscii(
        { readPixels: async () => bottomFirst.buffer },
        target,
        { ...options, characters: " .+#", sampling: "scanline" },
      );
      const cells = (el) =>
        Array.from(el.querySelectorAll("span"), (s) => [
          s.textContent.replaceAll("\u00a0", " "),
          s.style.color,
          s.style.backgroundColor,
          s.style.opacity,
        ]);
      result.push([cells(out), cells(ref.domElement)]);
    }
    return result;
  } finally {
    target.dispose();
  }
};
document.body.dataset.ascii = "ready";
