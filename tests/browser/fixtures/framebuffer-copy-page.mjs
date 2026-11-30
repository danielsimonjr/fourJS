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
import * as T from "three";

window.probeFramebufferCopy = () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const renderer = new WebglRenderer(),
    reference = new T.WebGLRenderer();
  reference.setSize(8, 8, false);
  return renderer.initialize({ canvas }).then(() => {
    const gl = canvas.getContext("webgl2"),
      refGl = reference.getContext();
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
    const refTexture = new T.DataTexture(data, 4, 4);
    refTexture.generateMipmaps = true;
    refTexture.minFilter = T.NearestMipmapNearestFilter;
    refTexture.needsUpdate = true;
    reference.initTexture(refTexture);
    const staging = new Texture({
      width: 2,
      height: 2,
      depth: 1,
      dimension: "array",
      role: "data",
    });
    const region = new Rectangle2(3, 1, 2, 2);
    const refTarget = new T.WebGLRenderTarget(8, 8),
      target = new RenderTarget({ width: 8, height: 8, samples: 4 });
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
    try {
      for (const mode of ["active", "canvas", "resolved"]) {
        reference.setRenderTarget(mode === "canvas" ? null : refTarget);
        if (mode === "resolved") {
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [1, 0, 1, 1] }],
            undefined,
            target,
          );
          refGl.clearColor(1, 0, 1, 1);
          refGl.clear(refGl.COLOR_BUFFER_BIT);
        } else {
          gl.bindFramebuffer(gl.FRAMEBUFFER, mode === "canvas" ? null : raw);
          paint(gl, mode === "canvas" ? 1 : 0.5);
          paint(refGl, mode === "canvas" ? 1 : 0.5);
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
        reference.copyFramebufferToTexture(refTexture, new T.Vector2(3, 1), 1);
        const refFb = refGl.createFramebuffer();
        refGl.bindFramebuffer(refGl.READ_FRAMEBUFFER, refFb);
        refGl.framebufferTexture2D(
          refGl.READ_FRAMEBUFFER,
          refGl.COLOR_ATTACHMENT0,
          refGl.TEXTURE_2D,
          reference.properties.get(refTexture).__webglTexture,
          1,
        );
        const expected = new Uint8Array(16);
        refGl.readPixels(0, 0, 2, 2, refGl.RGBA, refGl.UNSIGNED_BYTE, expected);
        refGl.bindFramebuffer(refGl.READ_FRAMEBUFFER, null);
        refGl.deleteFramebuffer(refFb);
        reference.resetState();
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
      refTarget.dispose();
      staging.dispose();
      native.dispose();
      refTexture.dispose();
      reference.dispose();
      renderer.dispose();
    }
  });
};
document.body.dataset.framebufferCopy = "ready";
