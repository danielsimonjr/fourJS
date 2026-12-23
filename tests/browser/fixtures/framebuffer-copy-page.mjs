import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  copyWebglFramebufferToTexture,
  copyWebglTextureRegion,
  readWebglTextureSlice,
} from "@fourjs/render-webgl";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/framebuffer-copy-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function paint(context, seed) {
  context.enable(context.SCISSOR_TEST);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      context.scissor(x, y, 1, 1);
      context.clearColor(x / 8, y / 8, seed, 1);
      context.clear(context.COLOR_BUFFER_BIT);
    }
  context.disable(context.SCISSOR_TEST);
}

window.probeFramebufferCopy = () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const renderer = new WebglRenderer();
  return renderer.initialize({ canvas }).then(() => {
    const gl = canvas.getContext("webgl2");
    const scene = new Scene(),
      camera = new OrthographicCamera();
    const data = new Uint8Array(4 * 4 * 4).fill(17);
    const native = new Texture({
      width: 4,
      height: 4,
      data,
      role: "data",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
    });
    const staging = new Texture({
      width: 2,
      height: 2,
      depth: 1,
      dimension: "array",
      role: "data",
    });
    const region = new Rectangle2(3, 1, 2, 2);
    const target = new RenderTarget({ width: 8, height: 8, samples: 4 });
    const raw = gl.createFramebuffer(),
      tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 8, 8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, raw);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    const patterns = [];
    const copies = recorded("copies");
    try {
      for (const mode of ["active", "canvas", "resolved"]) {
        if (mode === "resolved") {
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [1, 0, 1, 1] }],
            undefined,
            target,
          );
        } else {
          gl.bindFramebuffer(gl.FRAMEBUFFER, mode === "canvas" ? null : raw);
          paint(gl, mode === "canvas" ? 1 : 0.5);
        }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, raw);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        copyWebglFramebufferToTexture(renderer, native, {
          region,
          mipLevel: 1,
          ...(mode === "canvas"
            ? { source: null }
            : mode === "resolved"
              ? { source: target }
              : {}),
        });
        if (
          gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) !== raw ||
          gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== null
        )
          throw Error("Framebuffer bindings changed.");
        const expected = copies[mode];
        copyWebglTextureRegion(renderer, native, staging, { sourceMip: 1 });
        const actual = new Uint8Array(
          readWebglTextureSlice(renderer, { texture: staging, layer: 0 }),
        );
        if (String(expected) !== String(actual))
          throw Error(mode + ": " + actual + " differs from " + expected);
        patterns.push([...actual]);
      }
      return patterns;
    } finally {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(raw);
      target.dispose();
      staging.dispose();
      native.dispose();
      renderer.dispose();
    }
  });
};
document.body.dataset.framebufferCopy = "ready";
