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

window.compareAsciiLayout = async () => {
  const width = 32,
    height = 24,
    resolution = 0.25,
    characters = "<&>";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  const target = new RenderTarget({ width, height, colorSpace: "srgb" });
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const renderer = { readPixels: async () => rgba.buffer };
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  const samples = [];
  try {
    for (const stringResolution of ["low", "medium", "high"])
      for (const scale of [1, 2, 3, 4, 5, 1.5]) {
        const options = { color: true, scale, resolution };
        const ref = new AsciiEffect(
          { domElement: canvas, setSize() {}, render() {} },
          characters,
          { ...options, strResolution: stringResolution },
        );
        ref.setSize(width, height);
        ref.render();
        mount.innerHTML = await renderTargetToAscii(renderer, target, {
          ...options,
          characters,
          stringResolution,
        });
        const native = mount.firstElementChild;
        mount.appendChild(ref.domElement);
        const measure = (root, clip) => {
          const style = getComputedStyle(root);
          const spans = root.querySelectorAll("span");
          const coord = (i) => spans[i].getBoundingClientRect();
          const first = coord(0),
            second = coord(1),
            nextLine = coord(8);
          return [
            style.fontFamily,
            style.fontSize,
            style.lineHeight,
            style.letterSpacing,
            second.left - first.left,
            nextLine.top - first.top,
            clip.clientWidth,
            clip.clientHeight,
            spans[0].textContent,
          ];
        };
        samples.push([
          measure(native, native),
          measure(
            ref.domElement.querySelector("table"),
            ref.domElement.querySelector("td"),
          ),
        ]);
      }
    return samples;
  } finally {
    mount.remove();
    target.dispose();
  }
};
